import { app } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import { cleanEvent, EVENT_SCHEMA_VERSION, EVENTS, looksLikeBook, type SharingGroup } from '@shared/telemetry'
import type { Settings } from '@shared/types'
import { getDb, localDay, uuidv7 } from '../db'
import { t } from '../i18n'
import { accessToken, accountState, syncTerms } from './account'
import { ApiError, request } from './api'
import { listDocuments } from './library'
import { listPaperBooks } from './paper'
import { statsSummary } from './reading'
import { getRaw, getSettings, setRaw } from './settings'

/**
 * Dados enviados ao servidor do Pinha Book. Três condições, sempre: conta aberta, termos aceitos e
 * o grupo ligado em Ajustes › Privacidade. Sem uma delas, o evento nem entra na fila.
 */

const FLUSH_EVERY = 60_000
const MAX_BATCH = 200
const MAX_QUEUE = 5000
const MAX_AGE = 7 * 86_400_000
const INSTALL_KEY = 'anon_id'
const BOOKS_SENT_KEY = 'telemetry_books_sent'
const SNAPSHOT_DAY_KEY = 'telemetry_snapshot_day'
const CONSENT_KEY = 'telemetry_consent'

const SETTING: Record<SharingGroup, 'shareBooks' | 'shareHabits' | 'shareUsage'> = {
  books: 'shareBooks',
  habits: 'shareHabits',
  usage: 'shareUsage'
}

let timer: ReturnType<typeof setInterval> | null = null
let flushing: Promise<void> | null = null
let retryAt = 0
let failures = 0

const accepted = (): boolean => {
  const s = accountState()
  return !!s.account && s.termsAccepted
}
const canShare = (group: SharingGroup): boolean => accepted() && getSettings()[SETTING[group]]
const sharesAnything = (s: Settings = getSettings()): boolean => s.shareBooks || s.shareHabits || s.shareUsage

export function track(name: string, props: Record<string, unknown> = {}): void {
  try {
    const spec = Object.hasOwn(EVENTS, name) ? EVENTS[name] : undefined
    if (!spec || !canShare(spec.group)) return
    const clean = cleanEvent(name, props)
    if (!clean) return console.error('[dados] evento fora da lista:', name)
    getDb()
      .prepare('INSERT INTO event_queue (id, ts, sharing_group, name, props) VALUES (?, ?, ?, ?, ?)')
      .run(uuidv7(), Date.now(), spec.group, name, JSON.stringify(clean))
  } catch (err) {
    // Medir nunca atrapalha a leitura.
    console.error('[dados] não entrou na fila', err)
  }
}

// ---------- Retrato do dia: livros e hábitos ----------

function minutesByBook(sql: string): Map<string, number> {
  const rows = getDb().prepare(sql).all() as unknown as { id: string; seconds: number }[]
  return new Map(rows.map((r) => [r.id, Math.round(Number(r.seconds) / 60)]))
}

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
  const digitalMinutes = minutesByBook('SELECT document_id AS id, SUM(seconds) AS seconds FROM reading_days GROUP BY document_id')
  const paperMinutes = minutesByBook('SELECT book_id AS id, SUM(seconds) AS seconds FROM paper_reading_days GROUP BY book_id')
  const digital = listDocuments()
    .filter(looksLikeBook)
    .map((d): BookSnapshot => {
      const pages = d.pageCount ?? 0
      const finished = !!d.position && d.position.maxPage >= pages - 1
      return {
        id: d.id,
        title: d.title,
        author: d.author,
        medium: 'digital',
        status: finished ? 'finished' : d.position ? 'reading' : 'want',
        pages,
        progress: finished ? 100 : Math.round(((d.position?.page ?? 0) / pages) * 100),
        minutes: digitalMinutes.get(d.id) ?? 0
      }
    })
  const paper = listPaperBooks().map((b): BookSnapshot => {
    const finished = b.status === 'done'
    return {
      id: b.id,
      title: b.title,
      author: b.author,
      medium: 'paper',
      status: b.status === 'done' ? 'finished' : b.status,
      pages: b.pageCount ?? 0,
      progress: finished ? 100 : b.pageCount && b.currentPage ? Math.round((b.currentPage / b.pageCount) * 100) : 0,
      minutes: paperMinutes.get(b.id) ?? 0
    }
  })
  return [...digital, ...paper]
}

/** Uma vez por dia (e logo após o aceite): os livros que mudaram e o resumo dos hábitos. */
function collectSnapshot(force = false): void {
  if (!accepted()) return
  const day = localDay()
  if (!force && getRaw(SNAPSHOT_DAY_KEY) === day) return
  setRaw(SNAPSHOT_DAY_KEY, day)
  const books = currentBooks()

  if (canShare('books')) {
    let sent: Record<string, string> = {}
    try {
      sent = JSON.parse(getRaw(BOOKS_SENT_KEY) || '{}')
    } catch {
      /* manda de novo */
    }
    const next: Record<string, string> = {}
    for (const { id, ...props } of books) {
      const hash = createHash('sha256').update(JSON.stringify(props)).digest('base64url').slice(0, 16)
      if (sent[id] !== hash) track('book_reading_updated', props)
      next[id] = hash
    }
    setRaw(BOOKS_SENT_KEY, JSON.stringify(next))
  }

  if (canShare('habits')) {
    const from = new Date()
    from.setDate(from.getDate() - 29)
    const recent = getDb()
      .prepare(
        `SELECT COUNT(*) AS days, COALESCE(SUM(seconds), 0) AS seconds FROM (
           SELECT day, SUM(seconds) AS seconds FROM (
             SELECT day, seconds FROM reading_days UNION ALL SELECT day, seconds FROM paper_reading_days
           ) WHERE day >= ? GROUP BY day HAVING SUM(seconds) >= 60
         )`
      )
      .get(localDay(from)) as { days: number; seconds: number }
    const stats = statsSummary()
    const minutes = Number(recent.seconds) / 60
    track('reading_profile_updated', {
      books_total: books.length,
      books_reading: books.filter((b) => b.status === 'reading').length,
      books_finished: books.filter((b) => b.status === 'finished').length,
      books_finished_year: stats.finishedThisYear,
      active_days_30: Number(recent.days),
      minutes_30: minutes,
      avg_minutes_active_day: recent.days ? minutes / Number(recent.days) : 0,
      streak: stats.streak.current,
      daily_goal_minutes: stats.dailyGoalMinutes
    })
  }
}

// ---------- Envio ----------

/** Identificador aleatório desta instalação; nasce no primeiro envio, nunca antes do aceite. */
function installationId(): string {
  let id = getRaw(INSTALL_KEY)
  if (!id) {
    id = randomUUID()
    setRaw(INSTALL_KEY, id)
  }
  return id
}

function flush(): Promise<void> {
  flushing ??= send().finally(() => (flushing = null))
  return flushing
}

interface QueuedEvent {
  id: string
  ts: number
  name: string
  props: string
}

async function send(): Promise<void> {
  if (!accepted() || Date.now() < retryAt) return
  try {
    const db = getDb()
    db.prepare('DELETE FROM event_queue WHERE ts < ?').run(Date.now() - MAX_AGE)
    db.prepare('DELETE FROM event_queue WHERE id NOT IN (SELECT id FROM event_queue ORDER BY ts DESC LIMIT ?)').run(MAX_QUEUE)

    const token = await accessToken()
    if (!token || !accepted()) return
    await syncTerms(token)
    await syncConsent(token)
    let sent = MAX_BATCH
    while (sent === MAX_BATCH) sent = await sendBatch(token)
    failures = 0
    retryAt = 0
  } catch {
    failures++
    retryAt = Date.now() + Math.min(60 * 60_000, FLUSH_EVERY * 2 ** Math.min(failures, 6))
  }
}

async function sendBatch(token: string): Promise<number> {
  const rows = getDb().prepare('SELECT id, ts, name, props FROM event_queue ORDER BY ts LIMIT ?').all(MAX_BATCH) as unknown as QueuedEvent[]
  if (!rows.length) return 0
  try {
    await request('POST', '/v1/events', {
      token,
      body: {
        anonId: installationId(),
        platform: 'windows',
        appVersion: app.getVersion(),
        schemaVersion: EVENT_SCHEMA_VERSION,
        events: rows.map((r) => ({ eventId: r.id, ts: r.ts, name: r.name, props: JSON.parse(r.props) }))
      }
    })
  } catch (err) {
    // Lote recusado por formato nunca vai passar: sai da fila. Rede, limite e erro do servidor esperam.
    if (!(err instanceof ApiError) || ![400, 413, 422].includes(err.status)) throw err
  }
  const remove = getDb().prepare('DELETE FROM event_queue WHERE id = ?')
  for (const r of rows) remove.run(r.id)
  return rows.length
}

/** O servidor registra a escolha da conta: vale também para o que ele mesmo mede. */
async function syncConsent(token: string): Promise<void> {
  const id = accountState().account?.id
  const granted = sharesAnything()
  if (!id || getRaw(CONSENT_KEY) === `${id}:${granted}`) return
  await request('POST', '/v1/me/analytics-consent', { token, body: { granted } })
  setRaw(CONSENT_KEY, `${id}:${granted}`)
}

// ---------- Escolhas da pessoa ----------

/** Depois de mudar os ajustes: o que foi desligado sai da fila na hora. */
export function sharingChanged(before: Settings, after: Settings): void {
  let turnedOn = false
  let changed = false
  for (const group of Object.keys(SETTING) as SharingGroup[]) {
    const key = SETTING[group]
    if (before[key] === after[key]) continue
    changed = true
    if (after[key]) turnedOn = true
    else getDb().prepare('DELETE FROM event_queue WHERE sharing_group = ?').run(group)
  }
  if (!changed) return
  if (turnedOn) collectSnapshot(true)
  retryAt = 0
  void flush()
}

export function onTermsAccepted(): void {
  retryAt = 0
  collectSnapshot(true)
  void flush()
}

/** Ao sair da conta, o que ainda não foi enviado não vai mais, e a próxima conta começa do zero. */
export function resetTelemetry(): void {
  getDb().exec('DELETE FROM event_queue')
  for (const key of [INSTALL_KEY, BOOKS_SENT_KEY, SNAPSHOT_DAY_KEY, CONSENT_KEY]) setRaw(key, '')
}

/** Apaga do servidor o que este computador já enviou. */
export async function forgetSentData(): Promise<void> {
  await flushing
  getDb().exec('DELETE FROM event_queue')
  const id = getRaw(INSTALL_KEY)
  if (!id) return
  try {
    await request('POST', '/v1/events/forget', { body: { anonId: id } })
  } catch {
    throw new Error(t('privacy.forget.failed'))
  }
  setRaw(INSTALL_KEY, '')
}

export function initTelemetry(): void {
  track('app_opened', { theme: getSettings().theme })
  collectSnapshot()
  void flush()
  timer = setInterval(() => {
    collectSnapshot()
    void flush()
  }, FLUSH_EVERY)
}

export function disposeTelemetry(): void {
  if (timer) clearInterval(timer)
  timer = null
}
