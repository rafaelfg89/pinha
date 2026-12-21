/**
 * O rastro do backoffice (`admin_audit`).
 *
 * As regras do Bardofolk, mais uma:
 *
 * 1. **Na mesma transação da ação**, quando há transação: rastro que pode
 *    faltar quando a escrita deu certo é rastro em que ninguém confia.
 * 2. **O ator é conta do backoffice**, com `RESTRICT`: quem saiu continua
 *    respondendo pelo que fez.
 * 3. **Ler também deixa rastro.** Abrir a linha do tempo de uma conta,
 *    exportar e excluir são acesso a dado pessoal. A pergunta "quem olhou a
 *    conta L-7F3A9C" tem de ter resposta.
 *
 * `detail` nunca leva dado pessoal: o alvo é o pseudônimo.
 */

import { and, desc, eq } from 'drizzle-orm'
import type { Database, Transaction } from '../db/client.ts'
import { adminAccount, adminAudit } from '../db/schema.ts'

export type AuditEntry = {
  /** `login`, `user.view`, `user.export`, `user.delete`, `admin.invite`… */
  action: string
  targetType?: string
  target?: string
  detail?: Record<string, unknown>
}

export async function recordAdminAudit(
  tx: Transaction | Database,
  actor: { id: string; ip?: string },
  entry: AuditEntry,
): Promise<void> {
  await tx.insert(adminAudit).values({
    adminId: actor.id,
    action: entry.action,
    targetType: entry.targetType ?? null,
    target: entry.target ?? null,
    ip: actor.ip ?? null,
    detail: entry.detail ?? null,
  })
}

export async function readAuditTrail(
  db: Database,
  filter: { action?: string; adminId?: string; limit?: number } = {},
) {
  const conditions = [
    filter.action ? eq(adminAudit.action, filter.action) : undefined,
    filter.adminId ? eq(adminAudit.adminId, filter.adminId) : undefined,
  ].filter(Boolean)

  const query = db
    .select({
      id: adminAudit.id,
      at: adminAudit.at,
      action: adminAudit.action,
      targetType: adminAudit.targetType,
      target: adminAudit.target,
      ip: adminAudit.ip,
      detail: adminAudit.detail,
      adminName: adminAccount.name,
      adminEmail: adminAccount.email,
    })
    .from(adminAudit)
    .innerJoin(adminAccount, eq(adminAccount.id, adminAudit.adminId))

  return (conditions.length ? query.where(and(...conditions)) : query)
    .orderBy(desc(adminAudit.at))
    .limit(Math.min(filter.limit ?? 200, 500))
}
