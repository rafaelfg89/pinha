/**
 * Sincronização.
 *
 *   POST /v1/sync/push   { deviceId, platform, appVersion?, changes: [...] }   ≤ 500 mudanças
 *   GET  /v1/sync/pull   ?since=<rev>&limit=<n>                               ≤ 1000 por página
 *
 * Os dados de leitura são da conta gratuita. O que a assinatura libera são os
 * arquivos dos livros (`routes/files.ts`). Aqui basta ter aceitado os termos
 * que falam desta guarda.
 */

import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { db } from '../db/client.ts'
import { emitServerEvent } from '../analytics/ingest.ts'
import { currentAccount, requireAccount } from '../auth/guard.ts'
import { deviceShape } from '../auth/routes.ts'
import { ok } from '../lib/http.ts'
import { unwrapDbError } from '../lib/dbErrors.ts'
import { requireTerms } from '../modules/account.ts'
import { changeShape, MAX_PULL, MAX_PUSH, pull, push } from '../modules/sync.ts'

/** A primeira versão dos termos que explica a guarda dos dados de leitura na conta. */
const SYNC_TERMS_VERSION = '2026-12-22'

const pushBody = deviceShape.extend({ changes: z.array(changeShape).max(MAX_PUSH) })
const pullQuery = z.object({
  since: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(MAX_PULL).default(MAX_PULL),
})

export async function syncRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAccount)

  app.post('/v1/sync/push', { bodyLimit: 10 * 1024 * 1024 }, async (req) => {
    const { id } = currentAccount(req)
    const body = pushBody.parse(req.body)
    await requireTerms(db, id, SYNC_TERMS_VERSION)

    const started = Date.now()
    const result = await push(db, id, body.deviceId, body.changes)

    // Telemetria do servidor, só com consentimento registrado da conta.
    await emitServerEvent(db, {
      accountId: id,
      platform: body.platform,
      appVersion: body.appVersion,
      name: 'sync_completed',
      props: {
        changes: Math.min(result.applied.length, 100_000),
        conflicts: Math.min(result.stale.length + result.remapped.length, 100_000),
        duration_ms: Math.min(Date.now() - started, 600_000),
      },
    }).catch((e: Error) => req.log.warn({ reason: unwrapDbError(e).message }, 'sync_completed não gravado'))

    return ok(result)
  })

  app.get('/v1/sync/pull', async (req) => {
    const { id } = currentAccount(req)
    const q = pullQuery.parse(req.query)
    await requireTerms(db, id, SYNC_TERMS_VERSION)
    return ok(await pull(db, id, q.since, q.limit))
  })
}
