/**
 * O direito à nuvem: o que a loja confirmou, e só isso.
 *
 * Os casos de fraude são os que importam: a mesma assinatura em duas contas,
 * o recibo gravado com o token de outra conta, um produto que não vendemos.
 */

import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, describe, it } from 'node:test'
import { eq } from 'drizzle-orm'
import { closeConnection, db } from '../db/client.ts'
import { account, entitlement } from '../db/schema.ts'
import { DomainError } from '../lib/http.ts'
import { cleanupAccounts, ensureProducts, grantCloud, makeAccount } from '../test/helpers.ts'
import { applyPurchase, cloudAccess, type VerifiedPurchase } from './entitlements.ts'

const purchase = (overrides: Partial<VerifiedPurchase> = {}): VerifiedPurchase => ({
  store: 'apple',
  storeRef: `ent-${randomUUID()}`,
  productId: 'pinha_cloud_monthly',
  status: 'active',
  expiresAt: new Date(Date.now() + 30 * 86_400_000),
  autoRenew: true,
  environment: 'sandbox',
  ...overrides,
})

const code = (c: string) => (e: unknown) => {
  assert.ok(e instanceof DomainError, String(e))
  assert.equal(e.code, c)
  return true
}

async function tokenOf(id: string) {
  const [row] = await db.select({ t: account.storeAccountToken }).from(account).where(eq(account.id, id))
  return row!.t
}

describe('entitlements', () => {
  before(ensureProducts)
  after(cleanupAccounts)

  it('sem assinatura: nenhum acesso', async () => {
    assert.equal((await cloudAccess(db, await makeAccount())).mode, 'none')
  })

  it('assinatura viva: acesso completo; vencida há pouco: só leitura; há muito: nada', async () => {
    const live = await makeAccount()
    await grantCloud(live)
    assert.equal((await cloudAccess(db, live)).mode, 'full')

    const recent = await makeAccount()
    await grantCloud(recent, 10)
    const access = await cloudAccess(db, recent)
    assert.equal(access.mode, 'read_only')
    assert.ok(access.readOnlyUntil)

    const old = await makeAccount()
    await grantCloud(old, 120)
    assert.equal((await cloudAccess(db, old)).mode, 'none')
  })

  it('a mesma assinatura não serve a duas contas', async () => {
    const owner = await makeAccount()
    const other = await makeAccount()
    const p = purchase()
    await applyPurchase(db, owner, p)
    await assert.rejects(applyPurchase(db, other, p), code('PURCHASE_BELONGS_TO_OTHER_ACCOUNT'))
    assert.equal((await cloudAccess(db, other)).mode, 'none')
  })

  it('recibo feito com o token de outra conta é recusado', async () => {
    const buyer = await makeAccount()
    const thief = await makeAccount()
    await assert.rejects(
      applyPurchase(db, thief, purchase({ accountToken: await tokenOf(buyer) })),
      code('PURCHASE_ACCOUNT_MISMATCH'),
    )
  })

  it('produto que não vendemos não libera nada', async () => {
    await assert.rejects(applyPurchase(db, await makeAccount(), purchase({ productId: 'outro_app_premium' })), code('PRODUCT_UNKNOWN'))
  })

  it('a notificação da loja atualiza sem trocar o dono', async () => {
    const owner = await makeAccount()
    const p = purchase()
    await applyPurchase(db, owner, p)
    const updated = await applyPurchase(db, null, { ...p, status: 'refunded' })
    assert.equal(updated.accountId, owner)
    assert.equal(updated.status, 'refunded')
    assert.equal((await cloudAccess(db, owner)).mode, 'read_only', 'reembolso ainda deixa baixar os dados')
  })

  it('assinatura de conta excluída pode ser reclamada por quem volta', async () => {
    const gone = await makeAccount()
    const p = purchase()
    await applyPurchase(db, gone, p)
    await db.delete(account).where(eq(account.id, gone))

    const back = await makeAccount()
    const row = await applyPurchase(db, back, p)
    assert.equal(row.accountId, back)
  })

  it('troca de plano no Google continua a mesma assinatura', async () => {
    const owner = await makeAccount()
    const first = purchase({ store: 'google' })
    await applyPurchase(db, owner, first)
    await applyPurchase(db, owner, purchase({ store: 'google', previousStoreRef: first.storeRef }))
    const rows = await db.select().from(entitlement).where(eq(entitlement.accountId, owner))
    assert.equal(rows.length, 1)
  })
})

after(closeConnection)
