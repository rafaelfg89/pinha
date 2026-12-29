import { randomUUID } from 'expo-crypto'
import { Storage } from 'expo-sqlite/kv-store'
import { AppState } from 'react-native'
import { bookState } from '@/lib/format'
import { accessToken, accountState, onAccountChange, syncTerms, takeEntry } from './account'
import { ApiError, appVersion, platform, request } from './api'
import { getDb, localDay } from './db'
import { listBooks } from './library'
import { listFinished, listPaperBooks, progressOf } from './paperBooks'
import { settings } from './settings'
import { weekStats } from './stats'
import { cleanEvent, EVENT_SCHEMA_VERSION, EVENTS, looksLikeBook, SHARING_GROUPS, type SharingGroup } from './telemetryEvents'

// Dados enviados ao servidor do Pinha Book, com as regras do desktop
// (src/main/services/telemetry.ts). Três condições, sempre: conta aberta, termos
// aceitos e o grupo ligado em Ajustes › Privacidade. Sem uma delas, o evento nem
// entra na fila.

const FLUSH_EVERY = 60_000
const MAX_BATCH = 200
const MAX_QUEUE = 5000
const MAX_AGE = 7 * 86_400_000
const INSTALL_KEY = 'anon_id'
const BOOKS_SENT_KEY = 'telemetry_books_sent'
const SNAPSHOT_DAY_KEY = 'telemetry_snapshot_day'
const CONSENT_KEY = 'telemetry_consent'

let flushing: Promise<void> | null = null
let retryAt = 0
let failures = 0

const accepted = (): boolean => accountState().termsAccepted
const canShare = (group: SharingGroup): boolean => accepted() && settings.shares(group)

export function track(name: string, props: Record<string, unknown> = {}): void {
  try {
    const spec = Object.hasOwn(EVENTS, name) ? EVENTS[name] : undefined
    if (!spec || !canShare(spec.group)) return
    const clean = cleanEvent(name, props)
    if (!clean) return
    getDb().runSync('INSERT INTO event_queue (id, ts, sharing_group, name, props) VALUES (?, ?, ?, ?, ?)', randomUUID(), Date.now(), spec.group, name, JSON.stringify(clean))
  } catch {
    // Medir nunca atrapalha a leitura.
  }
}

// ---------- Retrato do dia: livros e hábitos ----------

interface BookSnapshot {
  id: string
  title: string
  author: string | null
  medium: 'digital' | 'paper'
  status: 'want' | 'reading' | 'finished'
  pages: number
  progress: number
  minutes: number
}

function currentBooks(): BookSnapshot[] {
  const seconds = new Map(getDb().getAllSync<{ id: string; s: number }>('SELECT book_id AS id, SUM(seconds) AS s FROM reading_days GROUP BY book_id').map(r => [r.id, r.s]))
  const minutes = (id: string) => Math.round((seconds.get(id) ?? 0) / 60)
  const digital = listBooks()
    .filter(looksLikeBook)
    .map((b): BookSnapshot => {
      const status = { done: 'finished', reading: 'reading', new: 'want' } as const
      return {
        id: b.id,
        title: b.title,
        author: b.author,
        medium: 'digital',
        status: status[bookState(b)],
        pages: b.pageCount ?? 0,
        progress: Math.round(b.progress * 100),
        minutes: minutes(b.id),
      }
    })
  const paper = listPaperBooks().map((b): BookSnapshot => ({
    id: b.id,
    title: b.title,
    author: b.author,
    medium: 'paper',
    status: b.status === 'done' ? 'finished' : b.status,
    pages: b.pageCount ?? 0,
    progress: Math.round(progressOf(b) * 100),
    minutes: minutes(b.id),
  }))
  return [...digital, ...paper]
}

function sentBooks(): Record<string, string> {
  try {
    return JSON.parse(Storage.getItemSync(BOOKS_SENT_KEY) || '{}') as Record<string, string>
  } catch {
    return {}
  }
}

/** Uma vez por dia (e logo após o aceite): os livros que mudaram e o resumo dos hábitos. */
function collectSnapshot(force = false): void {
  const day = localDay()
  if (!accepted() || (!force && Storage.getItemSync(SNAPSHOT_DAY_KEY) === day)) return
  Storage.setItemSync(SNAPSHOT_DAY_KEY, day)
  const books = currentBooks()

  if (canShare('books')) {
    const sent = sentBooks()
    const next: Record<string, string> = {}
    for (const { id, ...props } of books) {
      next[id] = JSON.stringify(props)
      if (sent[id] !== next[id]) track('book_reading_updated', props)
    }
    Storage.setItemSync(BOOKS_SENT_KEY, JSON.stringify(next))
  }

  if (canShare('habits')) {
    const from = new Date()
    from.setDate(from.getDate() - 29)
    const recent = getDb().getFirstSync<{ days: number; seconds: number }>(
      `SELECT COUNT(*) AS days, COALESCE(SUM(seconds), 0) AS seconds FROM (
         SELECT SUM(seconds) AS seconds FROM reading_days WHERE day >= ? GROUP BY day HAVING SUM(seconds) >= 60)`,
      localDay(from),
    ) ?? { days: 0, seconds: 0 }
    const minutes = recent.seconds / 60
    const ids = new Set(books.map(b => b.id))
    track('reading_profile_updated', {
      books_total: books.length,
      books_reading: books.filter(b => b.status === 'reading').length,
      books_finished: books.filter(b => b.status === 'finished').length,
      books_finished_year: listFinished(new Date().getFullYear()).filter(b => ids.has(b.id)).length,
      active_days_30: recent.days,
      minutes_30: minutes,
      avg_minutes_active_day: recent.days ? minutes / recent.days : 0,
      streak: weekStats().streak.current,
      daily_goal_minutes: settings.dailyGoalMinutes(),
    })
  }
}

// ---------- Envio ----------

/** Identificador aleatório desta instalação; nasce no primeiro envio, nunca antes do aceite. */
function installationId(): string {
  let id = Storage.getItemSync(INSTALL_KEY)
  if (!id) {
    id = randomUUID()
    Storage.setItemSync(INSTALL_KEY, id)
  }
  return id
}

function flush(): Promise<void> {
  flushing ??= send().finally(() => (flushing = null))
  return flushing
}

/** Depois de uma escolha da pessoa: envia já, mesmo que outro envio esteja no meio. */
function flushNow(): void {
  retryAt = 0
  void Promise.resolve(flushing).then(flush)
}

async function send(): Promise<void> {
  if (!accepted() || Date.now() < retryAt) return
  try {
    const db = getDb()
    db.runSync('DELETE FROM event_queue WHERE ts < ?', Date.now() - MAX_AGE)
    db.runSync('DELETE FROM event_queue WHERE id NOT IN (SELECT id FROM event_queue ORDER BY ts DESC LIMIT ?)', MAX_QUEUE)
    const token = await accessToken()
    if (!token || !accepted()) return
    // Nesta ordem: o servidor recusa livros e hábitos sem o aceite e o consentimento da conta.
    await syncTerms(token)
    await syncConsent(token)
    let sent = MAX_BATCH
    while (sent === MAX_BATCH && accepted()) sent = await sendBatch(token)
    failures = 0
    retryAt = 0
  } catch {
    failures++
    retryAt = Date.now() + Math.min(60 * 60_000, FLUSH_EVERY * 2 ** Math.min(failures, 6))
  }
}

async function sendBatch(token: string): Promise<number> {
  const db = getDb()
  const rows = db.getAllSync<{ id: string; ts: number; name: string; props: string }>('SELECT id, ts, name, props FROM event_queue ORDER BY ts LIMIT ?', MAX_BATCH)
  if (!rows.length) return 0
  try {
    await request('POST', '/v1/events', {
      token,
      body: {
        anonId: installationId(),
        platform,
        appVersion: appVersion(),
        schemaVersion: EVENT_SCHEMA_VERSION,
        events: rows.map(r => ({ eventId: r.id, ts: r.ts, name: r.name, props: JSON.parse(r.props) as unknown })),
      },
    })
  } catch (err) {
    // Lote recusado por formato (400 ou 422) nunca vai passar: sai da fila. Rede, limite e erro do servidor esperam.
    if (!(err instanceof ApiError) || (err.status !== 400 && err.status !== 422)) throw err
    // O retrato de amanhã manda os livros de novo.
    Storage.removeItemSync(BOOKS_SENT_KEY)
  }
  for (const r of rows) db.runSync('DELETE FROM event_queue WHERE id = ?', r.id)
  return rows.length
}

/** O servidor registra a escolha da conta: vale também para o que ele mesmo mede. */
async function syncConsent(token: string): Promise<void> {
  const id = accountState().account?.id
  const granted = SHARING_GROUPS.some(settings.shares)
  if (!id || Storage.getItemSync(CONSENT_KEY) === `${id}:${granted}`) return
  await request('POST', '/v1/me/analytics-consent', { token, body: { granted } })
  Storage.setItemSync(CONSENT_KEY, `${id}:${granted}`)
}

// ---------- Escolhas da pessoa ----------

/** Liga ou desliga um grupo. O que foi desligado sai da fila na hora. */
export function setSharing(group: SharingGroup, on: boolean): void {
  settings.setShares(group, on)
  if (on) collectSnapshot(true)
  else getDb().runSync('DELETE FROM event_queue WHERE sharing_group = ?', group)
  flushNow()
}

function onTermsAccepted(): void {
  const entry = takeEntry()
  if (entry) track(entry.newAccount ? 'signup_completed' : 'login_completed', { method: entry.method })
  collectSnapshot(true)
  flushNow()
}

/** Ao sair da conta, o que ainda não foi enviado não vai mais, e a próxima conta começa do zero. */
function resetTelemetry(): void {
  getDb().runSync('DELETE FROM event_queue')
  for (const key of [INSTALL_KEY, BOOKS_SENT_KEY, SNAPSHOT_DAY_KEY, CONSENT_KEY]) Storage.removeItemSync(key)
}

/** Apaga do servidor o que este aparelho já enviou. */
export async function forgetSentData(): Promise<void> {
  await flushing
  getDb().runSync('DELETE FROM event_queue')
  const anonId = Storage.getItemSync(INSTALL_KEY)
  if (!anonId) return
  await request('POST', '/v1/events/forget', { body: { anonId } })
  Storage.removeItemSync(INSTALL_KEY)
}

/** Liga a medição enquanto o app está aberto. Devolve como desligar. */
export function initTelemetry(): () => void {
  let previous = accountState()
  if (!previous.account) resetTelemetry()
  const tick = () => {
    collectSnapshot()
    void flush()
  }
  const opened = () => {
    track('app_opened', { theme: settings.theme() })
    tick()
  }
  opened()
  const stopAccount = onAccountChange(() => {
    const now = accountState()
    const before = previous
    previous = now
    if (now.account?.id !== before.account?.id) resetTelemetry()
    if (now.termsAccepted && (!before.termsAccepted || now.account?.id !== before.account?.id)) onTermsAccepted()
  })
  const timer = setInterval(tick, FLUSH_EVERY)
  let inBackground = false
  const appState = AppState.addEventListener('change', next => {
    if (next === 'background') inBackground = true
    if (next !== 'active' || !inBackground) return
    inBackground = false
    opened()
  })
  return () => {
    stopAccount()
    clearInterval(timer)
    appState.remove()
  }
}
