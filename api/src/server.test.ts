/**
 * As rotas, pelo servidor de verdade (`inject`, sem socket).
 *
 * O Bardofolk aprendeu que teste de módulo não prova rota: lá uma rota
 * registrada duas vezes impediu a API de subir com todos os testes verdes.
 * Aqui o servidor é montado inteiro, e o que se testa é o que só existe na
 * camada HTTP: quem entra em qual porta, CORS, tetos, e o envelope de erro.
 */

import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import type { FastifyInstance } from 'fastify'
import { SignJWT } from 'jose'
import { randomUUID } from 'node:crypto'
import { eq, inArray } from 'drizzle-orm'
import { closeConnection, db } from './db/client.ts'
import { adminAccount, adminAudit, events } from './db/schema.ts'
import { env } from './env.ts'
import Fastify from 'fastify'
import { serializeError } from './lib/dbErrors.ts'
import { replaceOutbound } from './lib/outbound.ts'
import { trustNearestProxies } from './lib/proxy.ts'
import { recordAdminAudit } from './modules/audit.ts'
import { entitlementCounts } from './modules/entitlements.ts'
import { createServer } from './server.ts'
import { cleanupAccounts, device, googleToken, grantCloud, installProviderKeys, md5, pdf, trackAccount } from './test/helpers.ts'

let app: FastifyInstance

async function login(sub: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/v1/auth/google',
    payload: { idToken: await googleToken({ sub }), device: device(sub.slice(-4)) },
  })
  assert.equal(res.statusCode, 200, res.body)
  const data = res.json().data
  trackAccount(data.account.id)
  return data as { accessToken: string; refreshToken: string; account: { id: string } }
}

const auth = (token: string) => ({ authorization: `Bearer ${token}` })

describe('o servidor', () => {
  let restoreOutbound: typeof fetch
  before(async () => {
    // O aceite dos termos manda as boas-vindas: o Resend fica aqui, sem rede.
    restoreOutbound = replaceOutbound(((input: string | URL | Request, init?: RequestInit) =>
      new URL(String(input)).hostname === 'api.resend.com' ? Promise.resolve(Response.json({ id: 'mail' })) : restoreOutbound(input, init)) as typeof fetch)
    await installProviderKeys()
    app = await createServer()
    await app.ready()
  })
  after(async () => {
    replaceOutbound(restoreOutbound)
    await cleanupAccounts()
    await app.close()
  })

  it('liga, com as rotas que os apps e o backoffice chamam', () => {
    const routes: Array<[string, string]> = [
      ['POST', '/v1/auth/google'], ['POST', '/v1/auth/google/desktop'], ['POST', '/v1/auth/apple'],
      ['GET', '/v1/auth/apple/start'], ['POST', '/v1/auth/apple/callback'], ['POST', '/v1/auth/handoff'],
      ['POST', '/v1/auth/refresh'], ['POST', '/v1/auth/logout'], ['POST', '/v1/auth/logout-all'],
      ['GET', '/v1/me'], ['GET', '/v1/me/export'], ['DELETE', '/v1/me'], ['POST', '/v1/me/terms'],
      ['POST', '/v1/sync/push'], ['GET', '/v1/sync/pull'],
      ['POST', '/v1/uploads'], ['PUT', '/v1/uploads/:id'], ['POST', '/v1/uploads/:id/complete'],
      ['GET', '/v1/files'], ['POST', '/v1/files/:md5/url'], ['GET', '/v1/files/download'],
      ['POST', '/v1/store/apple'], ['POST', '/v1/store/google'], ['POST', '/v1/store/microsoft'],
      ['POST', '/v1/webhooks/apple'], ['POST', '/v1/webhooks/google'],
      ['POST', '/v1/events'], ['POST', '/v1/events/forget'],
      ['GET', '/v1/admin/overview'], ['GET', '/v1/admin/retention'], ['GET', '/v1/admin/users'],
      ['GET', '/v1/admin/health'], ['GET', '/v1/admin/subscriptions'], ['GET', '/v1/admin/privacy'],
      ['GET', '/v1/admin/reading'],
    ]
    for (const [method, url] of routes) {
      assert.ok(app.hasRoute({ method: method as 'GET', url }), `falta ${method} ${url}`)
    }
  })

  it('a entrada do backoffice sem Google não existe fora de ADMIN_DEV_LOGIN', () => {
    assert.equal(app.hasRoute({ method: 'POST', url: '/v1/admin/auth/dev' }), false)
  })

  it('CORS: só as origens da lista; o app sem Origin passa', async () => {
    const evil = await app.inject({ method: 'GET', url: '/health', headers: { origin: 'https://evil.example' } })
    assert.equal(evil.headers['access-control-allow-origin'], undefined)
    const ours = await app.inject({ method: 'GET', url: '/health', headers: { origin: 'https://backoffice.pinha.test' } })
    assert.equal(ours.headers['access-control-allow-origin'], 'https://backoffice.pinha.test')
    const app_ = await app.inject({ method: 'GET', url: '/health' })
    assert.equal(app_.statusCode, 200)
  })

  it('não existe cadastro por e-mail', async () => {
    for (const url of ['/v1/auth/signup', '/v1/auth/login', '/v1/auth/magic-link']) {
      const res = await app.inject({ method: 'POST', url, payload: { email: 'a@b.test' } })
      assert.equal(res.statusCode, 404, url)
    }
  })

  it('a nuvem exige sessão, e o token do backoffice não abre a conta de ninguém', async () => {
    assert.equal((await app.inject({ method: 'GET', url: '/v1/me' })).statusCode, 401)

    const { account } = await login(`srv-aud-${Date.now()}`)
    const backofficeToken = await new SignJWT({ role: 'admin' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(account.id)
      .setIssuer(env.JWT_ISSUER)
      .setAudience('backoffice')
      .setExpirationTime('5m')
      .sign(new TextEncoder().encode(env.JWT_SECRET))
    const res = await app.inject({ method: 'GET', url: '/v1/me', headers: auth(backofficeToken) })
    assert.equal(res.statusCode, 401)
  })

  it('a trilha de auditoria: IP, e-mail da equipe e motivo só para o papel admin', async () => {
    const stamp = Date.now()
    const team = await db
      .insert(adminAccount)
      .values([
        { email: `audit-admin-${stamp}@pinha.test`, name: 'Admin de teste', role: 'admin' as const },
        { email: `audit-analyst-${stamp}@pinha.test`, name: 'Analista de teste', role: 'analyst' as const },
      ])
      .returning()
    const [boss, analyst] = team
    const tokenFor = (id: string) =>
      new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(id).setIssuer(env.JWT_ISSUER)
        .setAudience('backoffice').setIssuedAt().setExpirationTime('5m').sign(new TextEncoder().encode(env.JWT_SECRET))
    const action = `test.audit.${stamp}`
    await recordAdminAudit(db, { id: boss!.id, ip: '203.0.113.7' }, { action, targetType: 'user', target: 'L-TESTE1', detail: { reason: 'pedido por e-mail de fulana@example.com' } })
    try {
      const read = async (id: string) => {
        const res = await app.inject({ method: 'GET', url: `/v1/admin/audit?action=${action}`, headers: auth(await tokenFor(id)) })
        assert.equal(res.statusCode, 200, res.body)
        return res.json().data as Array<Record<string, unknown>>
      }
      const [seen] = await read(analyst!.id)
      assert.deepEqual(Object.keys(seen!).sort(), ['action', 'adminName', 'at', 'id', 'target', 'targetType'])
      assert.doesNotMatch(JSON.stringify(seen), /203\.0\.113\.7|@/)

      const [full] = await read(boss!.id)
      assert.equal(full!.ip, '203.0.113.7')
      assert.equal(full!.adminEmail, boss!.email)
      assert.deepEqual(full!.detail, { reason: 'pedido por e-mail de fulana@example.com' })
    } finally {
      await db.delete(adminAudit).where(inArray(adminAudit.adminId, team.map((a) => a.id)))
      await db.delete(adminAccount).where(inArray(adminAccount.id, team.map((a) => a.id)))
    }
  })

  it('o token do app não abre o backoffice', async () => {
    const { accessToken } = await login(`srv-bo-${Date.now()}`)
    const res = await app.inject({ method: 'GET', url: '/v1/admin/overview', headers: auth(accessToken) })
    assert.equal(res.statusCode, 401)
    assert.equal(res.json().error.code, 'ADMIN_TOKEN_INVALID')
  })

  it('"sair de todos os aparelhos" derruba também o access token já emitido', async () => {
    const { accessToken } = await login(`srv-all-${Date.now()}`)
    assert.equal((await app.inject({ method: 'GET', url: '/v1/me', headers: auth(accessToken) })).statusCode, 200)
    // O carimbo é em segundos: espera virar o segundo para o token ficar "de antes".
    await new Promise((r) => setTimeout(r, 1100))
    await app.inject({ method: 'POST', url: '/v1/auth/logout-all', headers: auth(accessToken) })
    const after = await app.inject({ method: 'GET', url: '/v1/me', headers: auth(accessToken) })
    assert.equal(after.statusCode, 401)
  })

  it('excluir a conta pede confirmação explícita e corta a sessão na hora', async () => {
    const { accessToken } = await login(`srv-del-${Date.now()}`)
    const noConfirm = await app.inject({ method: 'DELETE', url: '/v1/me', headers: auth(accessToken), payload: {} })
    assert.equal(noConfirm.statusCode, 422)

    const done = await app.inject({ method: 'DELETE', url: '/v1/me', headers: auth(accessToken), payload: { confirm: 'DELETE_MY_ACCOUNT' } })
    assert.equal(done.statusCode, 200)
    assert.equal((await app.inject({ method: 'GET', url: '/v1/me', headers: auth(accessToken) })).statusCode, 401)
  })

  it('envio pelo HTTP: parte crua, retomada e download pela URL assinada', async () => {
    const { accessToken, account } = await login(`srv-up-${Date.now()}`)
    await grantCloud(account.id)
    const book = pdf('pelo-servidor')

    const start = await app.inject({
      method: 'POST', url: '/v1/uploads', headers: auth(accessToken),
      payload: { md5: md5(book), sizeBytes: book.length, format: 'pdf' },
    })
    const { id } = start.json().data.upload
    const part = await app.inject({
      method: 'PUT', url: `/v1/uploads/${id}?offset=0`,
      headers: { ...auth(accessToken), 'content-type': 'application/octet-stream' }, payload: book,
    })
    assert.equal(part.json().data.receivedBytes, book.length)
    const done = await app.inject({ method: 'POST', url: `/v1/uploads/${id}/complete`, headers: auth(accessToken) })
    assert.equal(done.statusCode, 200, done.body)

    const link = await app.inject({ method: 'POST', url: `/v1/files/${md5(book)}/url`, headers: auth(accessToken) })
    const url = new URL(link.json().data.url)
    const download = await app.inject({ method: 'GET', url: `${url.pathname}${url.search}` })
    assert.equal(download.statusCode, 200)
    assert.equal(download.headers['content-type'], 'application/octet-stream')
    assert.equal(download.headers['cache-control'], 'private, no-store')
    assert.deepEqual(download.rawPayload, book)

    const partial = await app.inject({ method: 'GET', url: `${url.pathname}${url.search}`, headers: { range: 'bytes=0-3' } })
    assert.equal(partial.statusCode, 206)
    assert.equal(partial.body, '%PDF')
  })

  it('parte acima do teto é recusada com 413 antes de ser lida inteira', async () => {
    const { accessToken } = await login(`srv-413-${Date.now()}`)
    const res = await app.inject({
      method: 'PUT', url: `/v1/uploads/${randomUUID()}?offset=0`,
      headers: { ...auth(accessToken), 'content-type': 'application/octet-stream' },
      payload: Buffer.alloc(70_000),
    })
    assert.equal(res.statusCode, 413)
    assert.equal(res.json().error.code, 'PAYLOAD_TOO_LARGE')
  })

  it('o evento é da sessão, não do corpo', async () => {
    const { accessToken, account } = await login(`srv-ev-${Date.now()}`)
    const eventId = randomUUID()
    await app.inject({
      method: 'POST', url: '/v1/events', headers: auth(accessToken),
      payload: { anonId: randomUUID(), platform: 'ios', appVersion: '1.0.0', schemaVersion: 1, userId: randomUUID(),
        events: [{ eventId, name: 'app_opened', ts: Date.now(), props: { theme: 'dark' } }] },
    })
    const [row] = await db.select().from(events).where(eq(events.eventId, eventId))
    assert.equal(row!.userId, account.id)
  })

  it('evento com token de conta excluída ou depois de "sair de todos" entra sem dono', async () => {
    const send = async (token: string) => {
      const eventId = randomUUID()
      const res = await app.inject({
        method: 'POST', url: '/v1/events', headers: auth(token),
        payload: { anonId: randomUUID(), platform: 'android', appVersion: '1.0.0', schemaVersion: 1,
          events: [{ eventId, name: 'app_opened', ts: Date.now(), props: { theme: 'dark' } }] },
      })
      assert.equal(res.statusCode, 200, res.body)
      const [row] = await db.select().from(events).where(eq(events.eventId, eventId))
      return row!.userId
    }

    const all = await login(`srv-ev-all-${Date.now()}`)
    assert.equal(await send(all.accessToken), all.account.id)
    // O carimbo é em segundos: espera virar o segundo para o token ficar "de antes".
    await new Promise((r) => setTimeout(r, 1100))
    await app.inject({ method: 'POST', url: '/v1/auth/logout-all', headers: auth(all.accessToken) })
    assert.equal(await send(all.accessToken), null, '"sair de todos" corta o token na hora')

    const gone = await login(`srv-ev-del-${Date.now()}`)
    const deleted = await app.inject({ method: 'DELETE', url: '/v1/me', headers: auth(gone.accessToken), payload: { confirm: 'DELETE_MY_ACCOUNT' } })
    assert.equal(deleted.statusCode, 200)
    assert.equal(await send(gone.accessToken), null, 'conta excluída não recebe evento novo')
    await db.delete(events).where(eq(events.userId, all.account.id))
  })

  it('aceite dos termos e livro pelo HTTP: sem consentimento recusa, com ele entra', async () => {
    const { accessToken, account } = await login(`srv-terms-${Date.now()}`)
    const headers = auth(accessToken)
    const post = (url: string, payload: object) => app.inject({ method: 'POST', url, headers, payload })
    const sendBook = () =>
      post('/v1/events', {
        anonId: randomUUID(), platform: 'windows', appVersion: '0.1.0', schemaVersion: 2,
        events: [{ eventId: randomUUID(), name: 'book_reading_updated', ts: Date.now(),
          props: { title: 'Iracema', medium: 'digital', status: 'want', pages: 180, progress: 0, minutes: 0 } }],
      })

    assert.equal((await app.inject({ method: 'POST', url: '/v1/me/terms', payload: { version: '2026-12-21' } })).statusCode, 401)
    for (const version of ['ontem', '2026-13-40', '2999-01-01']) {
      assert.equal((await post('/v1/me/terms', { version })).statusCode, 422, version)
    }
    assert.deepEqual((await sendBook()).json().data, { accepted: 0, duplicates: 0, rejected: 1 })
    assert.equal((await post('/v1/me/terms', { version: '2026-12-21' })).statusCode, 204)
    assert.equal((await post('/v1/me/analytics-consent', { granted: true })).statusCode, 204)
    assert.deepEqual((await sendBook()).json().data, { accepted: 1, duplicates: 0, rejected: 0 })
    assert.equal((await app.inject({ method: 'GET', url: '/v1/me', headers })).json().data.termsVersion, '2026-12-21')
    await db.delete(events).where(eq(events.userId, account.id))
  })

  it('sincronizar é da conta gratuita, depois do aceite; guardar arquivos pede assinatura', async () => {
    const { accessToken } = await login(`srv-sync-${Date.now()}`)
    const headers = auth(accessToken)
    const post = (url: string, payload: object) => app.inject({ method: 'POST', url, headers, payload })
    const push = () =>
      post('/v1/sync/push', {
        ...device('sync'),
        changes: [{ collection: 'setting', id: randomUUID(), updatedAt: Date.now(), data: { key: 'daily_goal', value: 30 } }],
      })
    const pull = () => app.inject({ method: 'GET', url: '/v1/sync/pull?since=0', headers })

    // O aceite da versão anterior não falava desta guarda.
    await post('/v1/me/terms', { version: '2026-12-21' })
    for (const res of [await push(), await pull()]) assert.deepEqual([res.statusCode, res.json().error.code], [403, 'TERMS_REQUIRED'])

    await post('/v1/me/terms', { version: '2026-12-22' })
    assert.equal((await push()).statusCode, 200)
    assert.equal((await pull()).json().data.changes.length, 1)
    assert.equal((await post('/v1/uploads', { md5: 'a'.repeat(32), sizeBytes: 10, format: 'pdf' })).json().error.code, 'CLOUD_REQUIRED')
  })

  it('retorno da Apple com state inventado não abre nada', async () => {
    const res = await app.inject({
      method: 'POST', url: '/v1/auth/apple/callback',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: 'state=inventado&id_token=x',
    })
    assert.equal(res.statusCode, 422)
    assert.equal(res.json().error.code, 'OAUTH_STATE_INVALID')
  })

  it('a porta de entrada tem teto por IP', async () => {
    let last = 0
    for (let i = 0; i < 25; i++) {
      last = (await app.inject({ method: 'POST', url: '/v1/auth/refresh', payload: { refreshToken: 'x'.repeat(30) }, remoteAddress: '10.9.9.9' })).statusCode
    }
    assert.equal(last, 429)
  })

  it('o IP vem do proxy, não da parte do X-Forwarded-For que o cliente escreve', async () => {
    const probe = async (hops: number) => {
      const app = Fastify({ trustProxy: trustNearestProxies(hops) })
      app.get('/ip', async (req) => ({ ip: req.ip }))
      const res = await app.inject({ url: '/ip', remoteAddress: '127.0.0.1', headers: { 'x-forwarded-for': '6.6.6.6, 203.0.113.7' } })
      await app.close()
      return res.json().ip as string
    }
    // Em produção, um salto: vale o IP que o proxy acrescentou, nunca o inventado.
    assert.equal(await probe(1), '203.0.113.7')
    // Fora dela, o socket.
    assert.equal(await probe(0), '127.0.0.1')
  })

  it('o teto geral não zera trocando o x-device-id', async () => {
    let last = 0
    for (let i = 0; i < 305; i++) {
      last = (await app.inject({ method: 'GET', url: '/health', remoteAddress: '10.8.8.8', headers: { 'x-device-id': `device-${i}-abcdef` } })).statusCode
    }
    assert.equal(last, 429)
  })

  it('as consultas da cobrança, que falam com o Asaas, têm teto por conta', async () => {
    const { accessToken } = await login(`g-poll-${Date.now()}`)
    let last = 0
    for (let i = 0; i < 32; i++) {
      // IP e aparelho diferentes a cada pedido: só a conta segura o teto.
      last = (await app.inject({
        method: 'GET',
        url: `/v1/billing/checkout/${randomUUID()}`,
        remoteAddress: `10.7.${i}.1`,
        headers: { ...auth(accessToken), 'x-device-id': `poll-${i}-abcdef` },
      })).statusCode
    }
    assert.equal(last, 429)
  })

  it('no ar, direito vindo do Sandbox do Asaas não conta', () => {
    assert.equal(entitlementCounts({ store: 'web', environment: 'sandbox' }, 'production'), false)
    assert.equal(entitlementCounts({ store: 'web', environment: 'production' }, 'production'), true)
    assert.equal(entitlementCounts({ store: 'web', environment: 'sandbox' }, 'development'), true)
    // A Apple em sandbox segue valendo: a App Review compra assim.
    assert.equal(entitlementCounts({ store: 'apple', environment: 'sandbox' }, 'production'), true)
  })

  it('o erro de validação diz o código e o caminho de cada campo, do jeito que os apps esperam', async () => {
    const { accessToken } = await login(`t-valid-${randomUUID()}`)
    const push = (changes: unknown) =>
      app.inject({ method: 'POST', url: '/v1/sync/push', headers: auth(accessToken), payload: { ...device('v'), changes } as never })
    const paths = (res: { json(): any }) => res.json().error.fields.map((f: { path: string }) => f.path)

    const bad = await push([{ collection: 'nope', id: 'x', updatedAt: -1 }])
    assert.equal(bad.statusCode, 422)
    assert.equal(bad.json().error.code, 'VALIDATION_ERROR')
    assert.deepEqual(paths(bad), ['changes.0.collection', 'changes.0.id', 'changes.0.updatedAt'])

    // Lista acima do teto: um erro só, sem olhar item por item. Um erro por
    // item transformava 10 MB de lixo em gigabytes de memória.
    const flood = await push(Array(5000).fill(0))
    assert.equal(flood.statusCode, 422)
    assert.deepEqual(paths(flood), ['changes'])

    // Id no formato certo mas fora da RFC 9562: continua sendo "não achei", não "campo inválido".
    const oddId = await app.inject({ url: '/v1/clubs/11111111-1111-1111-1111-111111111111', headers: auth(accessToken) })
    assert.equal(oddId.statusCode, 404, oddId.body)
  })

  it('o log da API passa os erros pelo filtro que tira os valores das consultas', () => {
    const serializers = (app.log as unknown as Record<symbol, Record<string, unknown>>)[Symbol.for('pino.serializers')]
    assert.equal(serializers?.err, serializeError)
  })

  it('JSON quebrado é 400 com código estável, não 500', async () => {
    const res = await app.inject({ method: 'POST', url: '/v1/auth/refresh', headers: { 'content-type': 'application/json' }, payload: '{quebrado' })
    assert.equal(res.statusCode, 400)
    assert.equal(res.json().error.code, 'BAD_REQUEST')
  })
})

after(closeConnection)
