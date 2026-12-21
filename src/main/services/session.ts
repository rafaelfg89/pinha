import { Notification, type BrowserWindow } from 'electron'
import { randomUUID } from 'node:crypto'
import { getDb } from '../db'
import { t } from '../i18n'
import { getRaw } from './settings'
import { addNote, getPaperBook, saveSession, setPaperStatus } from './paper'
import { FREE_PLAN, planSeconds, snapshot, upcomingBoundaries, type Boundary, type TimerPlan } from '@shared/timer'
import type { ActiveSession, FinishSessionInput, SessionBoundaryEvent } from '@shared/types'

// Sessão de leitura no papel em andamento (uma por vez), cuidada pelo processo principal:
// - fica gravada no banco e sobrevive ao app fechado; o tempo é recalculado pelas marcas de tempo;
// - as trocas de fase do pomodoro são agendadas aqui, então disparam mesmo com a janela minimizada
//   (o renderer em segundo plano tem os temporizadores reduzidos pelo Chromium);
// - a cada troca o app toca o som e mostra o aviso; com a janela minimizada ou sem foco,
//   sai também uma notificação do Windows;
// - a barra de tarefas mostra o progresso do plano.

const KEY = 'active_reading_session'

let getWindow: () => BrowserWindow | null = () => null
let state: ActiveSession | null = null
let phaseTimer: ReturnType<typeof setTimeout> | null = null
let progressTimer: ReturnType<typeof setInterval> | null = null
/** Referência à última notificação: sem ela, o coletor de lixo levaria o clique junto. */
let notification: Notification | null = null

function persist(): void {
  const db = getDb()
  if (state) {
    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
      KEY,
      JSON.stringify(state)
    )
  } else {
    db.prepare('DELETE FROM settings WHERE key = ?').run(KEY)
  }
}

function load(): ActiveSession | null {
  try {
    const raw = getRaw(KEY)
    if (!raw) return null
    const s = JSON.parse(raw) as ActiveSession
    if (!s?.bookId || !s.clock || !s.plan) return null
    return s
  } catch {
    return null
  }
}

const running = (s: ActiveSession | null): s is ActiveSession => !!s && s.endedAt === null && s.clock.pausedAt === null

// ---------- Avisos ----------

function boundaryText(b: Boundary, s: ActiveSession, title: string): { title: string; body: string } {
  const p = s.plan
  const body =
    b.kind === 'rest_start'
      ? t('session.alert.restBody', { block: b.block, blocks: p.blocks, min: p.restMinutes })
      : b.kind === 'reading_start'
        ? t('session.alert.readingBody', { block: b.block, blocks: p.blocks, title })
        : t('session.alert.doneBody', { min: p.readMinutes * p.blocks })
  return { title: t(`session.alert.${b.kind}`), body }
}

function fire(b: Boundary): void {
  const s = state
  if (!running(s)) return
  const book = getPaperBook(s.bookId)
  const title = book?.title ?? ''
  if (b.kind === 'session_done') {
    // Último bloco concluído: para o relógio e leva para o fim da sessão (página e nota).
    state = { ...s, endedAt: Math.min(Date.now(), b.at) }
    persist()
  }
  const win = getWindow()
  const event: SessionBoundaryEvent = {
    kind: b.kind,
    block: b.block,
    blocks: s.plan.blocks,
    readMinutes: s.plan.readMinutes,
    restMinutes: s.plan.restMinutes,
    title,
    sound: s.sound
  }
  win?.webContents.send('session:boundary', event)
  // Janela minimizada ou sem foco: aviso do Windows também (o som sai do próprio app).
  const away = !win || win.isDestroyed() || win.isMinimized() || !win.isVisible() || !win.isFocused()
  if (away && Notification.isSupported()) {
    const text = boundaryText(b, s, title)
    const n = new Notification({ title: text.title, body: text.body, silent: true })
    notification?.removeAllListeners()
    notification = n
    n.on('click', () => {
      const w = getWindow()
      if (!w || w.isDestroyed()) return
      if (w.isMinimized()) w.restore()
      w.show()
      w.focus()
      w.webContents.send('session:open', s.bookId)
    })
    n.show()
  }
  broadcast()
}

/** Fim do plano em epoch ms, para uma sessão sem pausa em aberto. */
const planEnd = (s: ActiveSession): number => s.clock.startedAt + s.clock.pausedTotal + planSeconds(s.plan) * 1000

/**
 * O temporizador pode disparar bem depois da hora (o PC dormiu). Nesse caso vale a fase de agora,
 * não a que ficou para trás; se o plano já acabou, a sessão termina na hora certa.
 */
function currentBoundary(s: ActiveSession, planned: Boundary): Boundary {
  const now = Date.now()
  if (now - planned.at < 5000) return planned
  const snap = snapshot(s.plan, s.clock, now)
  if (snap.phase === 'done') return { kind: 'session_done', at: planEnd(s), block: s.plan.blocks }
  return { kind: snap.phase === 'rest' ? 'rest_start' : 'reading_start', at: now, block: snap.block }
}

function schedule(): void {
  if (phaseTimer) clearTimeout(phaseTimer)
  phaseTimer = null
  const s = state
  if (!running(s)) return
  const next = upcomingBoundaries(s.plan, s.clock, Date.now())[0]
  if (!next) return
  // setTimeout aceita até ~24,8 dias; nenhum plano chega perto disso.
  const delay = Math.max(0, Math.min(2_000_000_000, next.at - Date.now()))
  phaseTimer = setTimeout(() => {
    phaseTimer = null
    fire(currentBoundary(s, next))
    schedule()
  }, delay)
}

// ---------- Barra de tarefas ----------

function updateTaskbar(): void {
  const win = getWindow()
  if (!win || win.isDestroyed()) return
  const s = state
  if (!s || s.endedAt !== null) {
    win.setProgressBar(-1)
    return
  }
  const snap = snapshot(s.plan, s.clock, Date.now())
  if (s.plan.mode === 'free') {
    // Sem fim conhecido: barra em movimento enquanto lê, amarela quando pausado.
    win.setProgressBar(snap.paused ? 1 : 2, { mode: snap.paused ? 'paused' : 'indeterminate' })
    return
  }
  // Pomodoro: progresso do plano inteiro; amarelo na pausa e no descanso.
  win.setProgressBar(Math.max(0.01, snap.planProgress), { mode: snap.paused || snap.phase === 'rest' ? 'paused' : 'normal' })
}

function syncProgressTimer(): void {
  if (progressTimer) clearInterval(progressTimer)
  progressTimer = null
  if (running(state)) progressTimer = setInterval(updateTaskbar, 10_000)
}

function broadcast(): void {
  const win = getWindow()
  if (win && !win.isDestroyed()) win.webContents.send('session:changed', state)
  updateTaskbar()
  syncProgressTimer()
}

function commit(next: ActiveSession | null): void {
  state = next
  persist()
  schedule()
  broadcast()
}

// ---------- Ciclo de vida ----------

/** Carrega a sessão guardada (se houver) e volta a agendar os avisos. */
export function initSessions(windowGetter: () => BrowserWindow | null): void {
  getWindow = windowGetter
  state = load()
  if (state && state.endedAt === null && !getPaperBook(state.bookId)) state = null
  // O plano pode ter acabado com o app fechado: a sessão espera a página e a nota.
  if (running(state) && snapshot(state.plan, state.clock, Date.now()).phase === 'done') {
    state = { ...state, endedAt: planEnd(state) }
  }
  persist()
  schedule()
}

/** Chamado quando a janela fica pronta: manda o estado e acende a barra de tarefas. */
export function sessionWindowReady(): void {
  broadcast()
}

export function getSession(): ActiveSession | null {
  return state
}

function cleanPlan(p: TimerPlan): TimerPlan {
  if (!p || p.mode !== 'pomodoro') return FREE_PLAN
  const presets: [number, number][] = [
    [25, 5],
    [50, 10]
  ]
  const ok = presets.find(([r, s]) => r === p.readMinutes && s === p.restMinutes) ?? presets[0]
  return { mode: 'pomodoro', readMinutes: ok[0], restMinutes: ok[1], blocks: Math.max(2, Math.min(6, Math.round(p.blocks || 4))) }
}

export function startSession(bookId: string, plan: TimerPlan, sound: boolean): ActiveSession {
  const existing = state
  if (existing && existing.endedAt === null && existing.bookId !== bookId) throw new Error('session_active')
  if (existing && existing.endedAt === null && existing.bookId === bookId) return existing
  const book = getPaperBook(bookId)
  if (!book) throw new Error('book_not_found')
  const s: ActiveSession = {
    id: randomUUID(),
    bookId,
    plan: cleanPlan(plan),
    clock: { startedAt: Date.now(), pausedAt: null, pausedTotal: 0 },
    startPage: book.currentPage ?? 0,
    sound: !!sound,
    endedAt: null
  }
  commit(s)
  return s
}

export function pauseSession(): void {
  const s = state
  if (!s || s.clock.pausedAt !== null || s.endedAt !== null) return
  commit({ ...s, clock: { ...s.clock, pausedAt: Date.now() } })
}

export function resumeSession(): void {
  const s = state
  if (!s || s.clock.pausedAt === null || s.endedAt !== null) return
  const now = Date.now()
  commit({ ...s, clock: { ...s.clock, pausedAt: null, pausedTotal: s.clock.pausedTotal + (now - s.clock.pausedAt) } })
}

/** Encerra o descanso agora: o relógio avança o que faltava e o próximo bloco começa. */
export function skipRest(): void {
  const s = state
  if (!running(s)) return
  const snap = snapshot(s.plan, s.clock, Date.now())
  if (snap.phase !== 'rest' || !snap.phaseRemaining) return
  commit({ ...s, clock: { ...s.clock, startedAt: s.clock.startedAt - Math.ceil(snap.phaseRemaining * 1000) } })
}

export function setSessionSound(on: boolean): void {
  const s = state
  if (!s || s.endedAt !== null) return
  commit({ ...s, sound: !!on })
}

/** Para o cronômetro e leva para o fim da sessão (página e nota). */
export function stopSession(): void {
  const s = state
  if (!s || s.endedAt !== null) return
  commit({ ...s, endedAt: Date.now() })
}

/** Grava a sessão encerrada com a página onde a pessoa parou, a nota e, se for o caso, o fim do livro. */
export function finishSession(input: FinishSessionInput): { readSeconds: number; pages: number } | null {
  const s = state
  if (!s) return null
  const book = getPaperBook(s.bookId)
  const end = s.endedAt ?? Date.now()
  const snap = snapshot(s.plan, s.clock, end)
  const endPage =
    input.finishedBook && book?.pageCount
      ? book.pageCount
      : typeof input.endPage === 'number' && Number.isFinite(input.endPage)
        ? Math.max(0, Math.min(book?.pageCount ?? 100_000, Math.round(input.endPage)))
        : null
  if (input.note?.trim()) addNote(s.bookId, input.note, endPage)
  if (snap.readSeconds >= 1 || endPage !== s.startPage) {
    saveSession({
      bookId: s.bookId,
      mode: s.plan.mode,
      startedAt: s.clock.startedAt,
      endedAt: end,
      readSeconds: snap.readSeconds,
      restSeconds: snap.restSeconds,
      blocksDone: snap.blocksDone,
      startPage: s.startPage,
      endPage
    })
  }
  if (input.finishedBook) setPaperStatus(s.bookId, 'done')
  commit(null)
  return { readSeconds: snap.readSeconds, pages: s.startPage !== null && endPage !== null ? Math.max(0, endPage - s.startPage) : 0 }
}

/** Descarta a sessão sem gravar tempo. */
export function discardSession(): void {
  if (!state) return
  commit(null)
}

/** Ao fechar o app: para os temporizadores (o estado já está gravado). */
export function disposeSessions(): void {
  if (phaseTimer) clearTimeout(phaseTimer)
  if (progressTimer) clearInterval(progressTimer)
  phaseTimer = null
  progressTimer = null
}
