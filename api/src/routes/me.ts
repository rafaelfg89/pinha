/**
 * A própria conta.
 *
 *   GET    /v1/me                      conta, plano e uso da nuvem
 *   GET    /v1/me/export               tudo que o servidor tem sobre a pessoa (JSON)
 *   DELETE /v1/me  { confirm }         exclui a conta (App Store 5.1.1(v), LGPD)
 *   POST   /v1/me/analytics-consent    { granted }
 *   POST   /v1/me/terms                { version }  aceite dos termos (o primeiro manda as boas-vindas)
 *   GET    /v1/me/devices              aparelhos conectados
 *   DELETE /v1/me/devices/:id          tira um aparelho da conta
 */

import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { db } from '../db/client.ts'
import { recordConsent } from '../analytics/ingest.ts'
import { currentAccount, requireAccount } from '../auth/guard.ts'
import { endDevice, listDevices } from '../auth/session.ts'
import { ok } from '../lib/http.ts'
import { acceptTerms, accountSummary, deleteAccount, exportAccount } from '../modules/account.ts'
import { sendAccountWelcome } from '../modules/accountMail.ts'
import { privacyRequest } from '../db/schema.ts'
import { pseudonymFor } from '../lib/crypto.ts'

export async function meRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAccount)

  app.get('/v1/me', async (req) => ok(await accountSummary(db, currentAccount(req).id)))

  app.get('/v1/me/devices', async (req) => {
    const { id, sessionId } = currentAccount(req)
    return ok(await listDevices(db, id, sessionId))
  })

  app.delete('/v1/me/devices/:id', async (req, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params)
    await endDevice(db, currentAccount(req).id, id)
    return reply.status(204).send()
  })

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

  /**
   * O texto vigente mora nos apps (`TERMOS.md`); aqui só a data dele. Data que
   * ainda não chegou é recusada: seria aceitar um texto que não existe. A folga
   * de um dia cobre quem está num fuso à frente do servidor.
   */
  app.post('/v1/me/terms', async (req, reply) => {
    const { version } = z
      .object({
        version: z
          .string()
          .date()
          .refine((v) => Date.parse(v) <= Date.now() + 86_400_000, 'versão no futuro'),
      })
      .parse(req.body)
    const accountId = currentAccount(req).id
    await acceptTerms(db, accountId, version)
    // Sem esperar: a resposta não depende do e-mail, e o laço repete o que falhar. Só a primeira vez envia.
    void sendAccountWelcome(db, accountId).catch((err) => req.log.warn({ err }, 'boas-vindas da conta'))
    return reply.status(204).send()
  })
}
