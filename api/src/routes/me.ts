/**
 * A própria conta.
 *
 *   GET    /v1/me                      conta, plano e uso da nuvem
 *   GET    /v1/me/export               tudo que o servidor tem sobre a pessoa (JSON)
 *   DELETE /v1/me  { confirm }         exclui a conta (App Store 5.1.1(v), LGPD)
 *   POST   /v1/me/analytics-consent    { granted }
 */

import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { db } from '../db/client.ts'
import { recordConsent } from '../analytics/ingest.ts'
import { currentAccount, requireAccount } from '../auth/guard.ts'
import { ok } from '../lib/http.ts'
import { accountSummary, deleteAccount, exportAccount } from '../modules/account.ts'
import { privacyRequest } from '../db/schema.ts'
import { pseudonymFor } from '../lib/crypto.ts'

export async function meRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAccount)

  app.get('/v1/me', async (req) => ok(await accountSummary(db, currentAccount(req).id)))

  app.get('/v1/me/export', async (req, reply) => {
    const { id } = currentAccount(req)
    const data = await exportAccount(db, id)
    await db.insert(privacyRequest).values({
      kind: 'export',
      origin: 'app',
      subjectPseudonym: pseudonymFor(id),
      completedAt: new Date(),
      summary: { libraryItems: data.library.length, cloudFiles: data.cloudFiles.length, events: data.usageEvents.length },
    })
    return reply
      .header('content-disposition', 'attachment; filename="pinha-book-meus-dados.json"')
      .header('cache-control', 'no-store')
      .send(ok(data))
  })

  /**
   * A confirmação no corpo não é segurança (quem tem o token poderia mandá-la),
   * é proteção contra o clique errado num cliente com defeito: um `DELETE`
   * sem corpo nunca apaga uma conta.
   */
  app.delete('/v1/me', async (req) => {
    z.object({ confirm: z.literal('DELETE_MY_ACCOUNT') }).parse(req.body ?? {})
    const report = await deleteAccount(db, currentAccount(req).id, 'app')
    return ok({ deleted: true, appleRevoked: report.appleRevoked })
  })

  app.post('/v1/me/analytics-consent', async (req, reply) => {
    const { granted } = z.object({ granted: z.boolean() }).parse(req.body)
    await recordConsent(db, currentAccount(req).id, granted)
    return reply.status(204).send()
  })
}
