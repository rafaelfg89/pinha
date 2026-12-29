/**
 * O que acontece sem ninguém pedir: retenção, limpeza e a fila da Apple.
 *
 * Um laço dentro do processo, como no Bardofolk, e não um cron do sistema: um
 * `setInterval` sobe com a API, não tem como ser esquecido no servidor novo, e
 * some junto quando ela cai.
 *
 * **Todo trabalho daqui é repetível.** Com mais de uma instância, o laço roda
 * em todas: o agregado recalcula o dia inteiro (mesmo resultado), a partição
 * usa `IF NOT EXISTS`, a coleta trava a linha antes de apagar o arquivo.
 */

import type { FastifyBaseLogger } from 'fastify'
import type { Database } from '../db/client.ts'
import { dropExpiredPartitions, ensurePartitions, rollupDay } from '../analytics/retention.ts'
import { purgeOldAccessLog } from '../modules/adminAccess.ts'
import { purgeExpiredFlows } from '../auth/webFlow.ts'
import { processAppleRevocations } from '../modules/account.ts'
import { collectBlobs, purgeStaleUploads } from '../modules/cloudFiles.ts'
import { reconcileBilling, sendRenewalNotices } from '../modules/billing.ts'
import { sendAccountNotices } from '../modules/accountMail.ts'
import { purgeDeadSessions, purgeLapsedClouds } from '../modules/lifecycle.ts'
import { purgeTombstones } from '../modules/sync.ts'
import { checkClubOwners, purgeOldLinkClicks } from '../modules/clubs.ts'
import { closeForgottenRooms } from '../modules/meetings.ts'
import { deliverPushes, purgeOldNotifications } from '../modules/notifications.ts'
import { listUploadKeys, removeUpload } from '../storage/blobStore.ts'
import { startPushLoop } from './pushLoop.ts'
import { sql } from 'drizzle-orm'

const HOURLY_MS = 60 * 60 * 1000

/** Partes de envio que o banco já não conhece (conta excluída, sessão apagada). */
async function purgeOrphanUploads(db: Database): Promise<number> {
  const keys = await listUploadKeys()
  if (keys.length === 0) return 0
  const known = await db.execute<{ temp_key: string }>(sql`select temp_key from upload_session`)
  const live = new Set(known.map((k) => k.temp_key))
  let removed = 0
  for (const key of keys) {
    if (!live.has(key)) {
      await removeUpload(key)
      removed++
    }
  }
  return removed
}

export async function runHourly(db: Database, log: FastifyBaseLogger): Promise<void> {
  const steps: Array<[string, () => Promise<unknown>]> = [
    ['partições', () => ensurePartitions(db)],
    ['agregado diário', async () => {
      // Hoje, ontem e anteontem: evento chega atrasado da fila offline.
      for (let back = 0; back < 3; back++) {
        await rollupDay(db, new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10))
      }
    }],
    ['retenção de eventos', () => dropExpiredPartitions(db)],
    ['revogações da Apple', () => processAppleRevocations(db)],
    ['envios vencidos', () => purgeStaleUploads(db)],
    ['envios órfãos', () => purgeOrphanUploads(db)],
    ['conteúdo sem dono', () => collectBlobs(db)],
    // Antes das nuvens vencidas: um pagamento que o aviso perdeu não pode custar os livros de ninguém.
    ['assinaturas do site', () => reconcileBilling(db)],
    ['avisos de renovação', () => sendRenewalNotices(db)],
    // Antes das nuvens vencidas: o aviso de que os livros vão sair chega antes de eles saírem.
    ['avisos da conta', () => sendAccountNotices(db)],
    ['nuvens vencidas', () => purgeLapsedClouds(db)],
    ['clubes sem assinatura do dono', () => checkClubOwners(db)],
    ['salas esquecidas abertas', () => closeForgottenRooms(db)],
    // Rede de segurança: o normal é sair na hora, pelo pushLoop.
    ['avisos pendentes', () => deliverPushes(db)],
    ['avisos antigos', () => purgeOldNotifications(db)],
    ['cliques de ontem nos links de compra', () => purgeOldLinkClicks(db)],
    ['lápides', () => purgeTombstones(db)],
    ['registro de acesso do backoffice', () => purgeOldAccessLog(db)],
    ['sessões mortas', () => purgeDeadSessions(db)],
    ['fluxos de login', () => purgeExpiredFlows(db)],
  ]

  // Um passo que falha não derruba os outros: cada um é independente.
  for (const [name, step] of steps) {
    try {
      const result = await step()
      if ((typeof result === 'number' && result > 0) || (Array.isArray(result) && result.length > 0)) {
        log.info({ step: name, result }, 'laço de manutenção')
      }
    } catch (e) {
      log.error({ step: name, err: e }, 'passo do laço falhou')
    }
  }
}

export function startJobs(db: Database, log: FastifyBaseLogger): () => void {
  // A primeira volta logo depois de subir garante as partições do mês.
  const first = setTimeout(() => void runHourly(db, log), 5_000)
  const timer = setInterval(() => void runHourly(db, log), HOURLY_MS)
  const stopPushes = startPushLoop(db, log)
  return () => {
    stopPushes()
    clearTimeout(first)
    clearInterval(timer)
  }
}
