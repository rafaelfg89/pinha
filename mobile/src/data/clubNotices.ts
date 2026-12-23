import * as Notifications from 'expo-notifications'
import { AndroidImportance } from 'expo-notifications'
import { Storage } from 'expo-sqlite/kv-store'
import { Platform } from 'react-native'
import type { Locale } from '@/i18n'
import { accessToken } from './account'
import { request } from './api'

// Avisos dos clubes. Dois caminhos, como decidido em 22/12/2026:
// - Lembretes de encontro (um dia antes e 15 minutos antes): agendados aqui, no
//   próprio aparelho, quando a pessoa confirma presença. Nada passa pelo servidor.
// - "Sala aberta", respostas e convites: chegam pelo servidor (Firebase, no
//   Android). Para isso o aparelho se registra com o token dele.
// A permissão é pedida só quando um aviso é útil (ao confirmar presença ou
// entrar num clube), nunca ao abrir o app.

export interface NoticePreferences {
  meetings: boolean
  roomOpen: boolean
  messages: boolean
  invites: boolean
}

type T = (key: string, vars?: Record<string, string | number>) => string

export const CLUB_CHANNEL = 'clubs'
const MEETING_CHANNEL = 'club-meetings'
const REMINDERS_KEY = 'club_meeting_reminders'
const DAY = 86_400_000
const QUARTER = 15 * 60_000

async function authed<R>(method: 'GET' | 'PUT' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<R | null> {
  const token = await accessToken()
  if (!token) return null
  return request<R>(method, path, { token, body })
}

// ---------- Permissão e canais ----------

/** Os canais do Android: um para os avisos do servidor, outro para os lembretes. Nome na língua do app. */
export async function ensureClubChannels(t: T): Promise<void> {
  if (Platform.OS !== 'android') return
  await Notifications.setNotificationChannelAsync(CLUB_CHANNEL, { name: t('clubs.channel.clubs'), importance: AndroidImportance.HIGH })
  await Notifications.setNotificationChannelAsync(MEETING_CHANNEL, { name: t('clubs.channel.meetings'), importance: AndroidImportance.DEFAULT })
}

export async function noticesAllowed(): Promise<boolean> {
  try {
    return (await Notifications.getPermissionsAsync()).granted
  } catch {
    return false
  }
}

/** Mostrar a pré-permissão (K19) só se o sistema ainda pode perguntar. */
export async function shouldAskNotices(): Promise<boolean> {
  try {
    const p = await Notifications.getPermissionsAsync()
    return !p.granted && p.canAskAgain
  } catch {
    return false
  }
}

/** Pede a permissão do sistema e, se veio, registra o aparelho. */
export async function askNotices(t: T, locale: Locale): Promise<boolean> {
  try {
    const p = await Notifications.requestPermissionsAsync()
    if (!p.granted) return false
    await ensureClubChannels(t)
    await registerDevice(locale)
    return true
  } catch {
    return false
  }
}

// ---------- Aparelho ----------

const pushLocale = (locale: Locale): 'pt' | 'en' | 'es' => (locale === 'pt-BR' ? 'pt' : locale)

/**
 * Manda ao servidor o token do Firebase deste aparelho. Só no Android e só com a
 * permissão já dada; sem o Firebase configurado no app, o pedido falha e os
 * avisos ficam na caixa de entrada.
 */
export async function registerDevice(locale: Locale, known?: string): Promise<void> {
  if (Platform.OS !== 'android' || !(await noticesAllowed())) return
  try {
    const token = known ?? (await Notifications.getDevicePushTokenAsync()).data
    if (typeof token !== 'string' || token.length < 20) return
    await authed('POST', '/v1/push-tokens', { token, platform: 'android', locale: pushLocale(locale) })
  } catch {
    // sem Firebase ou sem internet: tenta na próxima abertura
  }
}

/** Ao sair da conta: este aparelho para de receber os avisos dela. */
export async function forgetDevice(): Promise<void> {
  if (Platform.OS !== 'android') return
  try {
    const { data } = await Notifications.getDevicePushTokenAsync()
    if (typeof data === 'string') await authed('DELETE', '/v1/push-tokens', { token: data })
  } catch {
    // o servidor apaga o token sozinho quando o Google diz que ele não vale mais
  }
}

// ---------- Preferências ----------

export const getNoticePreferences = () => authed<NoticePreferences>('GET', '/v1/notifications/preferences')
export const setNoticePreferences = (input: Partial<NoticePreferences>) => authed<NoticePreferences>('PUT', '/v1/notifications/preferences', input)

// ---------- Lembretes de encontro (no aparelho) ----------

export interface ReminderChoice {
  dayBefore: boolean
  quarterBefore: boolean
}

type Reminders = Record<string, ReminderChoice & { ids: string[] }>

function readReminders(): Reminders {
  try {
    return JSON.parse(Storage.getItemSync(REMINDERS_KEY) || '{}') as Reminders
  } catch {
    return {}
  }
}

function writeReminders(r: Reminders) {
  Storage.setItemSync(REMINDERS_KEY, JSON.stringify(r))
}

/** Os lembretes escolhidos para um encontro, ou null se não há nenhum agendado. */
export function remindersFor(meetingId: string): ReminderChoice | null {
  const r = readReminders()[meetingId]
  return r ? { dayBefore: r.dayBefore, quarterBefore: r.quarterBefore } : null
}

export async function cancelMeetingReminders(meetingId: string): Promise<void> {
  const all = readReminders()
  for (const id of all[meetingId]?.ids ?? []) {
    try {
      await Notifications.cancelScheduledNotificationAsync(id)
    } catch {
      // já saiu
    }
  }
  delete all[meetingId]
  writeReminders(all)
}

/**
 * Agenda "amanhã" e "em 15 minutos" para um encontro confirmado. Refazer não
 * duplica: os anteriores saem antes. Sem permissão, não agenda nada.
 */
export async function scheduleMeetingReminders(
  t: T,
  meeting: { id: string; startsAt: string; clubId: string; clubName: string },
  which: ReminderChoice = { dayBefore: true, quarterBefore: true },
): Promise<number> {
  await cancelMeetingReminders(meeting.id)
  if (!(await noticesAllowed())) return 0
  await ensureClubChannels(t).catch(() => undefined)
  const start = new Date(meeting.startsAt).getTime()
  const url = `pinhabook://clubs/${meeting.clubId}/meeting/${meeting.id}`
  const plan: [number, string, string][] = []
  if (which.dayBefore) plan.push([start - DAY, t('clubs.reminder.dayTitle'), t('clubs.reminder.dayBody', { club: meeting.clubName })])
  if (which.quarterBefore) plan.push([start - QUARTER, t('clubs.reminder.soonTitle'), t('clubs.reminder.soonBody', { club: meeting.clubName })])
  const ids: string[] = []
  for (const [at, title, body] of plan) {
    if (at <= Date.now()) continue
    try {
      ids.push(
        await Notifications.scheduleNotificationAsync({
          content: { title, body, data: { url } },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(at), channelId: MEETING_CHANNEL },
        }),
      )
    } catch {
      // segue: o encontro continua na agenda do clube
    }
  }
  const all = readReminders()
  if (which.dayBefore || which.quarterBefore) all[meeting.id] = { ...which, ids }
  writeReminders(all)
  return ids.length
}

// ---------- Toque no aviso ----------

/**
 * Para onde leva o toque num aviso dos clubes. Os do servidor trazem `kind` e
 * ids; os lembretes, a `url`. Devolve null quando o aviso não é dos clubes.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const id = (v: unknown): string | null => (typeof v === 'string' && UUID.test(v) ? v : null)

export function clubRouteFor(data: Record<string, unknown> | undefined): string | null {
  if (!data) return null
  const url = data.url
  // Só os caminhos que os lembretes daqui montam: clube e encontro, com ids no formato certo.
  if (typeof url === 'string') {
    const m = /^pinhabook:\/\/clubs\/([0-9a-f-]{36})(?:\/meeting\/([0-9a-f-]{36}))?$/i.exec(url)
    if (m && id(m[1]) && (!m[2] || id(m[2]))) return m[2] ? `/clubs/${m[1]}/meeting/${m[2]}` : `/clubs/${m[1]}`
    return null
  }
  const clubId = id(data.clubId)
  if (!clubId) return typeof data.kind === 'string' ? '/clubs' : null
  if (data.kind === 'room_open' && id(data.meetingId)) return `/clubs/${clubId}/meeting/${data.meetingId}`
  if (data.kind === 'reply' && id(data.stageId)) return `/clubs/${clubId}/stage/${data.stageId}`
  // Recusado na revisão da busca: os ajustes, onde quem criou muda o nome ou o sobre e pede de novo.
  if (data.kind === 'club_listing_rejected') return `/clubs/${clubId}/settings`
  return `/clubs/${clubId}`
}

/**
 * Ao sair da conta, por qualquer caminho (botão, sessão vencida, termos recusados): o aparelho
 * para de receber os avisos dela e os lembretes de encontro saem da agenda. Invalidar o token no
 * próprio aparelho vale mesmo sem internet: o servidor descarta o token que o Google recusar.
 */
export async function forgetLocally(): Promise<void> {
  const all = readReminders()
  for (const r of Object.values(all)) {
    for (const nid of r.ids) await Notifications.cancelScheduledNotificationAsync(nid).catch(() => {})
  }
  writeReminders({})
  if (Platform.OS === 'android') await Notifications.unregisterForNotificationsAsync().catch(() => {})
}
