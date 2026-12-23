/**
 * Encontros por vídeo. O Pinha Book não faz vídeo: o criador usa a sala que já
 * tem (Meet, Zoom, Teams, YouTube), e o app avisa quando ela abre.
 *
 * O link da sala é o que mais precisa de cuidado: só aparece para quem
 * participa do clube, e só enquanto a sala está aberta. Antes, ninguém o vê;
 * depois de fechada, some.
 */

import { and, asc, count, eq, gt, isNotNull, isNull, lt } from 'drizzle-orm'
import type { Database } from '../db/client.ts'
import { clubMeeting, clubMeetingRsvp, clubMember, clubStage, clubBook, publicProfile } from '../db/schema.ts'
import { errors } from '../lib/http.ts'
import { requireManager, requireMember, requireWritable, safeHttpsUrl, textNotAllowed } from './clubs.ts'
import { notify } from './notifications.ts'
import { hasHateTerm, looksLikeLink } from './textRules.ts'

const ROOM_HOSTS = ['meet.google.com', 'zoom.us', 'teams.microsoft.com', 'teams.live.com', 'youtube.com', 'youtu.be']
const MINUTE = 60_000

/**
 * A sala tem de ser a sala, não um desvio: páginas de redirecionamento dos
 * próprios serviços (youtube.com/redirect, o lançador do Teams) e qualquer
 * parâmetro que carregue outro endereço levariam o link de confiança para
 * fora. O app confere de novo antes de abrir.
 */
export function roomUrl(value: string): string | null {
  const href = safeHttpsUrl(value, ROOM_HOSTS)
  if (!href) return null
  const url = new URL(href)
  let path: string
  try {
    path = decodeURIComponent(url.pathname)
  } catch {
    return null
  }
  if (/^\/+(redirect|attribution_link|linkredirect|url|dl\/launcher|signin|login|logout)\b/i.test(path)) return null
  for (const raw of url.searchParams.values()) {
    const v = raw.replace(/[\p{Cf}\s]/gu, '')
    // Endereço inteiro, caminho de outro host ou domínio solto num parâmetro é desvio.
    if (/\/\/|\\|\/\\|^[a-z][\w+.-]*:/i.test(v) || /^[\w-]+(\.[\w-]+)+(\/|$)/.test(v)) return null
  }
  return href
}

/** O recado do encontro aparece para todos: link só do dono, como na conversa, e nada de ofensa. */
function meetingNote(note: string | null | undefined, role: string): string | null {
  const clean = note?.trim().slice(0, 200) || null
  if (!clean) return null
  if (role !== 'owner' && looksLikeLink(clean)) {
    throw errors.invalid('POST_LINKS_NOT_ALLOWED', 'Recado com link', { userMessage: 'Links ficam com quem criou o clube.' })
  }
  if (hasHateTerm(clean)) throw textNotAllowed()
  return clean
}
/** Dá para abrir a sala um pouco antes, para receber quem chega cedo. */
const OPEN_EARLY_MS = 30 * MINUTE

const meetingNotFound = () => errors.notFound('Encontro', 'MEETING_NOT_FOUND', { userMessage: 'Não encontramos este encontro.' })

async function meetingOfClub(db: Database, clubId: string, meetingId: string) {
  const [row] = await db.select().from(clubMeeting).where(and(eq(clubMeeting.id, meetingId), eq(clubMeeting.clubId, clubId))).limit(1)
  if (!row) throw meetingNotFound()
  return row
}

export async function createMeeting(
  db: Database,
  accountId: string,
  clubId: string,
  input: { startsAt: string; durationMinutes?: number; stageId?: string | null; note?: string | null },
) {
  const { club: c, member } = await requireManager(db, accountId, clubId)
  requireWritable(c)
  const note = meetingNote(input.note, member.role)
  const startsAt = new Date(input.startsAt)
  if (Number.isNaN(startsAt.getTime()) || startsAt.getTime() < Date.now() || startsAt.getTime() > Date.now() + 366 * 86_400_000) {
    throw errors.invalid('MEETING_TIME_INVALID', 'Data do encontro', { userMessage: 'Escolha uma data a partir de agora.' })
  }
  const minutes = Math.min(Math.max(input.durationMinutes ?? 90, 15), 240)
  if (input.stageId) {
    const [ok] = await db.select({ id: clubStage.id }).from(clubStage).innerJoin(clubBook, eq(clubBook.id, clubStage.bookId)).where(and(eq(clubStage.id, input.stageId), eq(clubBook.clubId, clubId))).limit(1)
    if (!ok) throw errors.notFound('Etapa', 'STAGE_NOT_FOUND')
  }
  const [m] = await db
    .insert(clubMeeting)
    .values({ clubId, startsAt, endsAt: new Date(startsAt.getTime() + minutes * MINUTE), stageId: input.stageId ?? null, note, createdBy: accountId })
    .returning({ id: clubMeeting.id })
  return { id: m!.id }
}

const isOpen = (m: typeof clubMeeting.$inferSelect) => Boolean(m.openedAt && !m.closedAt && !m.cancelledAt)

export async function meetingDetail(db: Database, accountId: string, clubId: string, meetingId: string) {
  await requireMember(db, accountId, clubId)
  const m = await meetingOfClub(db, clubId, meetingId)
  const going = await db
    .select({ publicId: publicProfile.publicId, displayName: publicProfile.displayName, avatar: publicProfile.avatar })
    .from(clubMeetingRsvp)
    .innerJoin(publicProfile, eq(publicProfile.accountId, clubMeetingRsvp.accountId))
    .where(and(eq(clubMeetingRsvp.meetingId, meetingId), eq(clubMeetingRsvp.going, true)))
  const [mine] = await db.select({ going: clubMeetingRsvp.going }).from(clubMeetingRsvp).where(and(eq(clubMeetingRsvp.meetingId, meetingId), eq(clubMeetingRsvp.accountId, accountId))).limit(1)
  return {
    id: m.id,
    startsAt: m.startsAt.toISOString(),
    endsAt: m.endsAt.toISOString(),
    stageId: m.stageId,
    note: m.note,
    state: m.cancelledAt ? 'cancelled' : m.closedAt ? 'closed' : m.openedAt ? 'open' : 'scheduled',
    // O link só existe para o app com a sala aberta.
    roomUrl: isOpen(m) ? m.roomUrl : null,
    going: going.length,
    people: going.slice(0, 6),
    myRsvp: mine ? mine.going : null,
  }
}

export async function listMeetings(db: Database, accountId: string, clubId: string) {
  await requireMember(db, accountId, clubId)
  const rows = await db
    .select()
    .from(clubMeeting)
    .where(and(eq(clubMeeting.clubId, clubId), isNull(clubMeeting.cancelledAt), gt(clubMeeting.endsAt, new Date(Date.now() - 86_400_000))))
    .orderBy(asc(clubMeeting.startsAt))
    .limit(20)
  const out = []
  for (const m of rows) {
    const [{ n }] = (await db.select({ n: count() }).from(clubMeetingRsvp).where(and(eq(clubMeetingRsvp.meetingId, m.id), eq(clubMeetingRsvp.going, true)))) as [{ n: number }]
    out.push({ id: m.id, startsAt: m.startsAt.toISOString(), endsAt: m.endsAt.toISOString(), stageId: m.stageId, open: isOpen(m), closed: Boolean(m.closedAt), going: n })
  }
  return out
}

/** Vou / não vou. Os lembretes o app agenda no próprio aparelho, com essa resposta. */
export async function rsvp(db: Database, accountId: string, clubId: string, meetingId: string, going: boolean) {
  await requireMember(db, accountId, clubId)
  const m = await meetingOfClub(db, clubId, meetingId)
  if (m.cancelledAt || m.closedAt) throw errors.conflict('MEETING_OVER', 'Encontro encerrado', { userMessage: 'Este encontro já aconteceu.' })
  await db
    .insert(clubMeetingRsvp)
    .values({ meetingId, accountId, going })
    .onConflictDoUpdate({ target: [clubMeetingRsvp.meetingId, clubMeetingRsvp.accountId], set: { going, updatedAt: new Date() } })
}

/**
 * Abre a sala: grava o link e avisa todo mundo do clube (quem ligou o aviso de
 * "sala aberta"). Só com o link de um serviço de vídeo conhecido: o link abre
 * no aparelho de todos.
 */
export async function openRoom(db: Database, accountId: string, clubId: string, meetingId: string, input: { roomUrl: string; note?: string | null }) {
  const { club: c, member } = await requireManager(db, accountId, clubId)
  requireWritable(c)
  const note = meetingNote(input.note, member.role)
  const m = await meetingOfClub(db, clubId, meetingId)
  if (m.cancelledAt || m.closedAt) throw errors.conflict('MEETING_OVER', 'Encontro encerrado', { userMessage: 'Este encontro já aconteceu.' })
  const now = Date.now()
  if (now < m.startsAt.getTime() - OPEN_EARLY_MS || now > m.endsAt.getTime()) {
    throw errors.conflict('MEETING_NOT_NOW', 'Fora do horário do encontro', { userMessage: 'A sala abre perto da hora do encontro.' })
  }
  const room = roomUrl(input.roomUrl)
  if (!room) throw errors.invalid('ROOM_URL_INVALID', 'Link de sala desconhecido', { userMessage: 'Use o link do Meet, Zoom, Teams ou YouTube.' })
  const wasOpen = Boolean(m.openedAt)
  await db.transaction(async (tx) => {
    await tx.update(clubMeeting).set({ roomUrl: room, openedAt: m.openedAt ?? new Date(), note: note ?? m.note }).where(eq(clubMeeting.id, meetingId))
    // Trocar o link com a sala já aberta não avisa todo mundo de novo.
    if (!wasOpen) {
      const members = await tx.select({ id: clubMember.accountId }).from(clubMember).where(and(eq(clubMember.clubId, clubId), eq(clubMember.status, 'active')))
      await notify(tx, members.map((x) => x.id).filter((id) => id !== accountId), 'room_open', { clubId, payload: { meetingId } })
    }
  })
}

export async function closeRoom(db: Database, accountId: string, clubId: string, meetingId: string) {
  await requireManager(db, accountId, clubId)
  const m = await meetingOfClub(db, clubId, meetingId)
  if (m.closedAt) return
  await db.update(clubMeeting).set({ closedAt: new Date() }).where(eq(clubMeeting.id, meetingId))
}

export async function cancelMeeting(db: Database, accountId: string, clubId: string, meetingId: string) {
  await requireManager(db, accountId, clubId)
  await meetingOfClub(db, clubId, meetingId)
  await db.update(clubMeeting).set({ cancelledAt: new Date() }).where(eq(clubMeeting.id, meetingId))
}

/** Sala esquecida aberta fecha sozinha duas horas depois do fim. Repetível. */
export async function closeForgottenRooms(db: Database): Promise<number> {
  const closed = await db
    .update(clubMeeting)
    .set({ closedAt: new Date() })
    .where(and(isNull(clubMeeting.closedAt), isNotNull(clubMeeting.openedAt), lt(clubMeeting.endsAt, new Date(Date.now() - 2 * 3600_000))))
    .returning({ id: clubMeeting.id })
  return closed.length
}
