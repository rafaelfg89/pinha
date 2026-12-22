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
 * `detail` nunca leva dado pessoal: o alvo é o pseudônimo. Ainda assim, o
 * motivo de uma exclusão é texto livre, e por isso `detail` só sai para `admin`.
 */

import { and, desc, eq } from 'drizzle-orm'
import type { Database, Transaction } from '../db/client.ts'
import { adminAccount, adminAudit } from '../db/schema.ts'
import type { AdminRole } from '../auth/admin.ts'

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

/**
 * A trilha para o backoffice. O analista vê quando, quem (pelo nome), o quê e
 * em quem (o pseudônimo). IP e e-mail da equipe e o `detail` (que em
 * `user.delete` traz o motivo, texto livre do pedido) são só do papel `admin`:
 * a tela escondia, mas a API entregava, e o DevTools mostra.
 */
export async function readAuditTrail(
  db: Database,
  filter: { action?: string; adminId?: string; limit?: number } = {},
  viewer: { role: AdminRole } = { role: 'analyst' },
) {
  const conditions = [
    filter.action ? eq(adminAudit.action, filter.action) : undefined,
    filter.adminId ? eq(adminAudit.adminId, filter.adminId) : undefined,
  ].filter(Boolean)

  const base = {
    id: adminAudit.id,
    at: adminAudit.at,
    action: adminAudit.action,
    targetType: adminAudit.targetType,
    target: adminAudit.target,
    adminName: adminAccount.name,
  }
  const columns =
    viewer.role === 'admin'
      ? { ...base, ip: adminAudit.ip, detail: adminAudit.detail, adminEmail: adminAccount.email }
      : base

  const query = db.select(columns).from(adminAudit).innerJoin(adminAccount, eq(adminAccount.id, adminAudit.adminId))

  return (conditions.length ? query.where(and(...conditions)) : query)
    .orderBy(desc(adminAudit.at))
    .limit(Math.min(filter.limit ?? 200, 500))
}
