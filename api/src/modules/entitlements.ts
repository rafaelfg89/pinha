/**
 * O direito à nuvem.
 *
 * Quem decide se uma conta pode enviar e sincronizar é esta tabela, e ela só
 * muda com um recibo **validado no servidor** (ver `src/stores/`). O app nunca
 * diz "sou assinante": ele manda o recibo, e o servidor pergunta à loja.
 *
 * Três estados de acesso, que o app mostra como estão:
 *
 * - `full` — assinatura ativa (ou em grace period da loja): envia, baixa, sincroniza.
 * - `read_only` — acabou há menos de `CLOUD_GRACE_DAYS`: baixa e puxa, não envia.
 *   É a janela de "Baixar todos os meus dados" do documento.
 * - `none` — nunca assinou, ou a janela passou e a nuvem foi apagada.
 */

import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import type { Database, Transaction } from '../db/client.ts'
import { account, entitlement, storeProduct } from '../db/schema.ts'
import { env } from '../env.ts'
import { DomainError, errors } from '../lib/http.ts'

export type Store = 'apple' | 'google' | 'microsoft' | 'web'
export type EntitlementStatus = (typeof entitlement.$inferSelect)['status']

/** O que um verificador de loja devolve, já conferido com a loja. */
export type VerifiedPurchase = {
  store: Store
  storeRef: string
  productId: string
  status: EntitlementStatus
  expiresAt: Date | null
  autoRenew: boolean
  environment: 'production' | 'sandbox'
  cancelReason?: string | null
  /**
   * O identificador de conta que o app gravou na compra (`appAccountToken`,
   * `obfuscatedAccountId`, `publisherUserId`). Quando vem, tem de bater.
   */
  accountToken?: string | null
  /**
   * No Google, trocar de plano gera um `purchaseToken` novo que aponta para o
   * antigo (`linkedPurchaseToken`). A entitlement antiga passa a ser esta, em
   * vez de virar uma segunda assinatura da mesma pessoa.
   */
  previousStoreRef?: string | null
}

export type CloudAccess = {
  mode: 'full' | 'read_only' | 'none'
  store: Store | null
  productId: string | null
  expiresAt: string | null
  autoRenew: boolean
  /** Até quando a nuvem fica disponível para baixar, depois de acabar. */
  readOnlyUntil: string | null
}

const LIVE: EntitlementStatus[] = ['active', 'grace']

/** Segunda barreira do env.ts: no ar, um pagamento do Sandbox do Asaas não libera nada. */
export function entitlementCounts(row: { store: string; environment: string }, nodeEnv: string = env.NODE_ENV): boolean {
  return !(nodeEnv === 'production' && row.store === 'web' && row.environment === 'sandbox')
}

export async function cloudAccess(db: Database | Transaction, accountId: string): Promise<CloudAccess> {
  const rows = (
    await db
      .select()
      .from(entitlement)
      .where(eq(entitlement.accountId, accountId))
      .orderBy(desc(entitlement.expiresAt))
  ).filter((row) => entitlementCounts(row))

  const now = Date.now()
  const live = rows.find((r) => LIVE.includes(r.status) && (!r.expiresAt || r.expiresAt.getTime() > now))
  if (live) {
    return {
      mode: 'full',
      store: live.store,
      productId: live.productId,
      expiresAt: live.expiresAt?.toISOString() ?? null,
      autoRenew: live.autoRenew,
      readOnlyUntil: null,
    }
  }

  if (rows.length === 0) {
    return { mode: 'none', store: null, productId: null, expiresAt: null, autoRenew: false, readOnlyUntil: null }
  }

  /*
    Quando cada uma acabou: o vencimento, ou — em reembolso, revogação e
    suspensão — o momento em que a loja avisou, se veio antes do vencimento.
    Vale a que acabou por último.
  */
  const endedAt = Math.max(
    ...rows.map((r) => {
      const expires = r.expiresAt?.getTime() ?? r.updatedAt.getTime()
      return LIVE.includes(r.status) ? expires : Math.min(expires, r.updatedAt.getTime())
    }),
  )
  const until = endedAt + env.CLOUD_GRACE_DAYS * 86_400_000
  const last = rows[0]!

  return {
    mode: until > now ? 'read_only' : 'none',
    store: last.store,
    productId: last.productId,
    expiresAt: last.expiresAt?.toISOString() ?? null,
    autoRenew: false,
    readOnlyUntil: new Date(until).toISOString(),
  }
}

const cloudRequired = () =>
  new DomainError(402, 'CLOUD_REQUIRED', 'Recurso da Pinha Cloud', {
    userMessage: 'Isso faz parte da Pinha Cloud. Assine para guardar seus livros na nuvem.',
  })

/** Envio e escrita: só com assinatura viva. */
export async function requireCloudWrite(db: Database | Transaction, accountId: string): Promise<CloudAccess> {
  const access = await cloudAccess(db, accountId)
  if (access.mode === 'full') return access
  if (access.mode === 'read_only') {
    throw new DomainError(402, 'CLOUD_READ_ONLY', 'Assinatura encerrada; nuvem só leitura', {
      userMessage: 'Sua assinatura acabou. Seus livros continuam disponíveis para baixar até a data indicada.',
      meta: { readOnlyUntil: access.readOnlyUntil },
    })
  }
  throw cloudRequired()
}

/** Leitura e download: vale também na janela só leitura. */
export async function requireCloudRead(db: Database | Transaction, accountId: string): Promise<CloudAccess> {
  const access = await cloudAccess(db, accountId)
  if (access.mode === 'none') throw cloudRequired()
  return access
}

/**
 * Grava o que a loja confirmou.
 *
 * `accountId` é a conta que mandou o recibo; `null` quando quem chama é a
 * notificação da loja, que não sabe de conta nenhuma — aí só se atualiza o
 * que já existe, ou se liga pelo `accountToken`.
 *
 * **Uma assinatura, uma conta.** O mesmo recibo apresentado por outra conta é
 * recusado: sem isso, uma assinatura viraria nuvem para a família inteira. A
 * exceção é a conta dona ter sido excluída — o registro ficou sem dono, e a
 * pessoa que volta pode reclamá-lo.
 */
export async function applyPurchase(
  db: Database,
  accountId: string | null,
  purchase: VerifiedPurchase,
): Promise<typeof entitlement.$inferSelect> {
  return db.transaction(async (tx) => {
    const [product] = await tx
      .select({ productId: storeProduct.productId })
      .from(storeProduct)
      .where(and(eq(storeProduct.store, purchase.store), eq(storeProduct.productId, purchase.productId)))
      .limit(1)
    if (!product) {
      throw errors.invalid('PRODUCT_UNKNOWN', `Produto desconhecido: ${purchase.store}/${purchase.productId}`, {
        userMessage: 'Este plano não é reconhecido. Atualize o app e tente de novo.',
      })
    }

    let owner = accountId
    if (purchase.accountToken) {
      const [byToken] = await tx
        .select({ id: account.id })
        .from(account)
        .where(eq(account.storeAccountToken, purchase.accountToken))
        .limit(1)

      if (accountId && byToken?.id !== accountId) {
        throw errors.forbidden('PURCHASE_ACCOUNT_MISMATCH', 'O recibo foi feito por outra conta', {
          userMessage: 'Esta assinatura pertence a outra conta do Pinha Book.',
        })
      }
      owner = owner ?? byToken?.id ?? null
    }

    let [existing] = await tx
      .select()
      .from(entitlement)
      .where(and(eq(entitlement.store, purchase.store), eq(entitlement.storeRef, purchase.storeRef)))
      .limit(1)
      .for('update')

    if (!existing && purchase.previousStoreRef) {
      ;[existing] = await tx
        .update(entitlement)
        .set({ storeRef: purchase.storeRef })
        .where(and(eq(entitlement.store, purchase.store), eq(entitlement.storeRef, purchase.previousStoreRef)))
        .returning()
    }

    if (existing?.accountId && accountId && existing.accountId !== accountId) {
      throw errors.conflict('PURCHASE_BELONGS_TO_OTHER_ACCOUNT', 'Assinatura já ligada a outra conta', {
        userMessage: 'Esta assinatura já está ligada a outra conta do Pinha Book. Entre com ela para usar a nuvem.',
      })
    }

    const values = {
      productId: purchase.productId,
      status: purchase.status,
      expiresAt: purchase.expiresAt,
      autoRenew: purchase.autoRenew,
      environment: purchase.environment,
      cancelReason: purchase.cancelReason ?? null,
      lastVerifiedAt: new Date(),
      updatedAt: new Date(),
    }

    if (existing) {
      const [row] = await tx
        .update(entitlement)
        .set({ ...values, accountId: existing.accountId ?? owner })
        .where(eq(entitlement.id, existing.id))
        .returning()
      return row!
    }

    const [row] = await tx
      .insert(entitlement)
      .values({ ...values, store: purchase.store, storeRef: purchase.storeRef, accountId: owner })
      .returning()
    return row!
  })
}

/** As entitlements de uma conta, para "Conta" no app e para a exportação. */
export async function listEntitlements(db: Database, accountId: string) {
  return db
    .select({
      store: entitlement.store,
      productId: entitlement.productId,
      status: entitlement.status,
      expiresAt: entitlement.expiresAt,
      autoRenew: entitlement.autoRenew,
      environment: entitlement.environment,
    })
    .from(entitlement)
    .where(eq(entitlement.accountId, accountId))
}

/** Contas com nuvem viva agora: usado pela retenção para não apagar ninguém ativo. */
export function liveEntitlementCondition() {
  return and(
    inArray(entitlement.status, LIVE),
    sql`(${entitlement.expiresAt} is null or ${entitlement.expiresAt} > now())`,
  )
}
