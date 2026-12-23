/**
 * O backoffice. Todas as rotas exigem a sessão do backoffice; as que abrem
 * dado de uma conta exigem papel `admin` e **deixam rastro** em `admin_audit`.
 *
 *   GET    /v1/admin/overview?days         B01 · Visão geral
 *   GET    /v1/admin/retention?weeks       B02 · Retenção e funis
 *   GET    /v1/admin/users?search&page     B03 · Usuários (pseudônimos)
 *   GET    /v1/admin/users/:id             B03 · detalhe             (admin, rastro)
 *   GET    /v1/admin/users/:id/export      B03 · exportar            (admin, rastro)
 *   DELETE /v1/admin/users/:id  { reason } B03 · excluir             (admin, rastro)
 *   GET    /v1/admin/health?days           B04 · Saúde do app
 *   GET    /v1/admin/subscriptions         B05 · Assinaturas
 *   GET    /v1/admin/privacy               B06 · Privacidade e dados
 *   GET    /v1/admin/audit                 B06 · registro de auditoria (IP, e-mail e detail só para admin)
 *   GET    /v1/admin/reading?days          B07 · Leitura (só somas, mínimo de 5 contas)
 *   GET    /v1/admin/admins                quem entra no backoffice  (admin)
 *   POST   /v1/admin/admins                convidar                  (admin, rastro)
 *   PATCH  /v1/admin/admins/:id            papel / ativo             (admin, rastro)
 *   GET    /v1/admin/reports?status        denúncias dos clubes      (admin)
 *   GET    /v1/admin/reports/:id           mensagem ou link, e contexto (admin, rastro)
 *   POST   /v1/admin/reports/:id/resolve   { action, note? }         (admin, rastro)
 *   GET    /v1/admin/clubs                 clubes, sem conteúdo      (admin)
 *   GET    /v1/admin/clubs/:id             clube e atividade         (admin, rastro)
 *   GET    /v1/admin/access?outcome        registro de acesso ao backoffice (admin)
 *   POST   /v1/admin/clubs/:id/suspension  { suspended, reason }     (admin, rastro)
 *   POST   /v1/admin/clubs/:id/listing     { approve, note? }        revisão da busca (admin, rastro)
 */

import type { FastifyInstance } from 'fastify'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '../db/client.ts'
import { account, adminAccount } from '../db/schema.ts'
import { currentAdmin, emailAllowed, requireAdmin } from '../auth/admin.ts'
import { errors, ok } from '../lib/http.ts'
import { deleteAccount, exportAccount } from '../modules/account.ts'
import { readAuditTrail, recordAdminAudit } from '../modules/audit.ts'
import { health, listUsers, overview, privacyOverview, reading, retention, subscriptions, userDetail } from '../modules/metrics.ts'
import { privacyRequest } from '../db/schema.ts'
import { clubForAdmin, listClubs, listReports, reportDetail, resolveReport, reviewListing, setClubSuspended } from '../modules/moderation.ts'
import { readAccessLog, recentDenied } from '../modules/adminAccess.ts'

const days = z.object({ days: z.coerce.number().int().refine((d) => [7, 30, 90].includes(d)).default(30) })
const idParam = z.object({ id: z.string().uuid() })

async function pseudonymOf(id: string): Promise<string> {
  const [row] = await db.select({ pseudonym: account.pseudonym }).from(account).where(eq(account.id, id)).limit(1)
  if (!row) throw errors.notFound('Conta', 'ACCOUNT_NOT_FOUND')
  return row.pseudonym
}

export async function adminRoutes(app: FastifyInstance) {
  const analyst = { preHandler: requireAdmin('analyst') }
  const admin = { preHandler: requireAdmin('admin') }

  app.get('/v1/admin/overview', analyst, async (req) => ok(await overview(db, days.parse(req.query).days)))

  app.get('/v1/admin/retention', analyst, async (req) => {
    const { weeks } = z.object({ weeks: z.coerce.number().int().min(4).max(26).default(8) }).parse(req.query)
    return ok(await retention(db, weeks))
  })

  app.get('/v1/admin/users', analyst, async (req) => {
    const q = z
      .object({
        search: z.string().max(20).regex(/^[A-Za-z0-9-]*$/).optional(),
        page: z.coerce.number().int().min(1).default(1),
      })
      .parse(req.query)
    return ok(await listUsers(db, q))
  })

  app.get('/v1/admin/users/:id', admin, async (req) => {
    const { id } = idParam.parse(req.params)
    const detail = await userDetail(db, id)
    if (!detail) throw errors.notFound('Conta', 'ACCOUNT_NOT_FOUND')
    const actor = currentAdmin(req)
    await recordAdminAudit(db, { id: actor.id, ip: actor.ip }, {
      action: 'user.view',
      targetType: 'account',
      target: detail.pseudonym as string,
    })
    return ok(detail)
  })

  app.get('/v1/admin/users/:id/export', admin, async (req, reply) => {
    const { id } = idParam.parse(req.params)
    const pseudonym = await pseudonymOf(id)
    const actor = currentAdmin(req)
    const data = await exportAccount(db, id)
    await db.transaction(async (tx) => {
      await recordAdminAudit(tx, { id: actor.id, ip: actor.ip }, {
        action: 'user.export',
        targetType: 'account',
        target: pseudonym,
      })
      await tx.insert(privacyRequest).values({
        kind: 'export',
        origin: 'backoffice',
        subjectPseudonym: pseudonym,
        adminId: actor.id,
        completedAt: new Date(),
        summary: { libraryItems: data.library.length, cloudFiles: data.cloudFiles.length },
      })
    })
    return reply
      .header('content-disposition', `attachment; filename="${pseudonym}.json"`)
      .header('cache-control', 'no-store')
      .send(ok(data))
  })

  app.delete('/v1/admin/users/:id', admin, async (req) => {
    const { id } = idParam.parse(req.params)
    // O motivo é obrigatório: a exclusão pelo backoffice responde a um pedido
    // (LGPD, por e-mail), e o rastro precisa dizer qual.
    const { reason } = z.object({ reason: z.string().trim().min(5).max(300) }).parse(req.body)
    const pseudonym = await pseudonymOf(id)
    const actor = currentAdmin(req)
    // O rastro vai antes: se a exclusão cair no meio, a tentativa fica registrada.
    await recordAdminAudit(db, { id: actor.id, ip: actor.ip }, {
      action: 'user.delete',
      targetType: 'account',
      target: pseudonym,
      detail: { reason },
    })
    return ok(await deleteAccount(db, id, 'backoffice', actor.id))
  })

  app.get('/v1/admin/health', analyst, async (req) => ok(await health(db, days.parse(req.query).days)))
  app.get('/v1/admin/subscriptions', analyst, async () => ok(await subscriptions(db)))
  app.get('/v1/admin/reading', analyst, async (req) => ok(await reading(db, days.parse(req.query).days)))
  app.get('/v1/admin/privacy', analyst, async () => ok(await privacyOverview(db)))

  app.get('/v1/admin/audit', analyst, async (req) => {
    const q = z.object({ action: z.string().max(40).optional() }).parse(req.query)
    return ok(await readAuditTrail(db, q, currentAdmin(req)))
  })

  // --------------------------------------------------------------- equipe

  app.get('/v1/admin/admins', admin, async () => {
    const rows = await db
      .select({
        id: adminAccount.id,
        name: adminAccount.name,
        email: adminAccount.email,
        role: adminAccount.role,
        active: adminAccount.active,
        lastLoginAt: adminAccount.lastLoginAt,
      })
      .from(adminAccount)
    return ok(rows)
  })

  app.post('/v1/admin/admins', admin, async (req) => {
    const body = z
      .object({
        name: z.string().trim().min(2).max(80),
        email: z.string().email().max(200),
        role: z.enum(['admin', 'analyst']),
      })
      .parse(req.body)
    // Convite fora da lista do servidor não entraria: melhor dizer agora.
    if (!emailAllowed(body.email)) {
      throw errors.forbidden('ADMIN_EMAIL_NOT_ALLOWED', 'E-mail fora de ADMIN_EMAILS', { userMessage: 'Este e-mail ainda não pode entrar no backoffice.' })
    }
    const actor = currentAdmin(req)
    const created = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(adminAccount)
        .values(body)
        .onConflictDoNothing()
        .returning({ id: adminAccount.id })
      if (!row) throw errors.conflict('ADMIN_EXISTS', 'E-mail já está na lista', { userMessage: 'Essa pessoa já tem acesso.' })
      await recordAdminAudit(tx, { id: actor.id, ip: actor.ip }, {
        action: 'admin.invite',
        targetType: 'admin_account',
        target: row.id,
        detail: { role: body.role },
      })
      return row
    })
    return ok(created)
  })

  app.patch('/v1/admin/admins/:id', admin, async (req) => {
    const { id } = idParam.parse(req.params)
    const body = z
      .object({ role: z.enum(['admin', 'analyst']).optional(), active: z.boolean().optional() })
      .refine((b) => b.role !== undefined || b.active !== undefined)
      .parse(req.body)
    const actor = currentAdmin(req)
    // Ninguém tira o próprio acesso: o último administrador trancaria a casa.
    if (id === actor.id) throw errors.conflict('ADMIN_SELF_CHANGE', 'Não altere o próprio acesso')

    return ok(
      await db.transaction(async (tx) => {
        const [before] = await tx.select().from(adminAccount).where(eq(adminAccount.id, id)).limit(1)
        if (!before) throw errors.notFound('Administrador', 'ADMIN_NOT_FOUND')
        const [after] = await tx.update(adminAccount).set(body).where(eq(adminAccount.id, id)).returning()
        await recordAdminAudit(tx, { id: actor.id, ip: actor.ip }, {
          action: body.active === false ? 'admin.revoke' : 'admin.update',
          targetType: 'admin_account',
          target: id,
          detail: { before: { role: before.role, active: before.active }, after: { role: after!.role, active: after!.active } },
        })
        return { id, role: after!.role, active: after!.active }
      }),
    )
  })

  // ------------------------------------------------------------ clubes

  app.get('/v1/admin/reports', admin, async (req) => {
    const { status } = z.object({ status: z.enum(['open', 'closed']).default('open') }).parse(req.query)
    return ok(await listReports(db, { status }))
  })

  app.get('/v1/admin/reports/:id', admin, async (req) => {
    const actor = currentAdmin(req)
    return ok(await reportDetail(db, { id: actor.id, ip: actor.ip }, idParam.parse(req.params).id))
  })

  app.post('/v1/admin/reports/:id/resolve', admin, async (req, reply) => {
    const actor = currentAdmin(req)
    const body = z.object({ action: z.enum(['hide_post', 'warn', 'remove_member', 'suspend_club', 'dismiss', 'remove_link']), note: z.string().max(500).nullish() }).parse(req.body)
    await resolveReport(db, { id: actor.id, ip: actor.ip }, idParam.parse(req.params).id, body)
    return reply.status(204).send()
  })

  app.get('/v1/admin/clubs', admin, async (req) => {
    const q = z.object({ listing: z.enum(['pending', 'listed', 'rejected']).optional() }).parse(req.query)
    return ok(await listClubs(db, q))
  })
  app.post('/v1/admin/clubs/:id/listing', admin, async (req, reply) => {
    const actor = currentAdmin(req)
    const body = z.object({ approve: z.boolean(), note: z.string().max(500).nullish() }).parse(req.body)
    await reviewListing(db, { id: actor.id, ip: actor.ip }, idParam.parse(req.params).id, body)
    return reply.status(204).send()
  })

  app.get('/v1/admin/clubs/:id', admin, async (req) => {
    const actor = currentAdmin(req)
    return ok(await clubForAdmin(db, { id: actor.id, ip: actor.ip }, idParam.parse(req.params).id))
  })

  // ----------------------------------------------------- quem bateu na porta

  app.get('/v1/admin/access', admin, async (req) => {
    const { outcome } = z
      .object({ outcome: z.enum(['ok', 'login', 'login_denied', 'denied', 'not_found', 'error', 'attempts']).optional() })
      .parse(req.query)
    const [entries, deniedLastDay] = await Promise.all([readAccessLog(db, { outcome }), recentDenied(db)])
    return ok({ entries, deniedLastDay })
  })

  app.post('/v1/admin/clubs/:id/suspension', admin, async (req, reply) => {
    const actor = currentAdmin(req)
    const body = z.object({ suspended: z.boolean(), reason: z.string().min(3).max(300) }).parse(req.body)
    await setClubSuspended(db, { id: actor.id, ip: actor.ip }, idParam.parse(req.params).id, body.suspended, body.reason)
    return reply.status(204).send()
  })
}
