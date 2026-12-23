import { app, Notification, type BrowserWindow } from 'electron'
import {
  noticeTarget,
  type ClubMethod,
  type ClubReply,
  type ClubTarget,
  type MeetingReminders,
  type ReminderMeeting
} from '@shared/clubs'
import { t } from '../i18n'
import { accessToken } from './account'
import { ApiError, request } from './api'
import { getRaw, setRaw } from './settings'

/**
 * Clubes de leitura no Windows. A tela chama a API por aqui, porque a sessão da conta
 * mora no processo principal. Os avisos chegam pela caixa de entrada do servidor
 * enquanto o app está aberto, e os lembretes de encontro ficam guardados no computador.
 */

let getWindow: () => BrowserWindow | null = () => null

// ---------- Chamadas ----------

/**
 * Só os caminhos dos clubes e dos avisos passam por aqui. Na busca, o espaço
 * vem como "+" (URLSearchParams); o resto do texto já chega codificado com %.
 */
const ALLOWED_PATH = /^\/v1\/(clubs|notifications)(\/[A-Za-z0-9_-]+)*(\?[A-Za-z0-9_=&:.%+-]*)?$/
const METHODS: ClubMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']

export async function clubCall<T>(method: unknown, path: unknown, body?: unknown): Promise<ClubReply<T>> {
  if (!METHODS.includes(method as ClubMethod) || typeof path !== 'string' || !ALLOWED_PATH.test(path)) {
    return { ok: false, status: 400, code: 'BAD_REQUEST' }
  }
  const token = await accessToken()
  if (!token) return { ok: false, status: 0, code: 'NETWORK' }
  try {
    const data = await request<T>(method as ClubMethod, path, { token, body })
    return { ok: true, data }
  } catch (err) {
    if (err instanceof ApiError) return { ok: false, status: err.status, code: err.code }
    return { ok: false, status: 0, code: 'NETWORK' }
  }
}

// ---------- Capas ----------

const COVER_HOSTS = /(^|\.)(openlibrary\.org|archive\.org|books\.google\.com|books\.googleusercontent\.com)$/
const MAX_COVER_BYTES = 2 * 1024 * 1024
const MAX_COVERS = 80
const covers = new Map<string, string | null>()

function trustedCover(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && COVER_HOSTS.test(u.hostname)
  } catch {
    return false
  }
}

/** Lê o corpo até o teto; passou dele, desiste sem guardar o resto na memória. */
async function readCapped(res: Response, max: number): Promise<Buffer | null> {
  const reader = res.body?.getReader()
  if (!reader) return null
  const parts: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel().catch(() => {})
      return null
    }
    parts.push(value)
  }
  return Buffer.concat(parts)
}

/** A capa do livro do clube como data URL (a tela não busca nada fora do app). */
export async function clubCover(url: unknown): Promise<string | null> {
  if (typeof url !== 'string' || !trustedCover(url)) return null
  if (covers.has(url)) return covers.get(url)!
  let result: string | null = null
  try {
    // Cada salto conferido: um redirecionamento não leva o processo principal para a rede local.
    let target = url
    let res: Response | null = null
    for (let hop = 0; hop < 4; hop++) {
      res = await fetch(target, { redirect: 'manual', signal: AbortSignal.timeout(10_000) })
      const next = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null
      if (!next) break
      target = new URL(next, target).href
      if (!trustedCover(target)) return null
      res = null
    }
    const type = /^image\/(jpeg|png|webp|gif)\b/.exec(res?.headers.get('content-type') ?? '')?.[0]
    if (res?.ok && type && Number(res.headers.get('content-length') ?? 0) <= MAX_COVER_BYTES) {
      const bytes = await readCapped(res, MAX_COVER_BYTES)
      if (bytes?.length) result = `data:${type};base64,${bytes.toString('base64')}`
    }
  } catch {
    return null // sem internet: tenta de novo na próxima vez
  }
  if (covers.size >= MAX_COVERS) covers.delete(covers.keys().next().value as string)
  covers.set(url, result)
  return result
}

// ---------- Abrir pelo aviso ----------

/** Traz a janela para a frente e leva a tela ao clube certo. */
export function openTarget(target: ClubTarget): void {
  const w = getWindow()
  if (!w || w.isDestroyed()) return
  if (w.isMinimized()) w.restore()
  w.show()
  w.focus()
  w.webContents.send('clubs:open', target)
}

let pendingTarget: ClubTarget | null = null

/** Alvo que chegou antes de a tela estar pronta (o app abriu por um link). */
export function queueTarget(target: ClubTarget): void {
  pendingTarget = target
}

export function takePendingTarget(): ClubTarget | null {
  const target = pendingTarget
  pendingTarget = null
  return target
}

/** Avisos vivos: sem a referência, o Windows perde o clique. */
const shown = new Set<Notification>()

function showNotice(title: string, body: string, target: ClubTarget): void {
  if (!Notification.isSupported()) return
  const n = new Notification({ title, body })
  shown.add(n)
  const forget = (): void => void shown.delete(n)
  n.on('click', () => {
    forget()
    openTarget(target)
  })
  n.on('close', forget)
  n.on('failed', forget)
  n.show()
}

// ---------- Caixa de entrada ----------

const LAST_NOTICE_KEY = 'clubs_last_notice'
const POLL_EVERY = 60_000
let pollTimer: ReturnType<typeof setInterval> | null = null
let polling = false

interface InboxItem {
  id: number
  kind: string
  clubId: string | null
  clubName: string | null
  payload: Record<string, unknown>
  readAt: string | null
}

/** Último aviso já visto, por conta (quem troca de conta não recebe os avisos da outra). */
function lastSeen(accountId: string): number | null {
  try {
    const all = JSON.parse(getRaw(LAST_NOTICE_KEY) || '{}') as Record<string, number>
    return typeof all[accountId] === 'number' ? all[accountId] : null
  } catch {
    return null
  }
}

function saveLastSeen(accountId: string, id: number): void {
  let all: Record<string, number> = {}
  try {
    all = JSON.parse(getRaw(LAST_NOTICE_KEY) || '{}') as Record<string, number>
  } catch {
    /* começa de novo */
  }
  setRaw(LAST_NOTICE_KEY, JSON.stringify({ ...all, [accountId]: id }))
}

let currentAccount: string | null = null

async function pollInbox(): Promise<void> {
  const accountId = currentAccount
  if (!accountId || polling) return
  polling = true
  try {
    const after = lastSeen(accountId)
    const reply = await clubCall<InboxItem[]>('GET', `/v1/notifications${after ? `?after=${after}` : ''}`)
    if (!reply.ok || currentAccount !== accountId) return
    const items = reply.data
    if (!items.length) return
    const newest = Math.max(...items.map((i) => i.id))
    saveLastSeen(accountId, newest)
    // Primeira vez neste computador: o que já estava lá não vira uma enxurrada de avisos.
    if (after === null) return
    const w = getWindow()
    w?.webContents.send('clubs:changed')
    const fresh = items.filter((i) => !i.readAt).sort((a, b) => a.id - b.id).slice(-3)
    for (const item of fresh) {
      const club = item.clubName ?? t('clubs.title')
      showNotice(t(`clubs.notice.${item.kind}.title`), t(`clubs.notice.${item.kind}.body`, { club }), noticeTarget(item.kind, item.clubId, item.payload ?? {}))
    }
  } finally {
    polling = false
  }
}

/** Conta mudou: começa ou para de olhar a caixa de entrada. */
export function clubsAccountChanged(accountId: string | null): void {
  if (accountId === currentAccount) return
  currentAccount = accountId
  if (pollTimer) clearInterval(pollTimer)
  pollTimer = null
  if (!accountId) return
  void pollInbox()
  pollTimer = setInterval(() => void pollInbox(), POLL_EVERY)
}

// ---------- Lembretes de encontro ----------

const REMINDERS_KEY = 'club_meeting_reminders'
const DAY = 24 * 60 * 60_000
const QUARTER = 15 * 60_000
let reminderTimer: ReturnType<typeof setInterval> | null = null

interface StoredReminder extends ReminderMeeting, MeetingReminders {
  /** De quem é o lembrete: com outra conta (ou ninguém) no computador, ele não aparece. */
  accountId: string
  /** Lembretes que já saíram. */
  fired: ('day' | 'quarter')[]
}

function readReminders(): Record<string, StoredReminder> {
  try {
    return JSON.parse(getRaw(REMINDERS_KEY) || '{}') as Record<string, StoredReminder>
  } catch {
    return {}
  }
}

function writeReminders(all: Record<string, StoredReminder>): void {
  setRaw(REMINDERS_KEY, JSON.stringify(all))
}

export function getReminders(meetingId: unknown): MeetingReminders | null {
  if (typeof meetingId !== 'string') return null
  const r = readReminders()[meetingId]
  if (r && r.accountId !== currentAccount) return null
  return r ? { dayBefore: r.dayBefore, quarterBefore: r.quarterBefore } : null
}

/** Guarda (ou tira, com os dois desligados) os lembretes de um encontro. */
export function setReminders(meeting: ReminderMeeting, choice: MeetingReminders): MeetingReminders | null {
  if (!meeting || typeof meeting.id !== 'string' || Number.isNaN(Date.parse(meeting.startsAt)) || !currentAccount) return null
  const all = readReminders()
  if (!choice?.dayBefore && !choice?.quarterBefore) {
    delete all[meeting.id]
    writeReminders(all)
    return null
  }
  const before = all[meeting.id]
  all[meeting.id] = {
    id: meeting.id,
    accountId: currentAccount,
    clubId: String(meeting.clubId),
    clubName: String(meeting.clubName).slice(0, 80),
    startsAt: meeting.startsAt,
    dayBefore: !!choice.dayBefore,
    quarterBefore: !!choice.quarterBefore,
    // Mudou a hora do encontro: os lembretes valem de novo.
    fired: before && before.startsAt === meeting.startsAt ? before.fired : []
  }
  writeReminders(all)
  return { dayBefore: !!choice.dayBefore, quarterBefore: !!choice.quarterBefore }
}

function checkReminders(): void {
  const all = readReminders()
  const now = Date.now()
  let changed = false
  for (const [id, r] of Object.entries(all)) {
    // Lembrete de outra conta (ou de uma versão sem dono): sai sem avisar ninguém.
    if (r.accountId !== currentAccount) {
      if (!r.accountId || !currentAccount) {
        delete all[id]
        changed = true
      }
      continue
    }
    const start = Date.parse(r.startsAt)
    if (now > start) {
      delete all[id]
      changed = true
      continue
    }
    const target: ClubTarget = { kind: 'meeting', clubId: r.clubId, meetingId: r.id }
    if (r.quarterBefore && !r.fired.includes('quarter') && now >= start - QUARTER) {
      showNotice(t('clubs.reminder.soonTitle'), t('clubs.reminder.soonBody', { club: r.clubName }), target)
      r.fired.push('quarter', 'day')
      changed = true
    } else if (r.dayBefore && !r.fired.includes('day') && now >= start - DAY && now < start - QUARTER) {
      showNotice(t('clubs.reminder.dayTitle'), t('clubs.reminder.dayBody', { club: r.clubName }), target)
      r.fired.push('day')
      changed = true
    }
  }
  if (changed) writeReminders(all)
}

// ---------- Ciclo de vida ----------

export function initClubs(window: () => BrowserWindow | null): void {
  getWindow = window
  reminderTimer = setInterval(checkReminders, 30_000)
  checkReminders()
  // Voltou para o app: olha a caixa de entrada sem esperar o próximo minuto.
  app.on('browser-window-focus', () => void pollInbox())
}

export function stopClubs(): void {
  if (pollTimer) clearInterval(pollTimer)
  if (reminderTimer) clearInterval(reminderTimer)
  pollTimer = reminderTimer = null
}

// ---------- Links pinhabook:// ----------

/** O alvo de um link pinhabook:// (por enquanto, só convites de clube). */
export function targetFromUrl(url: string): ClubTarget | null {
  const m = /^pinhabook:\/\/clubs\/invite\/([A-Za-z0-9_-]{10,20})\/?$/i.exec(url.trim())
  return m ? { kind: 'invite', code: m[1] } : null
}
