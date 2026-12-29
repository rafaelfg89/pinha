/**
 * Avisos dos clubes: a caixa de entrada do app, as preferências e o push.
 *
 * Lembretes de encontro **não** passam por aqui: o app agenda no próprio
 * aparelho quando a pessoa confirma presença. Daqui saem só os avisos que
 * dependem de algo acontecer agora (a sala abriu, alguém respondeu).
 *
 * Cada aviso é uma linha de `notification`, gravada junto com o que o causou.
 * O envio vem logo depois (`jobs/pushLoop.ts` chama `deliverPushes`): se o
 * Google falhar, tenta de novo, e a caixa de entrada já tem o aviso de qualquer jeito.
 */

import { and, asc, desc, eq, gt, inArray, isNull, lt, min, or, sql } from 'drizzle-orm'
import type { Database, Transaction } from '../db/client.ts'
import { club, notification, notificationPreference, pushToken } from '../db/schema.ts'
import { pushConfigured, sendPush, type PushMessage } from '../notify/fcm.ts'

export type NotificationKind = (typeof notification.$inferInsert)['kind']
export type Locale = 'pt' | 'en' | 'es'
type Preferences = { meetings: boolean; roomOpen: boolean; messages: boolean; invites: boolean }

const DEFAULTS: Preferences = { meetings: true, roomOpen: true, messages: true, invites: true }

/** Que preferência desliga cada tipo. Sem entrada: aviso de serviço, sempre vai. */
const GATE: Partial<Record<NotificationKind, keyof Preferences>> = {
  room_open: 'roomOpen',
  reply: 'messages',
  join_request: 'invites',
  join_approved: 'invites',
}

/** Avisos que só valem na hora. Depois disso, não adianta mais o push. */
const FRESH_FOR_MS: Partial<Record<NotificationKind, number>> = { room_open: 3 * 3600_000 }

/**
 * Quando cada tentativa pode sair, contado de quando o aviso nasceu: na hora,
 * 1 min, 5 min, 30 min e 2 h. Espaçadas, para o Google fora do ar por alguns
 * minutos não gastar todas de uma vez.
 */
const RETRY_AT_MS = [0, 60_000, 5 * 60_000, 30 * 60_000, 2 * 3600_000]
const MAX_ATTEMPTS = RETRY_AT_MS.length

// ------------------------------------------------------------ preferências

export async function getPreferences(db: Database, accountId: string): Promise<Preferences> {
  const [row] = await db.select().from(notificationPreference).where(eq(notificationPreference.accountId, accountId)).limit(1)
  return row ? { meetings: row.meetings, roomOpen: row.roomOpen, messages: row.messages, invites: row.invites } : DEFAULTS
}

export async function setPreferences(db: Database, accountId: string, input: Partial<Preferences>): Promise<Preferences> {
  const next = { ...(await getPreferences(db, accountId)), ...input }
  await db
    .insert(notificationPreference)
    .values({ accountId, ...next })
    .onConflictDoUpdate({ target: notificationPreference.accountId, set: { ...next, updatedAt: new Date() } })
  return next
}

// ----------------------------------------------------------- aparelhos

/** O mesmo aparelho em outra conta passa a ser dela: quem entrou por último recebe. */
/** Aparelhos por conta: mais que isso é lixo ou abuso, e cada um vira uma chamada ao Firebase. */
export const MAX_PUSH_TOKENS = 10

export async function registerPushToken(db: Database, accountId: string, input: { token: string; platform: 'android' | 'ios'; locale: Locale }) {
  await db.transaction(async (tx) => {
    await tx
      .insert(pushToken)
      .values({ accountId, ...input })
      .onConflictDoUpdate({ target: pushToken.token, set: { accountId, platform: input.platform, locale: input.locale, lastSeenAt: new Date() } })
    // Passou do teto: sai o aparelho visto há mais tempo.
    const mine = await tx.select({ token: pushToken.token }).from(pushToken).where(eq(pushToken.accountId, accountId)).orderBy(desc(pushToken.lastSeenAt))
    const extra = mine.slice(MAX_PUSH_TOKENS).map((t) => t.token)
    if (extra.length) await tx.delete(pushToken).where(and(eq(pushToken.accountId, accountId), inArray(pushToken.token, extra)))
  })
}

export async function removePushToken(db: Database, accountId: string, token: string) {
  await db.delete(pushToken).where(and(eq(pushToken.accountId, accountId), eq(pushToken.token, token)))
}

// -------------------------------------------------------------- caixa

const listeners = new Set<() => void>()

/** Chama quando nasce um aviso neste processo. A transação dele ainda pode estar aberta. */
export function onNotify(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/**
 * Grava os avisos de uma vez, respeitando as preferências de cada pessoa.
 * Chamado dentro da transação de quem causou o aviso.
 */
export async function notify(
  tx: Database | Transaction,
  accountIds: string[],
  kind: NotificationKind,
  input: { clubId?: string | null; payload?: Record<string, string | number | boolean> } = {},
): Promise<number> {
  const unique = [...new Set(accountIds)]
  if (unique.length === 0) return 0
  let targets = unique
  const gate = GATE[kind]
  if (gate) {
    const prefs = await tx.select().from(notificationPreference).where(inArray(notificationPreference.accountId, unique))
    const off = new Set(prefs.filter((p) => !p[gate]).map((p) => p.accountId))
    targets = unique.filter((id) => !off.has(id))
  }
  if (targets.length === 0) return 0
  await tx.insert(notification).values(targets.map((accountId) => ({ accountId, kind, clubId: input.clubId ?? null, payload: input.payload ?? {} })))
  for (const wake of listeners) wake()
  return targets.length
}

export async function listNotifications(db: Database, accountId: string, opts: { after?: number; limit?: number } = {}) {
  const rows = await db
    .select({ id: notification.id, kind: notification.kind, clubId: notification.clubId, clubName: club.name, payload: notification.payload, createdAt: notification.createdAt, readAt: notification.readAt })
    .from(notification)
    .leftJoin(club, eq(club.id, notification.clubId))
    .where(and(eq(notification.accountId, accountId), opts.after ? gt(notification.id, opts.after) : undefined))
    .orderBy(desc(notification.id))
    .limit(Math.min(opts.limit ?? 50, 100))
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), readAt: r.readAt?.toISOString() ?? null }))
}

export async function markRead(db: Database, accountId: string, upTo: number) {
  await db
    .update(notification)
    .set({ readAt: new Date() })
    .where(and(eq(notification.accountId, accountId), isNull(notification.readAt), sql`${notification.id} <= ${upTo}`))
}

// --------------------------------------------------------------- push

const TEXT: Record<Locale, Record<NotificationKind, (p: { club: string }) => { title: string; body: string }>> = {
  pt: {
    room_open: ({ club }) => ({ title: 'A sala está aberta', body: `${club}: vamos conversar?` }),
    reply: ({ club }) => ({ title: 'Responderam você', body: `Tem resposta nova no ${club}.` }),
    join_request: ({ club }) => ({ title: 'Pedido para entrar', body: `Alguém quer entrar no ${club}.` }),
    join_approved: ({ club }) => ({ title: 'Você entrou no clube', body: `Boas-vindas ao ${club}.` }),
    report_answered: () => ({ title: 'Sua denúncia foi vista', body: 'Obrigado por cuidar do clube.' }),
    moderation_warning: ({ club }) => ({ title: 'Um recado sobre o clube', body: `Uma mensagem sua no ${club} foi revista.` }),
    removed_from_club: ({ club }) => ({ title: 'Você saiu de um clube', body: `Você não participa mais do ${club}.` }),
    club_read_only: ({ club }) => ({ title: 'O clube está em pausa', body: `${club} ficou só para leitura.` }),
    owner_lapsing: ({ club }) => ({ title: 'Seu clube precisa de você', body: `Renove a Pinha Cloud para manter o ${club} aberto.` }),
    club_listed: ({ club }) => ({ title: 'Seu clube está na busca', body: `${club} já aparece para quem procura um clube.` }),
    club_listing_rejected: ({ club }) => ({ title: 'Seu clube não entrou na busca', body: `Veja os ajustes do ${club} e peça de novo.` }),
  },
  en: {
    room_open: ({ club }) => ({ title: 'The room is open', body: `${club}: shall we talk?` }),
    reply: ({ club }) => ({ title: 'Someone replied', body: `There is a new reply in ${club}.` }),
    join_request: ({ club }) => ({ title: 'Request to join', body: `Someone wants to join ${club}.` }),
    join_approved: ({ club }) => ({ title: 'You joined the club', body: `Welcome to ${club}.` }),
    report_answered: () => ({ title: 'We looked at your report', body: 'Thank you for looking after the club.' }),
    moderation_warning: ({ club }) => ({ title: 'A note about the club', body: `One of your messages in ${club} was reviewed.` }),
    removed_from_club: ({ club }) => ({ title: 'You left a club', body: `You are no longer part of ${club}.` }),
    club_read_only: ({ club }) => ({ title: 'The club is paused', body: `${club} is now read-only.` }),
    owner_lapsing: ({ club }) => ({ title: 'Your club needs you', body: `Renew Pinha Cloud to keep ${club} open.` }),
    club_listed: ({ club }) => ({ title: 'Your club is in search', body: `${club} now shows up for people looking for a club.` }),
    club_listing_rejected: ({ club }) => ({ title: "Your club isn't in search yet", body: `Check the settings of ${club} and ask again.` }),
  },
  es: {
    room_open: ({ club }) => ({ title: 'La sala está abierta', body: `${club}: ¿conversamos?` }),
    reply: ({ club }) => ({ title: 'Te respondieron', body: `Hay una respuesta nueva en ${club}.` }),
    join_request: ({ club }) => ({ title: 'Solicitud para entrar', body: `Alguien quiere entrar en ${club}.` }),
    join_approved: ({ club }) => ({ title: 'Entraste al club', body: `Te damos la bienvenida a ${club}.` }),
    report_answered: () => ({ title: 'Revisamos tu denuncia', body: 'Gracias por cuidar el club.' }),
    moderation_warning: ({ club }) => ({ title: 'Un aviso sobre el club', body: `Uno de tus mensajes en ${club} fue revisado.` }),
    removed_from_club: ({ club }) => ({ title: 'Saliste de un club', body: `Ya no participas en ${club}.` }),
    club_read_only: ({ club }) => ({ title: 'El club está en pausa', body: `${club} quedó solo para lectura.` }),
    owner_lapsing: ({ club }) => ({ title: 'Tu club te necesita', body: `Renueva Pinha Cloud para mantener ${club} abierto.` }),
    club_listed: ({ club }) => ({ title: 'Tu club está en la búsqueda', body: `${club} ya aparece para quien busca un club.` }),
    club_listing_rejected: ({ club }) => ({ title: 'Tu club no entró en la búsqueda', body: `Revisa los ajustes de ${club} y pídelo de nuevo.` }),
  },
}

export function pushText(locale: Locale, kind: NotificationKind, clubName: string | null): { title: string; body: string } {
  const make = TEXT[locale][kind] ?? TEXT.pt[kind]!
  return make({ club: clubName ?? 'Pinha Book' })
}

/** Pendente e já na hora da próxima tentativa. */
function dueNow() {
  const now = Date.now()
  return or(
    ...RETRY_AT_MS.map((wait, attempts) =>
      and(eq(notification.pushAttempts, attempts), wait ? lt(notification.createdAt, new Date(now - wait)) : undefined),
    ),
  )
}

/** Quanto falta para o próximo aviso poder sair; `null` com a fila vazia. */
export async function nextPushDelay(db: Database): Promise<number | null> {
  const rows = await db
    .select({ attempts: notification.pushAttempts, oldest: min(notification.createdAt) })
    .from(notification)
    .where(and(isNull(notification.pushedAt), lt(notification.pushAttempts, MAX_ATTEMPTS)))
    .groupBy(notification.pushAttempts)
  if (rows.length === 0) return null
  return Math.max(0, Math.min(...rows.map((r) => r.oldest!.getTime() + RETRY_AT_MS[r.attempts]!)) - Date.now())
}

/**
 * Manda o push dos avisos pendentes. Repetível: cada linha é travada antes do
 * envio (`skip locked`), e quem chega depois pega as outras.
 */
export async function deliverPushes(db: Database, limit = 200): Promise<number> {
  let delivered = 0
  const pending = await db
    .select({ id: notification.id })
    .from(notification)
    .where(and(isNull(notification.pushedAt), dueNow()))
    .orderBy(asc(notification.id))
    .limit(limit)

  for (const { id } of pending) {
    await db.transaction(async (tx) => {
      const [row] = await tx
        .select({ id: notification.id, accountId: notification.accountId, kind: notification.kind, clubId: notification.clubId, payload: notification.payload, createdAt: notification.createdAt, clubName: club.name })
        .from(notification)
        .leftJoin(club, eq(club.id, notification.clubId))
        .where(and(eq(notification.id, id), isNull(notification.pushedAt)))
        .for('update', { of: notification, skipLocked: true })
      if (!row) return
      const done = () => tx.update(notification).set({ pushedAt: new Date() }).where(eq(notification.id, id))

      const fresh = FRESH_FOR_MS[row.kind]
      if (!pushConfigured() || (fresh && Date.now() - row.createdAt.getTime() > fresh)) return void (await done())
      const tokens = await tx.select().from(pushToken).where(eq(pushToken.accountId, row.accountId))
      if (tokens.length === 0) return void (await done())

      let retry = false
      for (const t of tokens) {
        const text = pushText(t.locale, row.kind, row.clubName)
        const data: PushMessage['data'] = { kind: row.kind, notificationId: String(row.id), ...(row.clubId ? { clubId: row.clubId } : {}) }
        for (const [k, v] of Object.entries((row.payload ?? {}) as Record<string, unknown>)) data[k] = String(v)
        const result = await sendPush(t.token, { ...text, data })
        if (result === 'gone') await tx.delete(pushToken).where(eq(pushToken.id, t.id))
        if (result === 'retry') retry = true
        if (result === 'sent') delivered++
      }
      if (retry) await tx.update(notification).set({ pushAttempts: sql`${notification.pushAttempts} + 1` }).where(eq(notification.id, id))
      else await done()
    })
  }
  return delivered
}

/** Caixa de entrada guarda 90 dias. */
export async function purgeOldNotifications(db: Database): Promise<number> {
  const gone = await db.delete(notification).where(sql`${notification.createdAt} < now() - interval '90 days'`).returning({ id: notification.id })
  return gone.length
}
