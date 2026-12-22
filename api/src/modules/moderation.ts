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
import { account, club, clubMember, clubPost, contentReport } from '../db/schema.ts'
import { errors } from '../lib/http.ts'
import { recordAdminAudit } from './audit.ts'
import { notify } from './notifications.ts'

type Admin = { id: string; ip?: string }
export type ReportAction = 'hide_post' | 'warn' | 'remove_member' | 'suspend_club' | 'dismiss'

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
    context: context.reverse().map((c) => ({ author: names.get(c.authorId) ?? null, body: c.body, createdAt: c.createdAt.toISOString() })),
  }
}

/**
 * A decisão. Vale para todas as denúncias abertas da mesma mensagem, deixa
 * rastro na mesma transação e avisa quem denunciou (sem dizer o que foi feito).
 */
export async function resolveReport(db: Database, admin: Admin, reportId: string, input: { action: ReportAction; note?: string | null }) {
  await db.transaction(async (tx) => {
    const [r] = await tx.select().from(contentReport).where(eq(contentReport.id, reportId)).limit(1).for('update')
    if (!r) throw errors.notFound('Denúncia', 'REPORT_NOT_FOUND')
    if (r.status !== 'open') throw errors.conflict('REPORT_CLOSED', 'Denúncia já respondida')

    const now = new Date()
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
      .where(and(eq(contentReport.status, 'open'), r.postId ? eq(contentReport.postId, r.postId) : eq(contentReport.id, r.id)))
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

/** Os clubes, sem conteúdo: nome, dono por pseudônimo, tamanho e movimento. */
export async function listClubs(db: Database) {
  const rows = await db
    .select({ club, ownerId: clubMember.accountId })
    .from(club)
    .leftJoin(clubMember, and(eq(clubMember.clubId, club.id), eq(clubMember.role, 'owner')))
    .where(sql`${club.status} <> 'closed'`)
    .orderBy(desc(club.createdAt))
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
    await tx.update(club).set({ status: suspended ? 'suspended' : 'active' }).where(eq(club.id, clubId))
    await recordAdminAudit(tx, admin, { action: suspended ? 'club.suspend' : 'club.unsuspend', targetType: 'club', target: clubId, detail: { reason: reason.slice(0, 300) } })
  })
}
