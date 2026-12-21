/**
 * Exclusão e exportação de conta (App Store 5.1.1(v), LGPD).
 *
 * A exclusão não se desfaz, e o que ela deixa para trás é o que a lei cobra.
 * O teste confere as duas metades: o que precisa sumir sumiu (biblioteca,
 * livros, eventos, identidades, o acesso à Apple ID) e o que precisa ficar
 * ficou (o registro financeiro sem dono e a prova do pedido).
 */

import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, describe, it } from 'node:test'
import { eq } from 'drizzle-orm'
import { closeConnection, db } from '../db/client.ts'
import {
  account,
  appleRevocation,
  blob,
  cloudFile,
  entitlement,
  events,
  identities,
  privacyRequest,
  socialIdentity,
  syncItem,
} from '../db/schema.ts'
import { replaceOutbound } from '../lib/outbound.ts'
import { appleToken, cleanupAccounts, device, ensureProducts, installProviderKeys, trackAccount } from '../test/helpers.ts'
import { verifyApple } from '../auth/providers.ts'
import { randomToken } from '../lib/crypto.ts'
import { deleteAccount, exportAccount, signIn } from './account.ts'
import { push } from './sync.ts'

const revoked: string[] = []
let restore: ReturnType<typeof replaceOutbound>

describe('exclusão de conta', () => {
  before(async () => {
    await installProviderKeys()
    await ensureProducts()
    // A Apple de mentira: troca o código por refresh token e aceita a revogação.
    restore = replaceOutbound(async (input, init) => {
      const url = String(input)
      const body = new URLSearchParams(String(init?.body ?? ''))
      if (url.endsWith('/auth/token')) return new Response(JSON.stringify({ refresh_token: 'apple-refresh-test' }), { status: 200 })
      if (url.endsWith('/auth/revoke')) {
        revoked.push(body.get('token') ?? '')
        return new Response('', { status: 200 })
      }
      return new Response('', { status: 404 })
    })
  })
  after(async () => {
    replaceOutbound(restore)
    await cleanupAccounts()
  })

  it('apaga biblioteca, livros, eventos e identidades; revoga a Apple; guarda a prova', async () => {
    const nonce = randomToken(16)
    const profile = await verifyApple(await appleToken({ sub: `del-${Date.now()}`, nonce }), { origin: 'app', nonce })
    const anonId = randomUUID()
    const session = await signIn(db, profile, {
      device: device('del'),
      anonId,
      apple: { refreshToken: 'apple-refresh-test', clientId: 'com.studioaraucaria.pinha.test' },
    })
    const id = session.account.id
    trackAccount(id)

    await db.insert(entitlement).values({
      accountId: id,
      store: 'apple',
      storeRef: `del-${randomUUID()}`,
      productId: 'pinha_cloud_monthly',
      status: 'active',
      expiresAt: new Date(Date.now() + 86_400_000),
    })
    await push(db, id, 'device-del-0001', [
      { collection: 'word', id: randomUUID(), updatedAt: Date.now(), data: { term: 'goodbye', lang: 'en', status: 'new', lookupCount: 1 } },
    ])
    const sha = 'd'.repeat(64)
    await db.insert(blob).values({ sha256: sha, sizeBytes: 1, storageKey: sha }).onConflictDoNothing()
    await db.insert(cloudFile).values({ accountId: id, md5: 'd'.repeat(32), sha256: sha, sizeBytes: 1, format: 'pdf' })
    await db.insert(events).values({ eventId: randomUUID(), ts: new Date(), anonId, platform: 'ios', appVersion: '1', name: 'app_opened', props: {}, schemaVersion: 1 })

    const exported = await exportAccount(db, id)
    assert.equal(exported.library.length, 1)
    assert.equal(exported.usageEvents.length, 1)
    assert.equal(exported.cloudFiles.length, 1)

    const report = await deleteAccount(db, id, 'app')
    assert.equal(report.appleRevoked, 'done')
    assert.deepEqual(revoked, ['apple-refresh-test'])
    assert.equal(report.events, 1)

    assert.equal((await db.select().from(account).where(eq(account.id, id))).length, 0)
    assert.equal((await db.select().from(socialIdentity).where(eq(socialIdentity.accountId, id))).length, 0)
    assert.equal((await db.select().from(syncItem).where(eq(syncItem.accountId, id))).length, 0)
    assert.equal((await db.select().from(cloudFile).where(eq(cloudFile.accountId, id))).length, 0)
    assert.equal((await db.select().from(identities).where(eq(identities.anonId, anonId))).length, 0)
    assert.equal((await db.select().from(events).where(eq(events.anonId, anonId))).length, 0)
    assert.equal((await db.select().from(appleRevocation)).filter((r) => r.clientId === 'com.studioaraucaria.pinha.test').length, 0, 'a fila esvaziou')

    // Fica: o registro financeiro, sem dono, e a prova do pedido.
    const orphan = await db.select().from(entitlement).where(eq(entitlement.productId, 'pinha_cloud_monthly'))
    assert.ok(orphan.some((e) => e.accountId === null))
    const proof = await db.select().from(privacyRequest).where(eq(privacyRequest.subjectPseudonym, report.pseudonym))
    assert.equal(proof[0]?.kind, 'delete')
  })

  it('se a Apple estiver fora do ar, a revogação espera na fila — e a conta sai mesmo assim', async () => {
    replaceOutbound(async () => new Response('', { status: 503 }))
    const nonce = randomToken(16)
    const profile = await verifyApple(await appleToken({ sub: `del2-${Date.now()}`, nonce }), { origin: 'app', nonce })
    const session = await signIn(db, profile, {
      device: device('del2'),
      apple: { refreshToken: 'apple-refresh-queued', clientId: 'com.studioaraucaria.pinha.queue' },
    })
    trackAccount(session.account.id)

    const report = await deleteAccount(db, session.account.id, 'app')
    assert.equal(report.appleRevoked, 'queued')
    const queued = await db.select().from(appleRevocation).where(eq(appleRevocation.clientId, 'com.studioaraucaria.pinha.queue'))
    assert.equal(queued.length, 1)
    assert.ok(!queued[0]!.tokenEncrypted.includes('apple-refresh-queued'), 'o token espera cifrado')
    await db.delete(appleRevocation).where(eq(appleRevocation.clientId, 'com.studioaraucaria.pinha.queue'))
  })
})

after(closeConnection)
