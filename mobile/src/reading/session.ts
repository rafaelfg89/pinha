import { randomUUID } from 'expo-crypto'
import * as Notifications from 'expo-notifications'
import { AndroidImportance, AndroidNotificationVisibility } from 'expo-notifications'
import { Storage } from 'expo-sqlite/kv-store'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { Platform } from 'react-native'
import { getPaperBook, readSecondsToday, saveSession, type CoverColor } from '@/data/paperBooks'
import { track } from '@/data/telemetry'
import { endLiveSurface, startLiveSurface, updateLiveSurface, type LiveSurfaceState } from './liveSurface'
import { clock as clockText, planSegments, snapshot, upcomingBoundaries, type TimerClock, type TimerPlan, type TimerSnapshot } from './timer'

// Sessão de leitura em andamento (uma por vez). Fica gravada no aparelho para
// sobreviver ao app fechado: ao voltar, o tempo é recalculado pelas marcas de
// tempo (src/reading/timer.ts). Os avisos sonoros de troca de fase são
// notificações locais agendadas; a tela de bloqueio é cuidada por liveSurface.

type T = (key: string, vars?: Record<string, string | number>) => string

export interface ActiveSession {
  id: string
  bookId: string
  plan: TimerPlan
  clock: TimerClock
  startPage: number | null
  /** Ids das notificações agendadas (para cancelar na pausa ou no fim). */
  scheduled: string[]
  /** Avisos sonoros ligados (ícone do sino na tela da sessão). */
  sound: boolean
  /** Encerrada e esperando a página e a nota (tela de fim da sessão). */
  endedAt: number | null
}

const KEY = 'active_reading_session'
const listeners = new Set<() => void>()
let cache: ActiveSession | null | undefined

function read(): ActiveSession | null {
  if (cache !== undefined) return cache
  try {
    const raw = Storage.getItemSync(KEY)
    cache = raw ? (JSON.parse(raw) as ActiveSession) : null
  } catch {
    cache = null
  }
  return cache
}

function write(s: ActiveSession | null): void {
  cache = s
  if (s) Storage.setItemSync(KEY, JSON.stringify(s))
  else Storage.removeItemSync(KEY)
  for (const l of listeners) l()
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

export function getActiveSession(): ActiveSession | null {
  return read()
}

/** Sessão ativa (ou null) e o retrato do cronômetro, atualizado a cada segundo. */
export function useActiveSession(): { session: ActiveSession | null; snap: TimerSnapshot | null; now: number } {
  const session = useSyncExternalStore(subscribe, read)
  const [now, setNow] = useState(() => Date.now())
  const running = !!session && session.clock.pausedAt === null && session.endedAt === null
  useEffect(() => {
    if (!running) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [running])
  const at = session?.endedAt ?? now
  return { session, snap: session ? snapshot(session.plan, session.clock, at) : null, now: at }
}

// ---------- Avisos sonoros ----------

const CHANNELS = {
  rest_start: { id: 'phase_rest', sound: 'rest_start.wav' },
  reading_start: { id: 'phase_reading', sound: 'reading_start.wav' },
  session_done: { id: 'session_done', sound: 'session_done.wav' },
} as const

let channelsReady = false
async function ensureChannels(t: T): Promise<void> {
  if (channelsReady || Platform.OS !== 'android') return
  // No Android o som é do canal e não muda depois de criado: um canal por aviso.
  // Sem os sons próprios no pacote (Expo Go), o canal fica com o som padrão do sistema.
  for (const [kind, ch] of Object.entries(CHANNELS)) {
    const base = {
      name: t(`session.channel.${kind}`),
      importance: AndroidImportance.HIGH,
      vibrationPattern: [0, 180, 120, 180],
      lockscreenVisibility: AndroidNotificationVisibility.PUBLIC,
    }
    try {
      await Notifications.setNotificationChannelAsync(ch.id, { ...base, sound: ch.sound })
    } catch {
      await Notifications.setNotificationChannelAsync(ch.id, base).catch(() => {})
    }
  }
  channelsReady = true
}

/** Mostra o aviso e toca o som também com o app aberto. */
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
})

export async function ensureNotificationPermission(): Promise<boolean> {
  try {
    const cur = await Notifications.getPermissionsAsync()
    if (cur.granted) return true
    if (!cur.canAskAgain) return false
    const res = await Notifications.requestPermissionsAsync()
    return res.granted
  } catch {
    return false
  }
}

async function cancelScheduled(ids: string[]): Promise<void> {
  await Promise.all(ids.map(id => Notifications.cancelScheduledNotificationAsync(id).catch(() => {})))
}

async function scheduleBoundaries(s: ActiveSession, t: T, bookTitle: string): Promise<string[]> {
  if (!s.sound) return []
  try {
    await ensureChannels(t)
  } catch {
    // segue: no pior caso, o aviso sai no canal padrão
  }
  const out: string[] = []
  for (const b of upcomingBoundaries(s.plan, s.clock, Date.now())) {
    const ch = CHANNELS[b.kind]
    const body =
      b.kind === 'rest_start'
        ? t('session.alert.restBody', { block: b.block, blocks: s.plan.blocks, min: s.plan.restMinutes })
        : b.kind === 'reading_start'
          ? t('session.alert.readingBody', { block: b.block, blocks: s.plan.blocks, title: bookTitle })
          : t('session.alert.doneBody', { min: s.plan.readMinutes * s.plan.blocks })
    try {
      const id = await Notifications.scheduleNotificationAsync({
        content: { title: t(`session.alert.${b.kind}`), body, sound: ch.sound, data: { url: `pinhabook://session/${s.bookId}` } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(b.at), channelId: ch.id },
      })
      out.push(id)
    } catch {
      // sem permissão: a sessão segue sem som
    }
  }
  return out
}

// ---------- Tela de bloqueio ----------

const COVER_HEX: Record<CoverColor, string> = { sage: '#9AAE8E', blush: '#F4B3B6', butter: '#F3C969', ember: '#E25A10', forest: '#223D31', ink: '#161513' }

function liveState(s: ActiveSession, t: T, now = Date.now()): LiveSurfaceState | null {
  const book = getPaperBook(s.bookId)
  if (!book) return null
  const snap = snapshot(s.plan, s.clock, now)
  const phase = snap.paused ? 'paused' : snap.phase
  const pomodoro = s.plan.mode === 'pomodoro'
  return {
    sessionId: s.id,
    bookId: s.bookId,
    bookTitle: book.title,
    bookAuthor: book.author,
    coverColor: COVER_HEX[book.coverColor],
    mode: s.plan.mode,
    phase,
    block: snap.block,
    blocks: snap.blocks,
    phaseEndsAt: snap.phaseEndsAt,
    countUpFrom: snap.countUpFrom,
    readSeconds: Math.round(snap.readSeconds),
    readSecondsToday: readSecondsToday() + Math.round(snap.readSeconds),
    segments: planSegments(s.plan),
    planProgress: snap.planProgress,
    currentPage: book.currentPage,
    pageCount: book.pageCount,
    labels: {
      phase: !pomodoro
        ? t('session.live.free')
        : snap.phase === 'rest'
          ? t('session.live.rest', { min: s.plan.restMinutes })
          : t('session.live.reading', { block: snap.block, blocks: snap.blocks }),
      caption: snap.paused ? t('session.paused') : !pomodoro ? t('session.live.readingNow') : snap.phase === 'rest' ? t('session.live.untilReading') : t('session.live.untilRest'),
      pause: t('session.pause'),
      resume: t('session.resume'),
      stop: t('session.stop'),
      today: t('session.live.today', { time: clockText(readSecondsToday() + snap.readSeconds) }),
    },
  }
}

/** Atualiza a tela de bloqueio (chamado nas trocas de fase com o app aberto). */
export async function refreshLiveSurface(t: T): Promise<void> {
  const s = read()
  if (!s || s.endedAt) return
  const st = liveState(s, t)
  if (st) await updateLiveSurface(st)
}

// ---------- Ações ----------

export async function startSession(bookId: string, plan: TimerPlan, t: T, opts: { sound: boolean }): Promise<ActiveSession> {
  const existing = read()
  if (existing && existing.endedAt === null && existing.bookId !== bookId) throw new Error('session_active')
  if (existing && existing.endedAt === null && existing.bookId === bookId) return existing
  const book = getPaperBook(bookId)
  const s: ActiveSession = {
    id: randomUUID(),
    bookId,
    plan,
    clock: { startedAt: Date.now(), pausedAt: null, pausedTotal: 0 },
    startPage: book?.currentPage ?? 0,
    scheduled: [],
    sound: opts.sound && plan.mode === 'pomodoro' ? await ensureNotificationPermission() : opts.sound,
    endedAt: null,
  }
  s.scheduled = await scheduleBoundaries(s, t, book?.title ?? '')
  write(s)
  const st = liveState(s, t)
  if (st) await startLiveSurface(st)
  return s
}

export async function pauseSession(t: T): Promise<void> {
  const s = read()
  if (!s || s.clock.pausedAt !== null || s.endedAt) return
  await cancelScheduled(s.scheduled)
  write({ ...s, clock: { ...s.clock, pausedAt: Date.now() }, scheduled: [] })
  await refreshLiveSurface(t)
}

export async function resumeSession(t: T): Promise<void> {
  const s = read()
  if (!s || s.clock.pausedAt === null || s.endedAt) return
  const now = Date.now()
  const next: ActiveSession = { ...s, clock: { ...s.clock, pausedAt: null, pausedTotal: s.clock.pausedTotal + (now - s.clock.pausedAt) } }
  next.scheduled = await scheduleBoundaries(next, t, getPaperBook(s.bookId)?.title ?? '')
  write(next)
  await refreshLiveSurface(t)
}

/** Encerra o descanso agora: o relógio avança o que faltava e o próximo bloco começa. */
export async function skipCurrentRest(t: T): Promise<void> {
  const s = read()
  if (!s || s.endedAt || s.clock.pausedAt !== null) return
  const snap = snapshot(s.plan, s.clock, Date.now())
  if (snap.phase !== 'rest' || !snap.phaseRemaining) return
  await cancelScheduled(s.scheduled)
  const next: ActiveSession = { ...s, clock: { ...s.clock, startedAt: s.clock.startedAt - Math.ceil(snap.phaseRemaining * 1000) }, scheduled: [] }
  next.scheduled = await scheduleBoundaries(next, t, getPaperBook(s.bookId)?.title ?? '')
  write(next)
  await refreshLiveSurface(t)
}

/** Ação vinda da tela de bloqueio: pausar, continuar (no descanso, volta a ler) ou encerrar. */
export async function applyLiveAction(action: 'pause' | 'resume' | 'stop', t: T): Promise<void> {
  const s = read()
  if (!s || s.endedAt) return
  if (action === 'stop') return stopSession()
  if (action === 'pause') return s.clock.pausedAt ? resumeSession(t) : pauseSession(t)
  if (s.clock.pausedAt) return resumeSession(t)
  if (snapshot(s.plan, s.clock, Date.now()).phase === 'rest') return skipCurrentRest(t)
}

/** Liga ou desliga os avisos sonoros no meio da sessão. */
export async function setSessionSound(on: boolean, t: T): Promise<void> {
  const s = read()
  if (!s || s.endedAt) return
  await cancelScheduled(s.scheduled)
  const allowed = on ? await ensureNotificationPermission() : false
  const next: ActiveSession = { ...s, sound: allowed, scheduled: [] }
  next.scheduled = await scheduleBoundaries(next, t, getPaperBook(s.bookId)?.title ?? '')
  write(next)
}

/** Encerra o cronômetro e leva para a tela de fim (página e nota). */
export async function stopSession(): Promise<void> {
  const s = read()
  if (!s || s.endedAt) return
  await cancelScheduled(s.scheduled)
  write({ ...s, scheduled: [], endedAt: Date.now() })
  await endLiveSurface()
}

/** Grava a sessão encerrada com a página onde o leitor parou. */
export function finishSession(endPage: number | null): string | null {
  const s = read()
  if (!s) return null
  const end = s.endedAt ?? Date.now()
  const snap = snapshot(s.plan, s.clock, end)
  const id =
    snap.readSeconds >= 1 || endPage !== s.startPage
      ? saveSession({
          bookId: s.bookId,
          mode: s.plan.mode,
          startedAt: s.clock.startedAt,
          endedAt: end,
          readSeconds: snap.readSeconds,
          restSeconds: snap.restSeconds,
          blocksDone: snap.blocksDone,
          startPage: s.startPage,
          endPage,
        })
      : null
  if (id) track('reading_session_ended', { format: 'paper', minutes: snap.readSeconds / 60, pages_read: Math.max(0, (endPage ?? 0) - (s.startPage ?? 0)) })
  write(null)
  return id
}

/** Descarta a sessão sem gravar tempo. */
export async function discardSession(): Promise<void> {
  const s = read()
  if (!s) return
  await cancelScheduled(s.scheduled)
  write(null)
  await endLiveSurface()
}
