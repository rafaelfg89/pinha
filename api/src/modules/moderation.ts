/**
 * Moderação dos clubes, no backoffice: fila de denúncias, decisão e clubes.
 *
 * Regras daqui (ver `docs/CLUBES-DE-LEITURA.md`, seção 10):
 *
 * - **Resposta em até 2 dias úteis.** A fila vem ordenada pelo prazo.
 * - **Ler a mensagem denunciada é acesso a conteúdo de alguém:** deixa rastro,
 *   como abrir o detalhe de uma conta. A lista não mostra texto nenhum.
 * - **Toda decisão deixa rastro, na mesma transação**, e avisa quem denunciou.
 * - O backoffice vê pseudônimos, nunca o nome público escolhido nos clubes.
 */

import { and, asc, count, desc, eq, gt, inArray, lt, sql } from 'drizzle-orm'
import type { Database } from '../db/client.ts'
import { account, club, clubBook, clubBookLink, clubMeeting, clubMember, clubPost, clubStage, contentReport } from '../db/schema.ts'
import { errors } from '../lib/http.ts'
import { recordAdminAudit } from './audit.ts'
import { notify } from './notifications.ts'
import { OWNER_GRACE_DAYS } from './clubs.ts'

type Admin = { id: string; ip?: string }
export type ReportAction = 'hide_post' | 'warn' | 'remove_member' | 'suspend_club' | 'dismiss' | 'remove_link'

const pseudonyms = async (db: Database, ids: Array<string | null>) => {
  const list = ids.filter((x): x is string => Boolean(x))
  if (list.length === 0) return new Map<string, string>()
  const rows = await db.select({ id: account.id, p: account.pseudonym }).from(account).where(inArray(account.id, list))
  return new Map(rows.map((r) => [r.id, r.p]))
}

export async function listReports(db: Database, filter: { status: 'open' | 'closed' }) {
  const rows = await db
    .select({ report: contentReport, clubName: club.name })
    .from(contentReport)
    .leftJoin(club, eq(club.id, contentReport.clubId))
    .where(filter.status === 'open' ? eq(contentReport.status, 'open') : inArray(contentReport.status, ['resolved', 'dismissed']))
    .orderBy(filter.status === 'open' ? asc(contentReport.dueAt) : desc(contentReport.resolvedAt))
    .limit(200)
  const names = await pseudonyms(db, rows.map((r) => r.report.reportedId))
  // Quantas denúncias abertas a mesma pessoa tem: ajuda a separar o deslize do padrão.
  const reported = [...new Set(rows.map((r) => r.report.reportedId).filter(Boolean))] as string[]
  const counts = reported.length
    ? await db.select({ id: contentReport.reportedId, n: count() }).from(contentReport).where(inArray(contentReport.reportedId, reported)).groupBy(contentReport.reportedId)
    : []
  const total = new Map(counts.map((c) => [c.id, c.n]))
  return rows.map(({ report: r, clubName }) => ({
    id: r.id,
    club: clubName,
    target: r.linkUrl ? ('link' as const) : ('post' as const),
    reason: r.reason,
    reported: r.reportedId ? names.get(r.reportedId) ?? null : null,
    reportsAgainst: r.reportedId ? total.get(r.reportedId) ?? 1 : 0,
    status: r.status,
    action: r.action,
    dueAt: r.dueAt.toISOString(),
    overdue: r.status === 'open' && r.dueAt.getTime() < Date.now(),
    createdAt: r.createdAt.toISOString(),
  }))
}

/** O detalhe, com a mensagem e as anteriores da mesma etapa. Abrir deixa rastro. */
export async function reportDetail(db: Database, admin: Admin, reportId: string) {
  const [row] = await db.select({ report: contentReport, clubName: club.name, clubStatus: club.status }).from(contentReport).leftJoin(club, eq(club.id, contentReport.clubId)).where(eq(contentReport.id, reportId)).limit(1)
  if (!row) throw errors.notFound('Denúncia', 'REPORT_NOT_FOUND')
  const r = row.report
  const [post] = r.postId ? await db.select().from(clubPost).where(eq(clubPost.id, r.postId)).limit(1) : []
  const context = post
    ? await db
        .select({ authorId: clubPost.authorId, body: clubPost.body, createdAt: clubPost.createdAt })
        .from(clubPost)
        .where(and(eq(clubPost.stageId, post.stageId), lt(clubPost.createdAt, post.createdAt)))
        .orderBy(desc(clubPost.createdAt))
        .limit(3)
    : []
  // O link pode ter sido salvo de novo (outro id) ou já ter saído: vale o endereço.
  const [live] = r.linkUrl && r.clubId
    ? await db
        .select({ label: clubBookLink.label })
        .from(clubBookLink)
        .innerJoin(clubBook, eq(clubBook.id, clubBookLink.bookId))
        .where(and(eq(clubBook.clubId, r.clubId), eq(clubBookLink.url, r.linkUrl)))
        .limit(1)
    : []
  const names = await pseudonyms(db, [r.reportedId, r.reporterId, ...context.map((c) => c.authorId)])
  const [{ previous }] = r.reportedId
    ? ((await db.select({ previous: count() }).from(contentReport).where(and(eq(contentReport.reportedId, r.reportedId), sql`${contentReport.id} <> ${r.id}`))) as [{ previous: number }])
    : [{ previous: 0 }]
  await recordAdminAudit(db, admin, { action: 'report.view', targetType: 'content_report', target: r.id })
  return {
    id: r.id,
    club: row.clubName,
    clubId: r.clubId,
    clubStatus: row.clubStatus,
    reason: r.reason,
    note: r.note,
    status: r.status,
    action: r.action,
    dueAt: r.dueAt.toISOString(),
    reported: r.reportedId ? names.get(r.reportedId) ?? null : null,
    reporter: r.reporterId ? names.get(r.reporterId) ?? null : null,
    previousReports: previous,
    // A autora pode ter excluído a conta: a mensagem foi junto.
    post: post ? { body: post.body, createdAt: post.createdAt.toISOString(), hidden: Boolean(post.hiddenAt) } : null,
    link: r.linkUrl ? { url: r.linkUrl, label: live?.label ?? null, online: Boolean(live) } : null,
    context: context.reverse().map((c) => ({ author: names.get(c.authorId) ?? null, body: c.body, createdAt: c.createdAt.toISOString() })),
  }
}

/**
 * A decisão. Vale para todas as denúncias abertas da mesma mensagem (ou do
 * mesmo link), deixa rastro na mesma transação e avisa quem denunciou (sem
 * dizer o que foi feito).
 */
export async function resolveReport(db: Database, admin: Admin, reportId: string, input: { action: ReportAction; note?: string | null }) {
  await db.transaction(async (tx) => {
    const [r] = await tx.select().from(contentReport).where(eq(contentReport.id, reportId)).limit(1).for('update')
    if (!r) throw errors.notFound('Denúncia', 'REPORT_NOT_FOUND')
    if (r.status !== 'open') throw errors.conflict('REPORT_CLOSED', 'Denúncia já respondida')

    const now = new Date()
    // Denúncia de link: quem responde é o dono do clube, e o que sai do ar é o link.
    const isLink = Boolean(r.linkUrl)
    if (isLink && (input.action === 'hide_post' || input.action === 'remove_member')) {
      throw errors.invalid('REPORT_ACTION_INVALID', 'Ação não vale para link', { userMessage: 'Para um link, tire o link do ar, avise o dono ou suspenda o clube.' })
    }
    if (!isLink && input.action === 'remove_link') throw errors.invalid('REPORT_ACTION_INVALID', 'Ação só vale para link')
    if (isLink && r.clubId && (input.action === 'remove_link' || input.action === 'warn')) {
      const books = tx.select({ id: clubBook.id }).from(clubBook).where(eq(clubBook.clubId, r.clubId))
      await tx.delete(clubBookLink).where(and(inArray(clubBookLink.bookId, books), eq(clubBookLink.url, r.linkUrl!)))
    }
    if (input.action === 'hide_post' && r.postId) {
      await tx.update(clubPost).set({ hiddenAt: now }).where(eq(clubPost.id, r.postId))
    }
    if (input.action === 'warn' && r.reportedId) {
      if (r.postId) await tx.update(clubPost).set({ hiddenAt: now }).where(eq(clubPost.id, r.postId))
      await notify(tx, [r.reportedId], 'moderation_warning', { clubId: r.clubId })
    }
    if (input.action === 'remove_member' && r.reportedId && r.clubId) {
      const [target] = await tx.select().from(clubMember).where(and(eq(clubMember.clubId, r.clubId), eq(clubMember.accountId, r.reportedId))).limit(1)
      if (target?.role === 'owner') {
        throw errors.conflict('REPORT_OWNER', 'O dono não sai do próprio clube', { userMessage: 'Para o dono do clube, suspenda o clube.' })
      }
      if (r.postId) await tx.update(clubPost).set({ hiddenAt: now }).where(eq(clubPost.id, r.postId))
      await tx.update(clubMember).set({ status: 'removed', updatedAt: now }).where(and(eq(clubMember.clubId, r.clubId), eq(clubMember.accountId, r.reportedId)))
      await notify(tx, [r.reportedId], 'removed_from_club', { clubId: r.clubId })
    }
    if (input.action === 'suspend_club' && r.clubId) {
      await tx.update(club).set({ status: 'suspended' }).where(eq(club.id, r.clubId))
    }

    const status = input.action === 'dismiss' ? 'dismissed' : 'resolved'
    const closed = await tx
      .update(contentReport)
      .set({ status, action: input.action, resolvedBy: admin.id, resolvedAt: now })
      .where(
        and(
          eq(contentReport.status, 'open'),
          r.postId
            ? eq(contentReport.postId, r.postId)
            : isLink && r.clubId
              ? and(eq(contentReport.clubId, r.clubId), eq(contentReport.linkUrl, r.linkUrl!))
              : eq(contentReport.id, r.id),
        ),
      )
      .returning({ reporterId: contentReport.reporterId, id: contentReport.id })
    const reporters = closed.map((c) => c.reporterId).filter((x): x is string => Boolean(x))
    await notify(tx, reporters, 'report_answered', { clubId: r.clubId })
    await recordAdminAudit(tx, admin, {
      action: 'report.resolve',
      targetType: 'content_report',
      target: r.id,
      detail: { action: input.action, reports: closed.length, ...(input.note ? { note: input.note.slice(0, 300) } : {}) },
    })
  })
}

/**
 * Os clubes, sem conteúdo: nome, dono por pseudônimo, tamanho e movimento.
 * Com `listing: 'pending'`, a fila da revisão da busca, do pedido mais antigo.
 */
export async function listClubs(db: Database, filter: { listing?: 'pending' | 'listed' | 'rejected' } = {}) {
  const rows = await db
    .select({ club, ownerId: clubMember.accountId })
    .from(club)
    .leftJoin(clubMember, and(eq(clubMember.clubId, club.id), eq(clubMember.role, 'owner')))
    .where(and(sql`${club.status} <> 'closed'`, filter.listing ? eq(club.listing, filter.listing) : undefined))
    .orderBy(filter.listing === 'pending' ? asc(club.listingRequestedAt) : desc(club.createdAt))
    .limit(200)
  const names = await pseudonyms(db, rows.map((r) => r.ownerId))
  const ids = rows.map((r) => r.club.id)
  if (ids.length === 0) return []
  const [members, posts, reports] = await Promise.all([
    db.select({ id: clubMember.clubId, n: count() }).from(clubMember).where(and(inArray(clubMember.clubId, ids), eq(clubMember.status, 'active'))).groupBy(clubMember.clubId),
    db.select({ id: clubPost.clubId, n: count() }).from(clubPost).where(and(inArray(clubPost.clubId, ids), gt(clubPost.createdAt, new Date(Date.now() - 30 * 86_400_000)))).groupBy(clubPost.clubId),
    db.select({ id: contentReport.clubId, n: count() }).from(contentReport).where(and(inArray(contentReport.clubId, ids), eq(contentReport.status, 'open'))).groupBy(contentReport.clubId),
  ])
  const by = (list: Array<{ id: string | null; n: number }>) => new Map(list.map((x) => [x.id, x.n]))
  const [m, p, r] = [by(members), by(posts), by(reports)]
  return rows.map(({ club: c, ownerId }) => ({
    id: c.id,
    name: c.name,
    joinPolicy: c.joinPolicy,
    status: c.status,
    listing: c.listing,
    listingRequestedAt: c.listingRequestedAt?.toISOString() ?? null,
    owner: ownerId ? names.get(ownerId) ?? null : null,
    members: m.get(c.id) ?? 0,
    memberLimit: c.memberLimit,
    posts30d: p.get(c.id) ?? 0,
    openReports: r.get(c.id) ?? 0,
    createdAt: c.createdAt.toISOString(),
  }))
}

/** Suspender pausa a conversa e avisa o dono. Nada é apagado. */
export async function setClubSuspended(db: Database, admin: Admin, clubId: string, suspended: boolean, reason: string) {
  await db.transaction(async (tx) => {
    const [c] = await tx.select().from(club).where(eq(club.id, clubId)).limit(1).for('update')
    if (!c || c.status === 'closed') throw errors.notFound('Clube', 'CLUB_NOT_FOUND')
    // Reativar só desfaz a suspensão: um clube só de leitura (dono sem assinatura) volta a só leitura.
    if (!suspended && c.status !== 'suspended') throw errors.conflict('CLUB_NOT_SUSPENDED', 'O clube não está suspenso')
    const lapsed = c.ownerLapsedAt && Date.now() - c.ownerLapsedAt.getTime() > OWNER_GRACE_DAYS * 86_400_000
    await tx.update(club).set({ status: suspended ? 'suspended' : lapsed ? 'read_only' : 'active' }).where(eq(club.id, clubId))
    await recordAdminAudit(tx, admin, { action: suspended ? 'club.suspend' : 'club.unsuspend', targetType: 'club', target: clubId, detail: { reason: reason.slice(0, 300) } })
  })
}

export type ClubActivity =
  | { kind: 'meeting_scheduled' | 'meeting_held'; at: string; startsAt: string; stage: { first: number; last: number } | null; going?: number }
  | { kind: 'report_received'; at: string; reason: string; status: string }
  | { kind: 'member_joined'; at: string; who: string | null; status: string }

/**
 * O clube para o backoffice (Figma › BK2): o que é, o livro e a etapa, e a
 * atividade recente — encontros, denúncias e entradas, por pseudônimo. Nenhuma
 * mensagem: o conteúdo só abre pela denúncia, que deixa rastro. Abrir deixa
 * rastro também, porque mostra quem entrou no clube.
 */
export async function clubForAdmin(db: Database, admin: Admin, clubId: string) {
  const [c] = await db.select().from(club).where(eq(club.id, clubId)).limit(1)
  if (!c) throw errors.notFound('Clube', 'CLUB_NOT_FOUND')
  const [book] = await db.select().from(clubBook).where(and(eq(clubBook.clubId, clubId), eq(clubBook.current, true))).limit(1)
  // A fila dos próximos aparece na busca, então a revisão precisa ver.
  const upcoming = await db
    .select({ title: clubBook.title, author: clubBook.author })
    .from(clubBook)
    .where(and(eq(clubBook.clubId, clubId), sql`${clubBook.upcomingPosition} is not null`))
    .orderBy(asc(clubBook.upcomingPosition))
  const stages = book ? await db.select().from(clubStage).where(eq(clubStage.bookId, book.id)).orderBy(asc(clubStage.position)) : []
  const today = new Date().toISOString().slice(0, 10)
  const current = stages.find((s) => s.dueOn >= today) ?? stages.at(-1) ?? null
  const [members, meetings, reports] = await Promise.all([
    db.select().from(clubMember).where(eq(clubMember.clubId, clubId)).orderBy(desc(clubMember.joinedAt)).limit(20),
    db.select().from(clubMeeting).where(and(eq(clubMeeting.clubId, clubId), sql`${clubMeeting.cancelledAt} is null`)).orderBy(desc(clubMeeting.createdAt)).limit(10),
    db.select().from(contentReport).where(eq(contentReport.clubId, clubId)).orderBy(desc(contentReport.createdAt)).limit(10),
  ])
  const owner = members.find((m) => m.role === 'owner')
  const names = await pseudonyms(db, [owner?.accountId ?? null, ...members.map((m) => m.accountId)])
  const [{ active }] = (await db.select({ active: count() }).from(clubMember).where(and(eq(clubMember.clubId, clubId), eq(clubMember.status, 'active')))) as [{ active: number }]
  const stageOf = (id: string | null) => {
    const s = id ? stages.find((x) => x.id === id) : undefined
    return s ? { first: s.firstChapter, last: s.lastChapter } : null
  }
  const activity: ClubActivity[] = [
    ...meetings.flatMap((m): ClubActivity[] => [
      { kind: 'meeting_scheduled', at: m.createdAt.toISOString(), startsAt: m.startsAt.toISOString(), stage: stageOf(m.stageId) },
      ...(m.openedAt ? [{ kind: 'meeting_held' as const, at: (m.closedAt ?? m.openedAt).toISOString(), startsAt: m.startsAt.toISOString(), stage: stageOf(m.stageId) }] : []),
    ]),
    ...reports.map((r): ClubActivity => ({ kind: 'report_received', at: r.createdAt.toISOString(), reason: r.reason, status: r.status })),
    ...members.filter((m) => m.role !== 'owner').map((m): ClubActivity => ({ kind: 'member_joined', at: m.joinedAt.toISOString(), who: names.get(m.accountId) ?? null, status: m.status })),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 12)
  await recordAdminAudit(db, admin, { action: 'club.view', targetType: 'club', target: c.id })
  return {
    id: c.id,
    name: c.name,
    /** O sobre é público na busca; a revisão precisa ler. A conversa continua fechada. */
    about: c.about,
    status: c.status,
    joinPolicy: c.joinPolicy,
    listing: c.listing,
    listingRequestedAt: c.listingRequestedAt?.toISOString() ?? null,
    upcoming,
    createdAt: c.createdAt.toISOString(),
    owner: owner ? names.get(owner.accountId) ?? null : null,
    members: active,
    memberLimit: c.memberLimit,
    book: book ? { title: book.title, author: book.author, stage: current ? current.position : null, stages: stages.length } : null,
    openReports: reports.filter((r) => r.status === 'open').length,
    activity,
  }
}

/**
 * A revisão da busca (Figma › BK3): aprovar põe o clube na busca; recusar tira
 * o pedido e avisa o dono, que pode ajustar e pedir de novo. Só vale para quem
 * está esperando, e deixa rastro na mesma transação.
 */
export async function reviewListing(db: Database, admin: Admin, clubId: string, input: { approve: boolean; note?: string | null }) {
  await db.transaction(async (tx) => {
    const [c] = await tx.select().from(club).where(eq(club.id, clubId)).limit(1).for('update')
    if (!c || c.status === 'closed') throw errors.notFound('Clube', 'CLUB_NOT_FOUND')
    if (c.listing !== 'pending') throw errors.conflict('LISTING_NOT_PENDING', 'O clube não está esperando revisão')
    await tx.update(club).set({ listing: input.approve ? 'listed' : 'rejected', listingReviewedAt: new Date() }).where(eq(club.id, clubId))
    const [owner] = await tx.select({ id: clubMember.accountId }).from(clubMember).where(and(eq(clubMember.clubId, clubId), eq(clubMember.role, 'owner'))).limit(1)
    if (owner) await notify(tx, [owner.id], input.approve ? 'club_listed' : 'club_listing_rejected', { clubId })
    await recordAdminAudit(tx, admin, {
      action: input.approve ? 'club.listing.approve' : 'club.listing.reject',
      targetType: 'club',
      target: clubId,
      detail: input.note ? { note: input.note.slice(0, 300) } : undefined,
    })
  })
}
