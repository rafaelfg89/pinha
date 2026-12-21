/**
 * Sincronização.
 *
 *   POST /v1/sync/push   { deviceId, platform, appVersion?, changes: [...] }   ≤ 500 mudanças
 *   GET  /v1/sync/pull   ?since=<rev>&limit=<n>                               ≤ 1000 por página
 *
 * `push` exige assinatura viva; `pull` vale também na janela só leitura.
 */

import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { db } from '../db/client.ts'
import { emitServerEvent } from '../analytics/ingest.ts'
import { currentAccount, requireAccount } from '../auth/guard.ts'
import { deviceShape } from '../auth/routes.ts'
import { ok } from '../lib/http.ts'
import { requireCloudRead, requireCloudWrite } from '../modules/entitlements.ts'
import { changeShape, MAX_PULL, MAX_PUSH, pull, push } from '../modules/sync.ts'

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
    await requireCloudWrite(db, id)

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
    }).catch((e: Error) => req.log.warn({ reason: e.message }, 'sync_completed não gravado'))

    return ok(result)
  })

  app.get('/v1/sync/pull', async (req) => {
    const { id } = currentAccount(req)
    const q = pullQuery.parse(req.query)
    await requireCloudRead(db, id)
    return ok(await pull(db, id, q.since, q.limit))
  })
}
