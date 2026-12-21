/**
 * O fim da nuvem de quem deixou de assinar.
 *
 * O documento promete: cancelou ou expirou, os dados locais ficam intactos e
 * a nuvem fica **só leitura por 90 dias** ("Baixar todos os meus dados").
 * Depois disso, é apagada. Este é o "depois disso".
 *
 * O que sai são os arquivos dos livros, e a saída fica registrada em
 * `privacy_request` com origem `retention`. Os dados de leitura ficam: eles são
 * da conta gratuita e só saem quando a pessoa apaga ou exclui a conta.
 */

import { eq, sql } from 'drizzle-orm'
import type { Database } from '../db/client.ts'
import { cloudFile, privacyRequest } from '../db/schema.ts'
import { cloudAccess } from './entitlements.ts'

export async function purgeLapsedClouds(db: Database): Promise<number> {
  const candidates = await db.execute<{ id: string; pseudonym: string }>(sql`
    select a.id, a.pseudonym from account a
     where exists (select 1 from cloud_file f where f.account_id = a.id)
       and not exists (
         select 1 from entitlement e
          where e.account_id = a.id and e.status in ('active', 'grace')
            and (e.expires_at is null or e.expires_at > now()))
     limit 200
  `)

  let purged = 0
  for (const candidate of candidates) {
    if ((await cloudAccess(db, candidate.id)).mode !== 'none') continue

    await db.transaction(async (tx) => {
      const files = await tx.delete(cloudFile).where(eq(cloudFile.accountId, candidate.id)).returning({ id: cloudFile.id })
      await tx.insert(privacyRequest).values({
        kind: 'delete',
        origin: 'retention',
        subjectPseudonym: candidate.pseudonym,
        completedAt: new Date(),
        summary: { cloudFiles: files.length },
      })
    })
    purged++
  }
  return purged
}

/** Sessões vencidas ou revogadas há mais de 30 dias: não servem nem para auditoria. */
export async function purgeDeadSessions(db: Database): Promise<number> {
  const rows = await db.execute<{ id: string }>(sql`
    delete from device_session
     where expires_at < now() - interval '30 days'
        or revoked_at < now() - interval '30 days'
    returning id
  `)
  return rows.length
}
