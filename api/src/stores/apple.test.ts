/**
 * Os JWS da App Store, verificados contra a cadeia de teste de
 * `stores/fixtures/` (o `setup.ts` troca a raiz confiável por ela).
 *
 * Cada caso negativo é uma das quatro coisas que `appleJws.ts` precisa provar:
 * raiz, cadeia, OID e assinatura. Se algum deles passar, alguém consegue
 * forjar uma assinatura.
 */

import assert from 'node:assert/strict'
import { createPrivateKey, generateKeyPairSync, X509Certificate } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { CompactSign } from 'jose'
import { DomainError } from '../lib/http.ts'
import { verifyAppleNotification, verifyAppleTransaction } from './apple.ts'

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url))
const der = (name: string) => new X509Certificate(fixture(name)).raw.toString('base64')

const chain = [der('leaf.pem'), der('intermediate.pem'), der('root.pem')]
const leafKey = createPrivateKey(fixture('leaf.key'))

async function sign(payload: object, options: { x5c?: string[]; key?: ReturnType<typeof createPrivateKey> } = {}) {
  return new CompactSign(new TextEncoder().encode(JSON.stringify(payload)))
    .setProtectedHeader({ alg: 'ES256', x5c: options.x5c ?? chain })
    .sign(options.key ?? leafKey)
}

const transaction = (overrides: object = {}) => ({
  transactionId: '2000000000000001',
  originalTransactionId: '2000000000000000',
  bundleId: 'com.studioaraucaria.pinha.test',
  productId: 'pinha_cloud_monthly',
  type: 'Auto-Renewable Subscription',
  expiresDate: Date.now() + 30 * 86_400_000,
  appAccountToken: '7F2C4E9A-0000-4000-8000-000000000001',
  environment: 'Sandbox',
  ...overrides,
})

const invalid = (e: unknown) => {
  assert.ok(e instanceof DomainError, String(e))
  assert.equal(e.code, 'RECEIPT_INVALID')
  return true
}

describe('recibos da App Store', () => {
  it('transação válida vira assinatura ativa, presa ao appAccountToken', async () => {
    const purchase = await verifyAppleTransaction(await sign(transaction()))
    assert.equal(purchase.status, 'active')
    assert.equal(purchase.storeRef, '2000000000000000')
    assert.equal(purchase.environment, 'sandbox')
    assert.equal(purchase.accountToken, '7f2c4e9a-0000-4000-8000-000000000001')
  })

  it('vencida em período de carência vira `grace`; reembolsada vira `refunded`', async () => {
    const expired = transaction({ expiresDate: Date.now() - 86_400_000 })
    const renewal = await sign({ originalTransactionId: '2000000000000000', autoRenewStatus: 1, gracePeriodExpiresDate: Date.now() + 86_400_000 })
    assert.equal((await verifyAppleTransaction(await sign(expired), renewal)).status, 'grace')
    assert.equal((await verifyAppleTransaction(await sign(transaction({ revocationDate: Date.now() })))).status, 'refunded')
  })

  it('recusa recibo de outro app', async () => {
    await assert.rejects(verifyAppleTransaction(await sign(transaction({ bundleId: 'com.outro.app' }))), invalid)
  })

  it('recusa assinatura que não é da folha', async () => {
    const stranger = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey
    await assert.rejects(verifyAppleTransaction(await sign(transaction(), { key: stranger })), invalid)
  })

  it('recusa cadeia que não termina na raiz confiável', async () => {
    // A folha do teste apresentada como a própria raiz: cadeia curta e raiz errada.
    await assert.rejects(verifyAppleTransaction(await sign(transaction(), { x5c: [chain[0]!, chain[1]!, chain[1]!] })), invalid)
  })

  it('recusa folha sem o OID da App Store, mesmo emitida pela mesma cadeia', async () => {
    const rogueKey = createPrivateKey(fixture('rogue.key'))
    await assert.rejects(
      verifyAppleTransaction(await sign(transaction(), { key: rogueKey, x5c: [der('rogue.pem'), chain[1]!, chain[2]!] })),
      invalid,
    )
  })

  it('recusa JWS adulterado depois de assinado', async () => {
    const jws = await sign(transaction())
    const [header, , signature] = jws.split('.')
    const forged = Buffer.from(JSON.stringify(transaction({ productId: 'outro', expiresDate: Date.now() + 10 ** 12 }))).toString('base64url')
    await assert.rejects(verifyAppleTransaction(`${header}.${forged}.${signature}`), invalid)
  })

  it('notificação v2: a transação de dentro também é verificada', async () => {
    const signedTransactionInfo = await sign(transaction())
    const payload = await sign({
      notificationType: 'DID_RENEW',
      notificationUUID: 'b4d7c0de-0000-4000-8000-000000000001',
      data: { bundleId: 'com.studioaraucaria.pinha.test', signedTransactionInfo },
    })
    const { notification, purchase } = await verifyAppleNotification(payload)
    assert.equal(notification.notificationType, 'DID_RENEW')
    assert.equal(purchase?.status, 'active')
  })
})
