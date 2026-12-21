/**
 * Entrada social, sessão e o fluxo web da Apple.
 *
 * O que estes testes precisam provar é o que um atacante tentaria: token de
 * outro app (audience), de outro emissor, vencido, nonce trocado; ligar contas
 * por e-mail não verificado; reapresentar um refresh já trocado; trocar o
 * código de passagem sem o verifier, ou duas vezes.
 */

import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { eq } from 'drizzle-orm'
import { closeConnection, db } from '../db/client.ts'
import { account, deviceSession, socialIdentity } from '../db/schema.ts'
import { pkceChallenge, randomToken, sha256Hex } from '../lib/crypto.ts'
import { DomainError } from '../lib/http.ts'
import { signIn } from '../modules/account.ts'
import { appleToken, cleanupAccounts, device, googleToken, installProviderKeys, trackAccount } from '../test/helpers.ts'
import { verifyApple, verifyGoogle } from './providers.ts'
import { rotateSession, verifyAccessToken } from './session.ts'
import { completeAppleWebFlow, redeemHandoff, startAppleWebFlow } from './webFlow.ts'

const mark = Date.now().toString(36)
const silentLog = { warn: () => {} }

async function rejects(promise: Promise<unknown>, code: string) {
  await assert.rejects(promise, (e: unknown) => {
    assert.ok(e instanceof DomainError, `esperava DomainError, veio ${String(e)}`)
    assert.equal(e.code, code)
    return true
  })
}

describe('verificação dos tokens', () => {
  before(installProviderKeys)

  it('aceita o token do Google emitido para o app', async () => {
    const profile = await verifyGoogle(await googleToken({ sub: `g-${mark}`, email: 'A@Exemplo.test', email_verified: true }))
    assert.equal(profile.subject, `g-${mark}`)
    assert.equal(profile.email, 'a@exemplo.test')
  })

  it('recusa token do Google emitido para outro app', async () => {
    await rejects(verifyGoogle(await googleToken({ sub: 'x' }, { aud: 'outro-app.apps.googleusercontent.com' })), 'SOCIAL_TOKEN_INVALID')
  })

  it('recusa token de outro emissor', async () => {
    await rejects(verifyGoogle(await googleToken({ sub: 'x' }, { iss: 'https://evil.example' })), 'SOCIAL_TOKEN_INVALID')
  })

  it('recusa token vencido', async () => {
    await rejects(verifyGoogle(await googleToken({ sub: 'x' }, { exp: '-10m' })), 'SOCIAL_TOKEN_INVALID')
  })

  it('e-mail não verificado não sai do provedor: não serve para ligar contas', async () => {
    const profile = await verifyGoogle(await googleToken({ sub: 'x', email: 'b@exemplo.test', email_verified: false }))
    assert.equal(profile.email, null)
  })

  it('Apple: confere o nonce, cru ou em SHA-256', async () => {
    const nonce = randomToken(16)
    const raw = await verifyApple(await appleToken({ sub: 'a1', nonce }), { origin: 'app', nonce })
    const hashed = await verifyApple(await appleToken({ sub: 'a1', nonce: sha256Hex(nonce) }), { origin: 'app', nonce })
    assert.equal(raw.subject, 'a1')
    assert.equal(hashed.subject, 'a1')
    await rejects(verifyApple(await appleToken({ sub: 'a1', nonce: 'outro' }), { origin: 'app', nonce }), 'SOCIAL_TOKEN_INVALID')
  })

  it('Apple: token do app não vale no fluxo web, e vice-versa', async () => {
    const nonce = randomToken(16)
    await rejects(verifyApple(await appleToken({ sub: 'a1', nonce }), { origin: 'web', nonce }), 'SOCIAL_TOKEN_INVALID')
  })
})

describe('login social é o cadastro', () => {
  before(installProviderKeys)
  after(cleanupAccounts)

  it('a primeira entrada cria a conta, sem nome e com o e-mail cifrado', async () => {
    const email = `novo-${mark}@exemplo.test`
    const profile = await verifyGoogle(await googleToken({ sub: `g-new-${mark}`, email, email_verified: true }))
    const result = await signIn(db, profile, { device: device() })
    trackAccount(result.account.id)

    assert.equal(result.newAccount, true)
    assert.equal(result.account.email, email)
    const [row] = await db.select().from(account).where(eq(account.id, result.account.id))
    assert.ok(row!.emailEncrypted && !row!.emailEncrypted.includes(email), 'o e-mail não fica em claro')
    assert.match(row!.pseudonym, /^L-[0-9A-Z]{6}$/)
  })

  it('Google e Apple com o mesmo e-mail verificado caem na mesma conta', async () => {
    const email = `mesma-${mark}@exemplo.test`
    const viaGoogle = await signIn(db, await verifyGoogle(await googleToken({ sub: `g-same-${mark}`, email, email_verified: true })), { device: device() })
    trackAccount(viaGoogle.account.id)

    const nonce = randomToken(16)
    const viaApple = await signIn(
      db,
      await verifyApple(await appleToken({ sub: `a-same-${mark}`, email, email_verified: 'true', nonce }), { origin: 'app', nonce }),
      { device: device('b') },
    )
    assert.equal(viaApple.account.id, viaGoogle.account.id)
    assert.deepEqual(viaApple.account.providers.sort(), ['apple', 'google'])
  })

  it('sem e-mail verificado, não liga: vira outra conta', async () => {
    const email = `alvo-${mark}@exemplo.test`
    const owner = await signIn(db, await verifyGoogle(await googleToken({ sub: `g-owner-${mark}`, email, email_verified: true })), { device: device() })
    trackAccount(owner.account.id)

    const nonce = randomToken(16)
    const intruder = await signIn(
      db,
      await verifyApple(await appleToken({ sub: `a-intruder-${mark}`, email, email_verified: false, nonce }), { origin: 'app', nonce }),
      { device: device('c') },
    )
    trackAccount(intruder.account.id)
    assert.notEqual(intruder.account.id, owner.account.id)
  })
})

describe('sessão', () => {
  before(installProviderKeys)
  after(cleanupAccounts)

  it('o refresh roda a cada uso, e reapresentar o antigo derruba o aparelho', async () => {
    const first = await signIn(db, await verifyGoogle(await googleToken({ sub: `g-rot-${mark}` })), { device: device('rot') })
    trackAccount(first.account.id)

    const second = await rotateSession(db, { refreshToken: first.refreshToken })
    assert.notEqual(second.refreshToken, first.refreshToken)
    assert.equal((await verifyAccessToken(second.accessToken)).sub, first.account.id)

    // Replay do primeiro: recusado, e a cadeia toda revogada — inclusive o segundo.
    await rejects(rotateSession(db, { refreshToken: first.refreshToken }), 'REFRESH_TOKEN_REUSED')
    await rejects(rotateSession(db, { refreshToken: second.refreshToken }), 'REFRESH_TOKEN_REVOKED')

    const live = await db.select().from(deviceSession).where(eq(deviceSession.accountId, first.account.id))
    assert.ok(live.every((s) => s.revokedAt !== null), 'nenhuma sessão do aparelho sobrou')
  })

  it('trocar o deviceId no refresh não tira o ladrão da revogação por reuso', async () => {
    const first = await signIn(db, await verifyGoogle(await googleToken({ sub: `g-thief-${mark}` })), { device: device('own') })
    trackAccount(first.account.id)

    // Quem roubou o token troca dizendo ser outro aparelho...
    const stolen = await rotateSession(db, { refreshToken: first.refreshToken, deviceId: 'thief-device-0001' })
    // ...e o dono, sem saber, usa o token velho: reuso.
    await rejects(rotateSession(db, { refreshToken: first.refreshToken }), 'REFRESH_TOKEN_REUSED')
    await rejects(rotateSession(db, { refreshToken: stolen.refreshToken }), 'REFRESH_TOKEN_REVOKED')

    const rows = await db.select().from(deviceSession).where(eq(deviceSession.accountId, first.account.id))
    assert.ok(rows.every((s) => s.revokedAt !== null), 'a sessão do ladrão também caiu')
    assert.ok(rows.every((s) => s.deviceId === rows[0]!.deviceId), 'o refresh não muda o aparelho da sessão')
  })

  it('só o hash do refresh vai para o banco', async () => {
    const result = await signIn(db, await verifyGoogle(await googleToken({ sub: `g-hash-${mark}` })), { device: device('h') })
    trackAccount(result.account.id)
    const [row] = await db.select().from(deviceSession).where(eq(deviceSession.accountId, result.account.id))
    assert.equal(row!.tokenHash, sha256Hex(result.refreshToken))
  })
})

describe('Apple pela web (desktop, Android, web)', () => {
  before(installProviderKeys)
  after(cleanupAccounts)

  async function runFlow(sub: string) {
    const verifier = randomToken(48)
    const url = new URL(await startAppleWebFlow(db, { target: { kind: 'loopback', port: 51234 }, codeChallenge: pkceChallenge(verifier), appState: 'app-state-1' }))
    assert.equal(url.host, 'appleid.apple.com')
    assert.equal(url.searchParams.get('scope'), 'email', 'não pedimos o nome')
    const state = url.searchParams.get('state')!
    const nonceHash = url.searchParams.get('nonce')!

    const back = new URL(
      await completeAppleWebFlow(db, { state, idToken: await appleToken({ sub, nonce: nonceHash }, { aud: 'com.studioaraucaria.pinha.test.web' }) }, silentLog),
    )
    return { verifier, state, back }
  }

  it('devolve ao loopback com um código que só o verifier troca', async () => {
    const { verifier, back } = await runFlow(`a-web-${mark}`)
    assert.equal(back.origin, 'http://127.0.0.1:51234')
    assert.equal(back.searchParams.get('state'), 'app-state-1')
    const code = back.searchParams.get('code')!

    await rejects(redeemHandoff(db, { code, codeVerifier: randomToken(48), device: device('w') }), 'HANDOFF_INVALID')

    const session = await redeemHandoff(db, { code, codeVerifier: verifier, device: device('w') })
    trackAccount(session.account.id)
    const [identity] = await db.select().from(socialIdentity).where(eq(socialIdentity.subject, `a-web-${mark}`))
    assert.equal(identity!.accountId, session.account.id)

    // Uso único.
    await rejects(redeemHandoff(db, { code, codeVerifier: verifier, device: device('w') }), 'HANDOFF_INVALID')
  })

  it('o state vale uma volta só', async () => {
    const { state } = await runFlow(`a-web2-${mark}`)
    await rejects(completeAppleWebFlow(db, { state, idToken: 'x' }, silentLog), 'OAUTH_STATE_INVALID')
  })

  it('token assinado para o nonce de outro fluxo volta com erro, sem código', async () => {
    const verifier = randomToken(48)
    const url = new URL(await startAppleWebFlow(db, { target: { kind: 'deeplink' }, codeChallenge: pkceChallenge(verifier) }))
    const back = new URL(
      await completeAppleWebFlow(
        db,
        { state: url.searchParams.get('state')!, idToken: await appleToken({ sub: 'x', nonce: 'outro' }, { aud: 'com.studioaraucaria.pinha.test.web' }) },
        silentLog,
      ),
    )
    assert.equal(back.protocol, 'pinhabook:')
    assert.equal(back.searchParams.get('error'), 'failed')
    assert.equal(back.searchParams.get('code'), null)
  })
})

after(closeConnection)
