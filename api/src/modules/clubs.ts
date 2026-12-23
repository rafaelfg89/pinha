/**
 * Clubes de leitura: perfil público, criar, convidar, entrar e participar.
 *
 * As regras são de `docs/CLUBES-DE-LEITURA.md`. As que o servidor garante, e
 * que nunca dependem do que o app diz:
 *
 * 1. **Só assinante da Pinha Cloud cria clube.** Participar é grátis.
 * 2. **Clube que não é seu não existe.** Para quem não participa, a resposta é
 *    "não encontrado", igual a um id inventado: nem o nome do clube vaza.
 * 3. **Até 30 pessoas sem custo**, e até 3 clubes por assinante (decisão de
 *    23/12). Quem chega depois entra na lista de espera.
 * 4. **Nenhum participante vê o id da conta de outro**, só o `publicId` do
 *    perfil público.
 * 5. **Dono sem assinatura:** 30 dias de aviso, depois o clube fica só para
 *    leitura. Nada é apagado.
 */

import { createHash, randomBytes } from 'node:crypto'
import { and, asc, count, desc, eq, gt, inArray, isNull, lt, ne, sql } from 'drizzle-orm'
import type { Database, Transaction } from '../db/client.ts'
import { account, club, clubBook, clubBookLink, clubInvite, clubLinkClick, clubMeeting, clubMember, clubStage, contentReport, publicProfile } from '../db/schema.ts'
import { DomainError, errors } from '../lib/http.ts'
import { addBusinessDays } from '../lib/businessDays.ts'
import { localDay } from '../lib/localDay.ts'
import { cloudAccess } from './entitlements.ts'
import { notify } from './notifications.ts'
import { displayHost, storeOf } from './bookStores.ts'
import { hasHateTerm, hasOffensiveTerm, nameProblem } from './textRules.ts'

export type Club = typeof club.$inferSelect
export type Member = typeof clubMember.$inferSelect

const DAY = 86_400_000
/** Aviso ao dono sem assinatura antes de o clube ficar só para leitura. */
export const OWNER_GRACE_DAYS = 30
/** Clubes incluídos na Pinha Cloud por assinante (decisão de 23/12): um com os amigos, um do trabalho, um temático. */
const MAX_OWNED_CLUBS = 3
const INVITE_DAYS = 14

// ------------------------------------------------------------------ apoio

const clubNotFound = () => errors.notFound('Clube', 'CLUB_NOT_FOUND', { userMessage: 'Não encontramos este clube.' })

const hashCode = (code: string) => createHash('sha256').update(code).digest('hex')

/** Hosts aceitos para capa do livro: os mesmos da busca de livros do app. */
const COVER_HOSTS = ['covers.openlibrary.org', 'books.google.com', 'books.googleusercontent.com']

/**
 * Encurtadores e desvios: escondem para onde o link leva, e o botão de compra
 * mostra o endereço justamente para quem clica saber onde vai cair. Inclui os
 * curtos das próprias lojas (amzn.to, hotm.art): a página completa diz o mesmo.
 */
const SHORTENER_HOSTS = [
  'bit.ly', 'bitly.com', 'bit.do', 'tinyurl.com', 't.co', 'goo.gl', 'g.co', 'ow.ly', 'is.gd', 'v.gd', 'buff.ly', 'rebrand.ly', 'cutt.ly',
  'shorturl.at', 'rb.gy', 'tiny.cc', 's.id', 't.ly', 'shorte.st', 'adf.ly', 'bl.ink', 'short.gy', 'tiny.one', 'qrco.de', 'lnkd.in',
  'amzn.to', 'amzn.eu', 'a.co', 'hotm.art', 'mlb.am', 'tidd.ly', 'surl.li', 'urlgeni.us', 'l.facebook.com', 'lm.facebook.com', 'l.instagram.com',
]

const isShortener = (host: string) => SHORTENER_HOSTS.some((h) => host === h || host.endsWith('.' + h))

export function safeHttpsUrl(value: string, hosts?: string[]): string | null {
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password) return null
    const host = url.hostname.toLowerCase()
    // Endereço numérico ou interno nunca: o link abre no aparelho de outra pessoa.
    if (/^[\d.]+$/.test(host) || host.includes(':') || !host.includes('.') || host === 'localhost') return null
    if (hosts && !hosts.some((h) => host === h || host.endsWith('.' + h))) return null
    return url.toString()
  } catch {
    return null
  }
}

/** A participação ativa, com o clube. Sem ela, o clube "não existe" para a pessoa. */
export async function requireMember(db: Database | Transaction, accountId: string, clubId: string): Promise<{ club: Club; member: Member }> {
  const [row] = await db
    .select({ club, member: clubMember })
    .from(clubMember)
    .innerJoin(club, eq(club.id, clubMember.clubId))
    .where(and(eq(clubMember.clubId, clubId), eq(clubMember.accountId, accountId), eq(clubMember.status, 'active'), ne(club.status, 'closed')))
    .limit(1)
  if (!row) throw clubNotFound()
  return row
}

export async function requireManager(db: Database | Transaction, accountId: string, clubId: string) {
  const found = await requireMember(db, accountId, clubId)
  if (found.member.role === 'member') {
    throw errors.forbidden('CLUB_MANAGER_ONLY', 'Só quem cuida do clube', { userMessage: 'Só quem cuida do clube pode fazer isso.' })
  }
  return found
}

/** Conversa, convite e encontro param quando o clube está em pausa. Ler continua. */
export function requireWritable(c: Club) {
  if (c.status === 'active') return
  if (c.status === 'suspended') {
    throw errors.conflict('CLUB_SUSPENDED', 'Clube suspenso pela moderação', { userMessage: 'Este clube está em pausa enquanto a gente conversa com quem cuida dele.' })
  }
  throw errors.conflict('CLUB_READ_ONLY', 'Clube só para leitura', { userMessage: 'Este clube está só para leitura por enquanto.' })
}

async function activeCount(db: Database | Transaction, clubId: string): Promise<number> {
  const [row] = await db.select({ n: count() }).from(clubMember).where(and(eq(clubMember.clubId, clubId), eq(clubMember.status, 'active')))
  return row?.n ?? 0
}

async function managersOf(db: Database | Transaction, clubId: string): Promise<string[]> {
  const rows = await db
    .select({ id: clubMember.accountId })
    .from(clubMember)
    .where(and(eq(clubMember.clubId, clubId), eq(clubMember.status, 'active'), inArray(clubMember.role, ['owner', 'moderator'])))
  return rows.map((r) => r.id)
}

// ---------------------------------------------------------------- perfil

// Sem caractere de controle, de direção (bidi) nem de largura zero: eles escondem ou invertem o nome na tela.
const nameShape = (v: string) => v.replace(/[\p{Cc}\p{Cf}]/gu, '').trim().replace(/\s+/g, ' ')

/**
 * Nome vai para o aviso no celular de todo mundo: não pode levar a lugar
 * nenhum, nem parecer da equipe, nem ofender (modules/textRules.ts).
 * `invalid` é o erro de formato de cada nome, que já cobre o link.
 */
function checkName(name: string, invalid: () => Error) {
  const problem = nameProblem(name)
  if (problem === 'link') throw invalid()
  if (problem === 'reserved') throw errors.invalid('NAME_RESERVED', 'Nome com termo da marca ou da equipe', { userMessage: 'Esse nome lembra a equipe do Pinha Book. Escolha outro.' })
  if (problem === 'offensive') throw textNotAllowed()
}

export const textNotAllowed = () =>
  errors.invalid('TEXT_NOT_ALLOWED', 'Termo ofensivo', { userMessage: 'Essa palavra não cabe no clube. Escreva de outro jeito.' })

export async function getProfile(db: Database | Transaction, accountId: string) {
  const [row] = await db
    .select({ publicId: publicProfile.publicId, displayName: publicProfile.displayName, avatar: publicProfile.avatar })
    .from(publicProfile)
    .where(eq(publicProfile.accountId, accountId))
    .limit(1)
  return row ?? null
}

/**
 * O perfil que os clubes veem. Pede a confirmação de maioridade e o aceite das
 * regras de convivência, que valem para todos os clubes.
 */
export async function saveProfile(
  db: Database,
  accountId: string,
  input: { displayName: string; avatar: number; adultConfirmed: boolean; rulesAccepted: boolean },
) {
  const displayName = nameShape(input.displayName)
  const badName = () => errors.invalid('PROFILE_NAME_INVALID', 'Nome público fora do padrão', { userMessage: 'Escolha um nome de 2 a 30 letras, sem links.' })
  if (displayName.length < 2 || displayName.length > 30) throw badName()
  checkName(displayName, badName)
  if (!Number.isInteger(input.avatar) || input.avatar < 1 || input.avatar > 6) {
    throw errors.invalid('PROFILE_AVATAR_INVALID', 'Avatar inexistente')
  }
  if (!input.adultConfirmed) {
    throw errors.forbidden('CLUBS_ADULTS_ONLY', 'Clubes só para maiores de 18', { userMessage: 'Os clubes são para maiores de 18 anos.' })
  }
  if (!input.rulesAccepted) {
    throw errors.invalid('CLUB_RULES_REQUIRED', 'Regras de convivência não aceitas', { userMessage: 'Para participar, combine as regras de convivência.' })
  }
  const now = new Date()
  await db
    .insert(publicProfile)
    .values({ accountId, displayName, avatar: input.avatar, adultConfirmedAt: now, rulesAcceptedAt: now })
    .onConflictDoUpdate({ target: publicProfile.accountId, set: { displayName, avatar: input.avatar, updatedAt: now } })
  return (await getProfile(db, accountId))!
}

async function requireProfile(db: Database | Transaction, accountId: string) {
  const profile = await getProfile(db, accountId)
  if (!profile) {
    throw errors.conflict('PROFILE_REQUIRED', 'Sem perfil público', { userMessage: 'Antes, escolha como o clube vai ver você.' })
  }
  return profile
}

// ----------------------------------------------------------------- criar

export type StageInput = { firstChapter: number; lastChapter: number; dueOn: string }
export type BookInput = { title: string; author?: string | null; isbn?: string | null; coverUrl?: string | null; chapters: number }
/** Livro da fila: ainda sem capítulos nem cronograma. */
export type UpcomingInput = Omit<BookInput, 'chapters'>
export type JoinPolicy = 'invite' | 'approval' | 'open'
/** Quantos livros cabem na fila dos próximos. */
const MAX_UPCOMING = 10

function checkUpcoming(books: UpcomingInput[]) {
  const bad = (message: string, userMessage: string) => errors.invalid('CLUB_BOOKS_INVALID', message, { userMessage })
  if (books.length > MAX_UPCOMING) throw bad('Fila longa demais', `Coloque até ${MAX_UPCOMING} livros na fila.`)
  for (const b of books) {
    if (!b.title.trim() || b.title.length > 200 || (b.author?.length ?? 0) > 200) throw bad('Livro sem título', 'Escolha os livros pela busca.')
    if (b.isbn && !/^[\dXx-]{10,17}$/.test(b.isbn)) throw bad('ISBN inválido', 'Confira o ISBN.')
    if (b.coverUrl && !safeHttpsUrl(b.coverUrl, COVER_HOSTS)) throw bad('Capa de origem desconhecida', 'Escolha a capa pela busca de livros.')
  }
}

const upcomingRows = (clubId: string, books: UpcomingInput[]) =>
  books.map((b, i) => ({ clubId, title: b.title.trim(), author: b.author?.trim() || null, isbn: b.isbn || null, coverUrl: b.coverUrl || null, chapters: 0, current: false, upcomingPosition: i + 1 }))

/** Nome e sobre do clube: valem ao criar e ao mudar nos ajustes. */
function clubTexts(input: { name: string; about?: string | null }) {
  const name = nameShape(input.name)
  const badName = () => errors.invalid('CLUB_NAME_INVALID', 'Nome do clube', { userMessage: 'Dê ao clube um nome de 3 a 60 letras, sem links.' })
  if (name.length < 3 || name.length > 60) throw badName()
  checkName(name, badName)
  const about = input.about ? input.about.trim().slice(0, 280) || null : null
  if (about && hasHateTerm(about)) throw textNotAllowed()
  return { name, about }
}

function checkBook(book: BookInput, stages: StageInput[]) {
  const bad = (message: string, userMessage: string) => errors.invalid('CLUB_SCHEDULE_INVALID', message, { userMessage })
  if (!book.title.trim() || book.title.length > 200 || (book.author?.length ?? 0) > 200) throw bad('Livro sem título', 'Escolha o livro do clube.')
  if (!Number.isInteger(book.chapters) || book.chapters < 1 || book.chapters > 500) throw bad('Capítulos fora do intervalo', 'Diga quantos capítulos o livro tem.')
  if (book.isbn && !/^[\dXx-]{10,17}$/.test(book.isbn)) throw bad('ISBN inválido', 'Confira o ISBN.')
  if (book.coverUrl && !safeHttpsUrl(book.coverUrl, COVER_HOSTS)) throw bad('Capa de origem desconhecida', 'Escolha a capa pela busca de livros.')
  if (stages.length < 1 || stages.length > 30) throw bad('Etapas: de 1 a 30', 'Divida a leitura em 1 a 30 etapas.')
  let previousLast = 0
  let previousDue = ''
  for (const s of stages) {
    if (s.firstChapter !== previousLast + 1 || s.lastChapter < s.firstChapter || s.lastChapter > book.chapters) {
      throw bad('Etapas fora de ordem', 'Cada etapa começa no capítulo seguinte ao da anterior.')
    }
    // Data que existe de verdade: "2026-02-31" passava pelo formato e derrubava o banco com 500.
    const real = /^\d{4}-\d{2}-\d{2}$/.test(s.dueOn) && new Date(`${s.dueOn}T12:00:00Z`).toISOString().slice(0, 10) === s.dueOn
    if (!real || s.dueOn <= previousDue) throw bad('Datas fora de ordem', 'As datas das etapas precisam seguir em frente.')
    previousLast = s.lastChapter
    previousDue = s.dueOn
  }
}

export async function createClub(
  db: Database,
  accountId: string,
  input: {
    name: string
    about?: string | null
    joinPolicy: JoinPolicy
    /** Quer aparecer na busca: entra na fila da revisão. */
    listed?: boolean
    book: BookInput
    stages: StageInput[]
    upcoming?: UpcomingInput[]
    links?: LinkInput[]
  },
): Promise<{ clubId: string }> {
  const access = await cloudAccess(db, accountId)
  if (access.mode !== 'full') {
    throw new DomainError(402, 'CLUB_CREATE_REQUIRES_CLOUD', 'Criar clube é da Pinha Cloud', { userMessage: 'Criar clube faz parte da Pinha Cloud.' })
  }
  await requireProfile(db, accountId)
  const { name, about } = clubTexts(input)
  checkBook(input.book, input.stages)
  const upcoming = input.upcoming ?? []
  checkUpcoming(upcoming)
  const links = cleanLinks(input.links ?? [])
  const now = new Date()

  return db.transaction(async (tx) => {
    // A trava por conta faz dois pedidos ao mesmo tempo contarem um depois do outro:
    // sem ela, os dois viam o mesmo total e o teto de clubes passava.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'club-owner:' + accountId}))`)
    const [{ owned }] = (await tx
      .select({ owned: count() })
      .from(clubMember)
      .innerJoin(club, eq(club.id, clubMember.clubId))
      .where(and(eq(clubMember.accountId, accountId), eq(clubMember.role, 'owner'), ne(club.status, 'closed')))) as [{ owned: number }]
    if (owned >= MAX_OWNED_CLUBS) throw errors.conflict('CLUB_OWNER_LIMIT', 'Clubes demais', { userMessage: `Você já cuida de ${MAX_OWNED_CLUBS} clubes.` })
    const [c] = await tx
      .insert(club)
      .values({ name, about, joinPolicy: input.joinPolicy, listing: input.listed ? 'pending' : 'hidden', listingRequestedAt: input.listed ? now : null })
      .returning({ id: club.id })
    await tx.insert(clubMember).values({ clubId: c!.id, accountId, role: 'owner' })
    const [b] = await tx
      .insert(clubBook)
      .values({ clubId: c!.id, title: input.book.title.trim(), author: input.book.author?.trim() || null, isbn: input.book.isbn || null, coverUrl: input.book.coverUrl || null, chapters: input.book.chapters })
      .returning({ id: clubBook.id })
    await tx.insert(clubStage).values(input.stages.map((s, i) => ({ bookId: b!.id, position: i + 1, ...s })))
    if (upcoming.length) await tx.insert(clubBook).values(upcomingRows(c!.id, upcoming))
    if (links.length) await tx.insert(clubBookLink).values(links.map((l) => ({ bookId: b!.id, ...l })))
    return { clubId: c!.id }
  })
}

/** Encerrar é do dono. As conversas ficam guardadas, mas o clube some das listas. */
export async function closeClub(db: Database, accountId: string, clubId: string) {
  const { member } = await requireMember(db, accountId, clubId)
  if (member.role !== 'owner') throw errors.forbidden('CLUB_OWNER_ONLY', 'Só o dono encerra', { userMessage: 'Só quem criou o clube pode encerrá-lo.' })
  await db.update(club).set({ status: 'closed', closedAt: new Date() }).where(eq(club.id, clubId))
}

/** Antes de a conta sumir: os clubes dela se encerram, e ninguém fica preso num clube sem dono. */
export async function closeClubsOwnedBy(db: Database | Transaction, accountId: string): Promise<number> {
  const owned = await db
    .select({ id: clubMember.clubId })
    .from(clubMember)
    .where(and(eq(clubMember.accountId, accountId), eq(clubMember.role, 'owner')))
  if (owned.length === 0) return 0
  const closed = await db
    .update(club)
    .set({ status: 'closed', closedAt: new Date() })
    .where(and(inArray(club.id, owned.map((o) => o.id)), ne(club.status, 'closed')))
    .returning({ id: club.id })
  return closed.length
}

// ----------------------------------------------------------------- ler

async function currentBook(db: Database | Transaction, clubId: string) {
  const [book] = await db.select().from(clubBook).where(and(eq(clubBook.clubId, clubId), eq(clubBook.current, true))).limit(1)
  if (!book) return null
  const stages = await db.select().from(clubStage).where(eq(clubStage.bookId, book.id)).orderBy(asc(clubStage.position))
  const rows = await db
    .select({ id: clubBookLink.id, label: clubBookLink.label, url: clubBookLink.url, partnership: clubBookLink.partnership })
    .from(clubBookLink)
    .where(eq(clubBookLink.bookId, book.id))
    .orderBy(asc(clubBookLink.createdAt))
  // O botão mostra a livraria (ou quem criou o clube) e o domínio, nunca o rótulo digitado.
  const links = rows.map((l) => ({ ...l, store: storeOf(l.url), host: displayHost(l.url) }))
  return { book, stages, links }
}

/** A etapa em andamento: a primeira cujo prazo ainda não passou (ou a última). */
function currentStage<T extends { dueOn: string }>(stages: T[], today = localDay(new Date())): T | null {
  return stages.find((s) => s.dueOn >= today) ?? stages.at(-1) ?? null
}

export async function listMyClubs(db: Database, accountId: string) {
  const rows = await db
    .select({ club, member: clubMember })
    .from(clubMember)
    .innerJoin(club, eq(club.id, clubMember.clubId))
    .where(and(eq(clubMember.accountId, accountId), inArray(clubMember.status, ['active', 'pending', 'waitlisted']), ne(club.status, 'closed')))
    .orderBy(desc(clubMember.joinedAt))
  const out = []
  for (const { club: c, member: m } of rows) {
    const reading = m.status === 'active' ? await currentBook(db, c.id) : null
    const stage = reading ? currentStage(reading.stages) : null
    const [next] = m.status === 'active'
      ? await db
          .select({ id: clubMeeting.id, startsAt: clubMeeting.startsAt })
          .from(clubMeeting)
          .where(and(eq(clubMeeting.clubId, c.id), isNull(clubMeeting.cancelledAt), isNull(clubMeeting.closedAt), gt(clubMeeting.endsAt, new Date())))
          .orderBy(asc(clubMeeting.startsAt))
          .limit(1)
      : []
    out.push({
      id: c.id,
      name: c.name,
      status: c.status,
      membership: m.status,
      role: m.role,
      members: await activeCount(db, c.id),
      book: reading ? { title: reading.book.title, author: reading.book.author, coverUrl: reading.book.coverUrl } : null,
      stage: stage ? { firstChapter: stage.firstChapter, lastChapter: stage.lastChapter, dueOn: stage.dueOn } : null,
      nextMeetingAt: next?.startsAt.toISOString() ?? null,
    })
  }
  return out
}

export async function clubDetail(db: Database, accountId: string, clubId: string) {
  const { club: c, member: m } = await requireMember(db, accountId, clubId)
  const reading = await currentBook(db, clubId)
  const people = await db
    .select({ publicId: publicProfile.publicId, displayName: publicProfile.displayName, avatar: publicProfile.avatar, role: clubMember.role })
    .from(clubMember)
    .innerJoin(publicProfile, eq(publicProfile.accountId, clubMember.accountId))
    .where(and(eq(clubMember.clubId, clubId), eq(clubMember.status, 'active')))
    .orderBy(asc(clubMember.joinedAt))
    .limit(6)
  const stage = reading ? currentStage(reading.stages) : null
  const [owner] = await db
    .select({ displayName: publicProfile.displayName })
    .from(clubMember)
    .innerJoin(publicProfile, eq(publicProfile.accountId, clubMember.accountId))
    .where(and(eq(clubMember.clubId, clubId), eq(clubMember.role, 'owner')))
    .limit(1)
  const others = reading
    ? await db
        .select({ id: clubBook.id, title: clubBook.title, author: clubBook.author, coverUrl: clubBook.coverUrl, upcomingPosition: clubBook.upcomingPosition })
        .from(clubBook)
        .where(and(eq(clubBook.clubId, clubId), eq(clubBook.current, false)))
        .orderBy(asc(clubBook.upcomingPosition), desc(clubBook.createdAt))
    : []
  const book = (b: (typeof others)[number]) => ({ id: b.id, title: b.title, author: b.author, coverUrl: b.coverUrl })
  return {
    id: c.id,
    name: c.name,
    owner: owner ?? null,
    listing: c.listing,
    /** Os próximos da fila, em ordem. */
    upcoming: others.filter((b) => b.upcomingPosition !== null).map(book),
    /** Os já lidos, do mais recente ao mais antigo. */
    shelf: others.filter((b) => b.upcomingPosition === null).slice(0, 30).map(book),
    about: c.about,
    status: c.status,
    joinPolicy: c.joinPolicy,
    memberLimit: c.memberLimit,
    members: await activeCount(db, clubId),
    people,
    me: { role: m.role, progressChapter: m.progressChapter, shareProgress: m.shareProgress },
    book: reading
      ? {
          id: reading.book.id,
          title: reading.book.title,
          author: reading.book.author,
          coverUrl: reading.book.coverUrl,
          chapters: reading.book.chapters,
          links: reading.links,
          stages: reading.stages.map((s) => ({ id: s.id, position: s.position, firstChapter: s.firstChapter, lastChapter: s.lastChapter, dueOn: s.dueOn, current: s.id === stage?.id })),
        }
      : null,
  }
}

export async function updateMyMembership(db: Database, accountId: string, clubId: string, input: { progressChapter?: number | null; shareProgress?: boolean }) {
  await requireMember(db, accountId, clubId)
  await db
    .update(clubMember)
    .set({ ...input, updatedAt: new Date() })
    .where(and(eq(clubMember.clubId, clubId), eq(clubMember.accountId, accountId)))
}

/** Os participantes. Progresso só de quem escolheu mostrar. */
export async function listMembers(db: Database, accountId: string, clubId: string) {
  const { member: me } = await requireMember(db, accountId, clubId)
  const rows = await db
    .select({ publicId: publicProfile.publicId, displayName: publicProfile.displayName, avatar: publicProfile.avatar, role: clubMember.role, status: clubMember.status, progressChapter: clubMember.progressChapter, shareProgress: clubMember.shareProgress })
    .from(clubMember)
    .innerJoin(publicProfile, eq(publicProfile.accountId, clubMember.accountId))
    .where(and(eq(clubMember.clubId, clubId), inArray(clubMember.status, me.role === 'member' ? ['active'] : ['active', 'pending', 'waitlisted'])))
    .orderBy(asc(clubMember.joinedAt))
    // Pedidos e lista de espera não têm teto: a lista para a tela tem.
    .limit(500)
  return rows.map(({ shareProgress, progressChapter, ...r }) => ({ ...r, progressChapter: shareProgress ? progressChapter : null }))
}

// ------------------------------------------------------------- convites

export async function createInvite(db: Database, accountId: string, clubId: string, input: { maxUses?: number; days?: number } = {}) {
  const { club: c } = await requireManager(db, accountId, clubId)
  requireWritable(c)
  const code = randomBytes(9).toString('base64url')
  const expiresAt = new Date(Date.now() + Math.min(Math.max(input.days ?? INVITE_DAYS, 1), 30) * DAY)
  await db.insert(clubInvite).values({ clubId, codeHash: hashCode(code), createdBy: accountId, maxUses: Math.min(Math.max(input.maxUses ?? 25, 1), 100), expiresAt })
  return { code, expiresAt: expiresAt.toISOString() }
}

/** Os convites que ainda valem, para quem cuida revogar um que vazou. O código não volta: só o hash fica guardado. */
export async function listInvites(db: Database, accountId: string, clubId: string) {
  await requireManager(db, accountId, clubId)
  const rows = await db
    .select()
    .from(clubInvite)
    .where(and(eq(clubInvite.clubId, clubId), isNull(clubInvite.revokedAt), gt(clubInvite.expiresAt, new Date())))
    .orderBy(desc(clubInvite.createdAt))
    .limit(50)
  return rows
    .filter((r) => r.uses < r.maxUses)
    .map((r) => ({ id: r.id, createdAt: r.createdAt.toISOString(), expiresAt: r.expiresAt.toISOString(), uses: r.uses, maxUses: r.maxUses }))
}

/** Revoga um convite: quem tem o código não entra mais. Quem já entrou continua. */
export async function revokeInvite(db: Database, accountId: string, clubId: string, inviteId: string) {
  await requireManager(db, accountId, clubId)
  const done = await db
    .update(clubInvite)
    .set({ revokedAt: new Date() })
    .where(and(eq(clubInvite.id, inviteId), eq(clubInvite.clubId, clubId), isNull(clubInvite.revokedAt)))
    .returning({ id: clubInvite.id })
  if (done.length === 0) throw inviteInvalid()
}

/** Convite vencido, esgotado ou de clube encerrado: a mesma resposta, sem dizer qual. */
const inviteInvalid = () => errors.notFound('Convite', 'INVITE_INVALID', { userMessage: 'Este convite não vale mais. Peça um novo a quem chamou você.' })

async function validInvite(db: Database | Transaction, code: string) {
  const [row] = await db
    .select({ invite: clubInvite, club })
    .from(clubInvite)
    .innerJoin(club, eq(club.id, clubInvite.clubId))
    .where(and(eq(clubInvite.codeHash, hashCode(code)), isNull(clubInvite.revokedAt), gt(clubInvite.expiresAt, new Date()), eq(club.status, 'active')))
    .limit(1)
  if (!row || row.invite.uses >= row.invite.maxUses) throw inviteInvalid()
  return row
}

/** O que o convite mostra antes de entrar. Não pede perfil: a pessoa pode estar chegando agora. */
export async function previewInvite(db: Database, code: string) {
  const { club: c } = await validInvite(db, code)
  const reading = await currentBook(db, c.id)
  const [owner] = await db
    .select({ displayName: publicProfile.displayName, avatar: publicProfile.avatar })
    .from(clubMember)
    .innerJoin(publicProfile, eq(publicProfile.accountId, clubMember.accountId))
    .where(and(eq(clubMember.clubId, c.id), eq(clubMember.role, 'owner')))
    .limit(1)
  return {
    name: c.name,
    about: c.about,
    joinPolicy: c.joinPolicy,
    members: await activeCount(db, c.id),
    owner: owner ?? null,
    book: reading ? { title: reading.book.title, author: reading.book.author, coverUrl: reading.book.coverUrl } : null,
  }
}

/**
 * Entra pelo convite. Por convite: entra na hora. Com aprovação: fica
 * esperando quem cuida do clube. Clube cheio: lista de espera, sem cobrança
 * nenhuma — a decisão de crescer é do dono.
 */
export async function acceptInvite(db: Database, accountId: string, code: string): Promise<{ clubId: string; membership: Member['status'] }> {
  await requireProfile(db, accountId)
  return db.transaction(async (tx) => {
    const { invite, club: c } = await validInvite(tx, code)
    const [existing] = await tx.select().from(clubMember).where(and(eq(clubMember.clubId, c.id), eq(clubMember.accountId, accountId))).limit(1)
    // Quem foi tirado do clube não volta por convite: a moderação decidiu.
    if (existing?.status === 'removed') throw inviteInvalid()
    if (existing) return { clubId: c.id, membership: existing.status }

    const [used] = await tx
      .update(clubInvite)
      .set({ uses: sql`${clubInvite.uses} + 1` })
      .where(and(eq(clubInvite.id, invite.id), sql`${clubInvite.uses} < ${clubInvite.maxUses}`))
      .returning({ id: clubInvite.id })
    if (!used) throw inviteInvalid()

    // Trava o clube: duas entradas ao mesmo tempo não passam do limite.
    await tx.select({ id: club.id }).from(club).where(eq(club.id, c.id)).for('update')
    const full = (await activeCount(tx, c.id)) >= c.memberLimit
    const status: Member['status'] = c.joinPolicy === 'approval' ? 'pending' : full ? 'waitlisted' : 'active'
    await tx.insert(clubMember).values({ clubId: c.id, accountId, status })
    if (status === 'pending') await notify(tx, await managersOf(tx, c.id), 'join_request', { clubId: c.id })
    return { clubId: c.id, membership: status }
  })
}

async function targetMember(db: Database | Transaction, clubId: string, publicId: string) {
  const [row] = await db
    .select({ member: clubMember })
    .from(clubMember)
    .innerJoin(publicProfile, eq(publicProfile.accountId, clubMember.accountId))
    .where(and(eq(clubMember.clubId, clubId), eq(publicProfile.publicId, publicId)))
    .limit(1)
  if (!row) throw errors.notFound('Participante', 'MEMBER_NOT_FOUND')
  return row.member
}

/** Aprova quem pediu para entrar, ou quem está na lista de espera, se couber. */
export async function approveMember(db: Database, accountId: string, clubId: string, publicId: string) {
  await db.transaction(async (tx) => {
    const { club: c } = await requireManager(tx, accountId, clubId)
    requireWritable(c)
    await tx.select({ id: club.id }).from(club).where(eq(club.id, clubId)).for('update')
    const target = await targetMember(tx, clubId, publicId)
    if (target.status !== 'pending' && target.status !== 'waitlisted') return
    if ((await activeCount(tx, clubId)) >= c.memberLimit) {
      throw errors.conflict('CLUB_FULL', 'Clube cheio', { userMessage: `O clube chegou a ${c.memberLimit} pessoas.` })
    }
    await tx.update(clubMember).set({ status: 'active', updatedAt: new Date() }).where(and(eq(clubMember.clubId, clubId), eq(clubMember.accountId, target.accountId)))
    await notify(tx, [target.accountId], 'join_approved', { clubId })
  })
}

/** Recusa um pedido. Quem estava esperando pode pedir de novo por outro convite. */
export async function declineMember(db: Database, accountId: string, clubId: string, publicId: string) {
  await requireManager(db, accountId, clubId)
  const target = await targetMember(db, clubId, publicId)
  if (target.status !== 'pending' && target.status !== 'waitlisted') return
  await db.delete(clubMember).where(and(eq(clubMember.clubId, clubId), eq(clubMember.accountId, target.accountId)))
}

/** Tira alguém do clube. O dono nunca; moderador só o dono tira. */
export async function removeMember(db: Database | Transaction, accountId: string, clubId: string, publicId: string) {
  const { member: me } = await requireManager(db, accountId, clubId)
  const target = await targetMember(db, clubId, publicId)
  if (target.role === 'owner' || (target.role === 'moderator' && me.role !== 'owner')) {
    throw errors.forbidden('CLUB_MANAGER_ONLY', 'Sem permissão para tirar esta pessoa')
  }
  await db.update(clubMember).set({ status: 'removed', updatedAt: new Date() }).where(and(eq(clubMember.clubId, clubId), eq(clubMember.accountId, target.accountId)))
}

export async function setModerator(db: Database, accountId: string, clubId: string, publicId: string, moderator: boolean) {
  const { member: me } = await requireMember(db, accountId, clubId)
  if (me.role !== 'owner') throw errors.forbidden('CLUB_OWNER_ONLY', 'Só o dono escolhe moderadores')
  const target = await targetMember(db, clubId, publicId)
  if (target.role === 'owner' || target.status !== 'active') return
  if (moderator) {
    const [{ n }] = (await db.select({ n: count() }).from(clubMember).where(and(eq(clubMember.clubId, clubId), eq(clubMember.role, 'moderator')))) as [{ n: number }]
    if (n >= 5 && target.role !== 'moderator') throw errors.conflict('CLUB_MODERATOR_LIMIT', 'Até cinco moderadores', { userMessage: 'O clube pode ter até cinco moderadores.' })
  }
  await db.update(clubMember).set({ role: moderator ? 'moderator' : 'member' }).where(and(eq(clubMember.clubId, clubId), eq(clubMember.accountId, target.accountId)))
}

export async function leaveClub(db: Database, accountId: string, clubId: string) {
  const { member } = await requireMember(db, accountId, clubId)
  if (member.role === 'owner') {
    throw errors.conflict('CLUB_OWNER_CANNOT_LEAVE', 'Dono não sai', { userMessage: 'Quem criou o clube pode encerrá-lo, mas não sair dele.' })
  }
  await db.delete(clubMember).where(and(eq(clubMember.clubId, clubId), eq(clubMember.accountId, accountId)))
}

// --------------------------------------------------------- onde comprar

/**
 * Até três links de livro impresso, só `https`, para qualquer loja ou página
 * do próprio criador: a parceria e o link são responsabilidade dele (termos de
 * uso). A proteção de quem clica é ver o endereço no botão, não ter encurtador
 * e poder denunciar. A comissão é toda do criador.
 * Link da Amazon com etiqueta de afiliado volta com aviso: a regra deles não
 * paga clique vindo de app, e o certo é apontar para a página do criador.
 */
export type LinkInput = { label?: string | null; url: string; partnership: boolean }

/**
 * Confere os links antes de gravar, ao criar o clube ou ao mudar onde comprar.
 * O rótulo é opcional (o botão usa o nome da livraria ou de quem criou); sem
 * ele, fica o nome da livraria ou o domínio, só para o backoffice.
 */
function cleanLinks(links: LinkInput[]) {
  if (links.length > 3) throw errors.invalid('BOOK_LINKS_LIMIT', 'Até três links', { userMessage: 'Coloque até três lugares para comprar.' })
  return links.map((l) => {
    const url = safeHttpsUrl(l.url)
    // Domínio em punycode (xn--) é o disfarce clássico de uma loja falsa com letra parecida.
    if (url && new URL(url).hostname.split('.').some((p) => p.startsWith('xn--'))) throw errors.invalid('BOOK_LINK_INVALID', 'Domínio com caracteres disfarçados', { userMessage: 'Use o endereço normal da loja.' })
    if (url && isShortener(new URL(url).hostname.toLowerCase())) {
      throw errors.invalid('BOOK_LINK_SHORT', 'Link encurtado', { userMessage: 'Cole o endereço completo da página do livro, sem encurtador.' })
    }
    if (!url) throw errors.invalid('BOOK_LINK_INVALID', 'Link inválido', { userMessage: 'Use um endereço que comece com https://.' })
    const label = (nameShape(l.label ?? '') || storeOf(url) || displayHost(url)).slice(0, 40)
    if (hasOffensiveTerm(label)) throw textNotAllowed()
    return { label, url, partnership: l.partnership }
  })
}

export async function setBookLinks(db: Database, accountId: string, clubId: string, links: LinkInput[]) {
  // Só quem criou: os links de parceria são a comissão dele (docs/CLUBES-DE-LEITURA.md).
  const { club: c, member } = await requireManager(db, accountId, clubId)
  if (member.role !== 'owner') throw errors.forbidden('CLUB_OWNER_ONLY', 'Só o dono põe onde comprar', { userMessage: 'Só quem criou o clube pode mudar onde comprar.' })
  requireWritable(c)
  const clean = cleanLinks(links)
  // Link tirado pela moderação não volta ao clube, nem salvo de novo.
  if (clean.length) {
    const removed = await db
      .select({ url: contentReport.linkUrl })
      .from(contentReport)
      .where(and(eq(contentReport.clubId, clubId), inArray(contentReport.action, ['remove_link', 'warn']), inArray(contentReport.linkUrl, clean.map((l) => l.url))))
      .limit(1)
    if (removed.length) throw errors.invalid('BOOK_LINK_REMOVED', 'Link tirado pela moderação', { userMessage: 'Esse link saiu do clube depois de uma denúncia. Escolha outra página.' })
  }
  const reading = await currentBook(db, clubId)
  if (!reading) throw clubNotFound()
  await db.transaction(async (tx) => {
    await tx.delete(clubBookLink).where(eq(clubBookLink.bookId, reading.book.id))
    if (clean.length) await tx.insert(clubBookLink).values(clean.map((l) => ({ bookId: reading.book.id, ...l })))
  })
  const affiliateWarning = clean.some((l) => /(^|\.)amazon\.[a-z.]+$/.test(new URL(l.url).hostname) && /[?&]tag=/.test(l.url))
  return { affiliateWarning }
}

/**
 * Conta o clique, sem link intermediário: o app abre o endereço direto no
 * navegador. Um por conta, link e dia: clicar de novo abre a loja, mas não soma.
 */
export async function countLinkClick(db: Database, accountId: string, clubId: string, linkId: string) {
  await requireMember(db, accountId, clubId)
  await db.transaction(async (tx) => {
    // Trava o link: se quem criou trocar os links agora, o clique espera e não vira erro 500.
    const [link] = await tx
      .select({ id: clubBookLink.id })
      .from(clubBookLink)
      .innerJoin(clubBook, eq(clubBook.id, clubBookLink.bookId))
      .where(and(eq(clubBookLink.id, linkId), eq(clubBook.clubId, clubId)))
      .limit(1)
      .for('update', { of: clubBookLink })
    if (!link) return
    // O dia de quem lê no Brasil, como o resto do app; o do banco vira às 21h.
    const first = await tx
      .insert(clubLinkClick)
      .values({ linkId, accountId, day: localDay(new Date()) })
      .onConflictDoNothing()
      .returning({ linkId: clubLinkClick.linkId })
    if (first.length) await tx.update(clubBookLink).set({ clicks: sql`${clubBookLink.clicks} + 1` }).where(eq(clubBookLink.id, linkId))
  })
}

export type LinkReportReason = 'scam' | 'spam' | 'inappropriate' | 'other'

/**
 * Denúncia de link de compra, com resposta em até 2 dias úteis. Quem responde
 * pelo link é quem criou o clube. Denunciar de novo o mesmo não duplica.
 */
export async function reportLink(db: Database, accountId: string, clubId: string, linkId: string, input: { reason: LinkReportReason; note?: string | null }) {
  await requireMember(db, accountId, clubId)
  const [link] = await db
    .select({ url: clubBookLink.url })
    .from(clubBookLink)
    .innerJoin(clubBook, eq(clubBook.id, clubBookLink.bookId))
    .where(and(eq(clubBookLink.id, linkId), eq(clubBook.clubId, clubId)))
    .limit(1)
  if (!link) throw errors.notFound('Link', 'BOOK_LINK_NOT_FOUND', { userMessage: 'Esse link já saiu do clube.' })
  const [owner] = await db
    .select({ accountId: clubMember.accountId })
    .from(clubMember)
    .where(and(eq(clubMember.clubId, clubId), eq(clubMember.role, 'owner')))
    .limit(1)
  if (owner?.accountId === accountId) throw errors.invalid('REPORT_OWN_LINK', 'Denunciar o próprio link')
  const [row] = await db
    .insert(contentReport)
    .values({
      clubId,
      linkId,
      linkUrl: link.url,
      reporterId: accountId,
      reportedId: owner?.accountId ?? null,
      reason: input.reason,
      note: input.note?.trim().slice(0, 500) || null,
      dueAt: addBusinessDays(new Date(), 2),
    })
    .onConflictDoNothing()
    .returning({ id: contentReport.id, dueAt: contentReport.dueAt })
  if (row) return { id: row.id, dueAt: row.dueAt.toISOString() }
  const [open] = await db
    .select({ id: contentReport.id, dueAt: contentReport.dueAt })
    .from(contentReport)
    .where(and(eq(contentReport.clubId, clubId), eq(contentReport.linkUrl, link.url), eq(contentReport.reporterId, accountId), eq(contentReport.status, 'open')))
    .limit(1)
  return { id: open!.id, dueAt: open!.dueAt.toISOString() }
}

/** O registro de quem clicou só serve para o dia: some depois de dois. */
export async function purgeOldLinkClicks(db: Database): Promise<number> {
  const gone = await db.delete(clubLinkClick).where(lt(clubLinkClick.day, localDay(new Date(Date.now() - 2 * 86_400_000)))).returning({ linkId: clubLinkClick.linkId })
  return gone.length
}

// ------------------------------------------------------- dono sem assinatura

/**
 * O laço de hora em hora. Dono com Pinha Cloud viva: tudo normal (e o clube
 * que estava em pausa por isso volta). Sem ela: 30 dias de aviso, depois só
 * leitura. Nada é apagado. Repetível: cada passo olha o estado antes de mudar.
 */
export async function checkClubOwners(db: Database): Promise<number> {
  const rows = await db
    .select({ club, ownerId: clubMember.accountId })
    .from(club)
    .innerJoin(clubMember, and(eq(clubMember.clubId, club.id), eq(clubMember.role, 'owner')))
    .where(inArray(club.status, ['active', 'read_only']))
  let changed = 0
  for (const { club: c, ownerId } of rows) {
    const paid = (await cloudAccess(db, ownerId)).mode === 'full'
    if (paid) {
      if (c.ownerLapsedAt || c.status === 'read_only') {
        await db.update(club).set({ ownerLapsedAt: null, status: 'active' }).where(eq(club.id, c.id))
        changed++
      }
      continue
    }
    if (!c.ownerLapsedAt) {
      await db.transaction(async (tx) => {
        await tx.update(club).set({ ownerLapsedAt: new Date() }).where(eq(club.id, c.id))
        await notify(tx, [ownerId], 'owner_lapsing', { clubId: c.id, payload: { days: OWNER_GRACE_DAYS } })
      })
      changed++
    } else if (c.status === 'active' && Date.now() - c.ownerLapsedAt.getTime() > OWNER_GRACE_DAYS * DAY) {
      await db.transaction(async (tx) => {
        await tx.update(club).set({ status: 'read_only' }).where(eq(club.id, c.id))
        const members = await tx.select({ id: clubMember.accountId }).from(clubMember).where(and(eq(clubMember.clubId, c.id), eq(clubMember.status, 'active')))
        await notify(tx, members.map((m) => m.id), 'club_read_only', { clubId: c.id })
      })
      changed++
    }
  }
  return changed
}

// ----------------------------------------------------------- exportação

/** O que entra no "baixar meus dados" (LGPD): perfil e participações. As mensagens vêm de `conversation.ts`. */
export async function exportClubMemberships(db: Database, accountId: string) {
  const profile = await getProfile(db, accountId)
  const memberships = await db
    .select({ club: club.name, role: clubMember.role, status: clubMember.status, progressChapter: clubMember.progressChapter, shareProgress: clubMember.shareProgress, joinedAt: clubMember.joinedAt })
    .from(clubMember)
    .innerJoin(club, eq(club.id, clubMember.clubId))
    .where(eq(clubMember.accountId, accountId))
  return { profile, memberships }
}

/** Para os testes e o backoffice: o pseudônimo de uma conta. */
export async function pseudonymOf(db: Database, accountId: string): Promise<string | null> {
  const [row] = await db.select({ p: account.pseudonym }).from(account).where(eq(account.id, accountId)).limit(1)
  return row?.p ?? null
}

// ------------------------------------------------- ajustes, fila e busca

/** Só quem criou o clube muda ajustes, fila de livros e onde comprar. */
async function requireOwner(db: Database | Transaction, accountId: string, clubId: string, message = 'Só quem criou o clube pode mudar isso.') {
  const found = await requireMember(db, accountId, clubId)
  if (found.member.role !== 'owner') throw errors.forbidden('CLUB_OWNER_ONLY', 'Só o dono', { userMessage: message })
  requireWritable(found.club)
  return found
}

/**
 * Ajustes do clube. Pedir para aparecer na busca põe o clube na revisão; mudar
 * nome ou sobre de um clube que está (ou pediu para estar) na busca também volta
 * para a revisão, senão bastava ser aprovado com um nome e trocar depois.
 */
export async function updateClubSettings(
  db: Database,
  accountId: string,
  clubId: string,
  input: { name?: string; about?: string | null; joinPolicy?: JoinPolicy; listed?: boolean },
) {
  const { club: c } = await requireOwner(db, accountId, clubId)
  const texts = clubTexts({ name: input.name ?? c.name, about: input.about === undefined ? c.about : input.about })
  const textChanged = texts.name !== c.name || texts.about !== c.about
  const now = new Date()
  let listing = c.listing
  let requestedAt = c.listingRequestedAt
  if (input.listed === false) listing = 'hidden'
  else if (input.listed === true && (c.listing === 'hidden' || c.listing === 'rejected')) listing = 'pending'
  if (textChanged && (listing === 'listed' || listing === 'pending')) listing = 'pending'
  if (listing === 'pending' && (c.listing !== 'pending' || textChanged)) requestedAt = now
  await db
    .update(club)
    .set({ name: texts.name, about: texts.about, joinPolicy: input.joinPolicy ?? c.joinPolicy, listing, listingRequestedAt: requestedAt })
    .where(eq(club.id, clubId))
  return { name: texts.name, about: texts.about, joinPolicy: input.joinPolicy ?? c.joinPolicy, listing }
}

/** A fila dos próximos livros, na ordem escolhida. Troca a fila inteira. */
export async function setUpcomingBooks(db: Database, accountId: string, clubId: string, books: UpcomingInput[]) {
  await requireOwner(db, accountId, clubId, 'Só quem criou o clube muda os livros.')
  checkUpcoming(books)
  await db.transaction(async (tx) => {
    await tx.delete(clubBook).where(and(eq(clubBook.clubId, clubId), eq(clubBook.current, false), sql`${clubBook.upcomingPosition} is not null`))
    if (books.length) await tx.insert(clubBook).values(upcomingRows(clubId, books))
  })
}

/**
 * Começa o primeiro livro da fila, com o cronograma dele. O atual vai para a
 * estante (as conversas ficam), e o capítulo de cada pessoa recomeça.
 */
export async function startNextBook(db: Database, accountId: string, clubId: string, input: { chapters: number; stages: StageInput[] }) {
  await requireOwner(db, accountId, clubId, 'Só quem criou o clube muda os livros.')
  return db.transaction(async (tx) => {
    await tx.select({ id: club.id }).from(club).where(eq(club.id, clubId)).for('update')
    const [next] = await tx
      .select()
      .from(clubBook)
      .where(and(eq(clubBook.clubId, clubId), eq(clubBook.current, false), sql`${clubBook.upcomingPosition} is not null`))
      .orderBy(asc(clubBook.upcomingPosition))
      .limit(1)
    if (!next) throw errors.conflict('CLUB_NO_NEXT_BOOK', 'Fila vazia', { userMessage: 'Coloque um livro na fila antes.' })
    checkBook({ title: next.title, author: next.author, isbn: next.isbn, coverUrl: next.coverUrl, chapters: input.chapters }, input.stages)
    await tx.update(clubBook).set({ current: false }).where(and(eq(clubBook.clubId, clubId), eq(clubBook.current, true)))
    await tx.update(clubBook).set({ current: true, upcomingPosition: null, chapters: input.chapters }).where(eq(clubBook.id, next.id))
    await tx.insert(clubStage).values(input.stages.map((s, i) => ({ bookId: next.id, position: i + 1, ...s })))
    await tx.update(clubMember).set({ progressChapter: null, updatedAt: new Date() }).where(eq(clubMember.clubId, clubId))
    return { bookId: next.id }
  })
}

/** O que a busca mostra de um clube: nunca a conversa, nem quem participa. */
async function publicCards(db: Database | Transaction, accountId: string, rows: Club[]) {
  if (rows.length === 0) return []
  const ids = rows.map((r) => r.id)
  const [books, owners, counts, mine] = await Promise.all([
    db.select({ clubId: clubBook.clubId, title: clubBook.title, author: clubBook.author, coverUrl: clubBook.coverUrl, current: clubBook.current, upcomingPosition: clubBook.upcomingPosition })
      .from(clubBook)
      .where(and(inArray(clubBook.clubId, ids), sql`(${clubBook.current} or ${clubBook.upcomingPosition} is not null)`))
      .orderBy(asc(clubBook.upcomingPosition)),
    db.select({ clubId: clubMember.clubId, displayName: publicProfile.displayName, avatar: publicProfile.avatar })
      .from(clubMember)
      .innerJoin(publicProfile, eq(publicProfile.accountId, clubMember.accountId))
      .where(and(inArray(clubMember.clubId, ids), eq(clubMember.role, 'owner'))),
    db.select({ clubId: clubMember.clubId, n: count() }).from(clubMember).where(and(inArray(clubMember.clubId, ids), eq(clubMember.status, 'active'))).groupBy(clubMember.clubId),
    db.select({ clubId: clubMember.clubId, status: clubMember.status }).from(clubMember).where(and(inArray(clubMember.clubId, ids), eq(clubMember.accountId, accountId))),
  ])
  const pick = (b: (typeof books)[number]) => ({ title: b.title, author: b.author, coverUrl: b.coverUrl })
  return rows.map((c) => {
    const own = books.filter((b) => b.clubId === c.id)
    const current = own.find((b) => b.current)
    const owner = owners.find((o) => o.clubId === c.id)
    return {
      id: c.id,
      name: c.name,
      about: c.about,
      joinPolicy: c.joinPolicy,
      members: counts.find((x) => x.clubId === c.id)?.n ?? 0,
      memberLimit: c.memberLimit,
      owner: owner ? { displayName: owner.displayName, avatar: owner.avatar } : null,
      book: current ? pick(current) : null,
      upcoming: own.filter((b) => !b.current).map(pick),
      membership: mine.find((m) => m.clubId === c.id)?.status ?? null,
    }
  })
}

const visibleInSearch = and(eq(club.listing, 'listed'), eq(club.status, 'active'))

/**
 * A busca de clubes: só os aprovados na revisão e em dia. Procura pelo nome do
 * clube ou do livro atual. Quem foi tirado de um clube não o vê de novo.
 */
export async function discoverClubs(db: Database, accountId: string, input: { q?: string | null; access?: 'all' | 'open' | 'approval' }) {
  const q = (input.q ?? '').trim().slice(0, 80)
  const like = `%${q.replace(/[\\%_]/g, (ch) => '\\' + ch)}%`
  const access = input.access === 'open' ? eq(club.joinPolicy, 'open') : input.access === 'approval' ? inArray(club.joinPolicy, ['invite', 'approval']) : undefined
  const removed = db.select({ id: clubMember.clubId }).from(clubMember).where(and(eq(clubMember.accountId, accountId), eq(clubMember.status, 'removed')))
  const matching = q
    ? sql`(${club.name} ilike ${like} or exists (select 1 from club_book b where b.club_id = ${club.id} and b.current and b.title ilike ${like}))`
    : undefined
  const rows = await db
    .select()
    .from(club)
    .where(and(visibleInSearch, access, matching, sql`${club.id} not in (${removed})`))
    .orderBy(desc(club.listingReviewedAt))
    .limit(50)
  const cards = await publicCards(db, accountId, rows)
  return cards.sort((a, b) => b.members - a.members)
}

/** Um clube da busca, antes de entrar. Fora da busca, só para quem já participa. */
export async function publicClub(db: Database, accountId: string, clubId: string) {
  const [c] = await db.select().from(club).where(eq(club.id, clubId)).limit(1)
  if (!c) throw clubNotFound()
  const [me] = await db.select({ status: clubMember.status }).from(clubMember).where(and(eq(clubMember.clubId, clubId), eq(clubMember.accountId, accountId))).limit(1)
  const inSearch = c.listing === 'listed' && c.status === 'active'
  if (me?.status === 'removed' || (!inSearch && me?.status !== 'active')) throw clubNotFound()
  const [card] = await publicCards(db, accountId, [c])
  return card!
}

/**
 * Entrar pela busca. Clube aberto: entra na hora (ou na lista de espera, se
 * cheio). Por convite ou com aprovação: vira pedido, e quem cuida aprova.
 */
export async function joinListedClub(db: Database, accountId: string, clubId: string): Promise<{ clubId: string; membership: Member['status'] }> {
  await requireProfile(db, accountId)
  return db.transaction(async (tx) => {
    const [c] = await tx.select().from(club).where(and(eq(club.id, clubId), visibleInSearch)).limit(1).for('update')
    if (!c) throw clubNotFound()
    const [existing] = await tx.select().from(clubMember).where(and(eq(clubMember.clubId, clubId), eq(clubMember.accountId, accountId))).limit(1)
    // Quem foi tirado do clube não volta pela busca: a moderação decidiu.
    if (existing?.status === 'removed') throw clubNotFound()
    if (existing) return { clubId, membership: existing.status }
    const full = (await activeCount(tx, clubId)) >= c.memberLimit
    const status: Member['status'] = c.joinPolicy === 'open' ? (full ? 'waitlisted' : 'active') : 'pending'
    await tx.insert(clubMember).values({ clubId, accountId, status })
    if (status === 'pending') await notify(tx, await managersOf(tx, clubId), 'join_request', { clubId })
    return { clubId, membership: status }
  })
}
