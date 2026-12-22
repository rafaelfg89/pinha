/**
 * Analytics próprio.
 *
 *   POST /v1/events          lote de até 200 eventos da lista fechada
 *   POST /v1/events/forget   { anonId }  apaga os eventos de uma instalação
 *
 * Aceita sem sessão os eventos de uso. Livros e hábitos (`requiresAccount`) só
 * entram com sessão e consentimento da conta. Com sessão válida, o `user_id` é
 * o da sessão — nunca o do corpo. Sessão válida é a do guarda: conta que
 * existe e token posterior ao "sair de todos".
 */

import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { db } from '../db/client.ts'
import { privacyRequest } from '../db/schema.ts'
import { batchShape, forgetInstallation, ingest } from '../analytics/ingest.ts'
import { optionalAccount } from '../auth/guard.ts'
import { lookupHash } from '../lib/crypto.ts'
import { ok } from '../lib/http.ts'

export async function eventRoutes(app: FastifyInstance) {
  app.post('/v1/events', { bodyLimit: 256 * 1024 }, async (req) => {
    const batch = batchShape.parse(req.body)

    // Sessão é opcional aqui; token inválido não recusa o lote, só não atribui.
    // A conferência é a do guarda: conta excluída ou "sair de todos" deixam o
    // token sem dono na hora, não quando ele expira.
    const userId = (await optionalAccount(req))?.id ?? null

    return ok(await ingest(db, batch, { userId }))
  })

  app.post('/v1/events/forget', async (req) => {
    const { anonId } = z.object({ anonId: z.string().uuid() }).parse(req.body)
    const removed = await forgetInstallation(db, anonId)
    await db.insert(privacyRequest).values({
      kind: 'delete',
      origin: 'app',
      // Instalação sem conta não tem pseudônimo; um prefixo do HMAC basta
      // para contar o pedido sem guardar o identificador.
      subjectPseudonym: `I-${lookupHash(`install:${anonId}`).slice(0, 6).toUpperCase()}`,
      completedAt: new Date(),
      summary: { events: removed },
    })
    return ok({ removed })
  })
}
