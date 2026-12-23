/**
 * A porta do backoffice: só quem está nas duas listas entra, o e-mail precisa
 * ser verificado pelo Google, e todo pedido — aceito, recusado ou perdido —
 * fica em `admin_access_log`.
 */

import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import type { FastifyInstance } from 'fastify'
import { SignJWT } from 'jose'
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { closeConnection, db } from '../db/client.ts'
import { adminAccessLog, adminAccount, adminAudit } from '../db/schema.ts'
import { env } from '../env.ts'
import { decrypt } from '../lib/crypto.ts'
import { outcomeOf } from '../modules/adminAccess.ts'
import { createServer } from '../server.ts'
import { googleToken, installProviderKeys } from '../test/helpers.ts'
import { fromThisMachine, useTestAdminEmails } from './admin.ts'

let app: FastifyInstance
const stamp = Date.now()
const boss = `dono-${stamp}@pinha.test`
const stranger = `curioso-${stamp}@pinha.test`
const listedOnlyInDb = `so-no-banco-${stamp}@pinha.test`
const created: string[] = []
const BACKOFFICE = 'test-backoffice.apps.googleusercontent.com'

const tokenFor = (id: string) =>
  new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(id).setIssuer(env.JWT_ISSUER)
    .setAudience('backoffice').setIssuedAt().setExpirationTime('5m').sign(new TextEncoder().encode(env.JWT_SECRET))

const googleLogin = async (email: string, verified = true, ua = `teste-${stamp}`) =>
  app.inject({
    method: 'POST',
    url: '/v1/admin/auth/google',
    headers: { 'user-agent': ua },
    payload: { idToken: await googleToken({ sub: `g-${email}`, email, email_verified: verified }, { aud: BACKOFFICE }) },
  })

/** O registro é gravado depois da resposta: espera a linha aparecer. */
async function logged(ua: string, path?: string) {
  for (let i = 0; i < 50; i++) {
    const rows = await db
      .select()
      .from(adminAccessLog)
      .where(and(eq(adminAccessLog.userAgent, ua), path ? eq(adminAccessLog.path, path) : undefined))
      .orderBy(desc(adminAccessLog.id))
      .limit(1)
    if (rows[0]) return rows[0]
    await new Promise((r) => setTimeout(r, 40))
  }
  throw new Error(`nada no registro para ${ua}`)
}

before(async () => {
  await installProviderKeys()
  app = await createServer()
  await app.ready()
  const [row] = await db.insert(adminAccount).values({ email: listedOnlyInDb, name: 'Só no banco', role: 'admin' }).returning()
  created.push(row!.id)
  useTestAdminEmails([boss])
})

after(async () => {
  useTestAdminEmails(null)
  const ids = [
    ...created,
    ...(await db.select({ id: adminAccount.id }).from(adminAccount).where(inArray(adminAccount.email, [boss, stranger]))).map((r) => r.id),
  ]
  await db.delete(adminAccessLog).where(sql`${adminAccessLog.userAgent} like ${`teste-${stamp}%`} or ${adminAccessLog.path} in ('/v1/admin/segredos', '/v1/admin/sondagem')`)
  if (ids.length) {
    await db.delete(adminAudit).where(inArray(adminAudit.adminId, ids))
    await db.delete(adminAccount).where(inArray(adminAccount.id, ids))
  }
  await app.close()
  await closeConnection()
})

describe('backoffice: quem entra e o registro de quem tentou', () => {
  it('o e-mail da lista do servidor entra e vira administrador na primeira vez', async () => {
    const res = await googleLogin(boss, true, `teste-${stamp}-dono`)
    assert.equal(res.statusCode, 200, res.body)
    assert.equal(res.json().data.admin.role, 'admin')
    const row = await logged(`teste-${stamp}-dono`)
    assert.equal(row.outcome, 'login')
    assert.equal(row.adminId, res.json().data.admin.id)
    assert.equal(row.emailEncrypted, null, 'quem entrou é o adminId; o e-mail não se repete no registro')
  })

  it('quem não está na lista é recusado, e o e-mail que tentou fica guardado, cifrado', async () => {
    const res = await googleLogin(stranger, true, `teste-${stamp}-curioso`)
    assert.equal(res.statusCode, 403)
    assert.equal(res.json().error.code, 'ADMIN_NOT_ALLOWED')
    const row = await logged(`teste-${stamp}-curioso`)
    assert.equal(row.outcome, 'login_denied')
    assert.equal(row.code, 'ADMIN_NOT_ALLOWED')
    assert.notEqual(row.emailEncrypted, stranger)
    assert.equal(decrypt(row.emailEncrypted!), stranger)
    const [none] = await db.select().from(adminAccount).where(eq(adminAccount.email, stranger))
    assert.equal(none, undefined, 'recusado não ganha conta')
  })

  it('estar só na lista do banco não basta', async () => {
    const res = await googleLogin(listedOnlyInDb, true, `teste-${stamp}-banco`)
    assert.equal(res.statusCode, 403)
    assert.equal((await logged(`teste-${stamp}-banco`)).outcome, 'login_denied')
  })

  it('e-mail que o Google não verificou não entra, mesmo sendo o da lista', async () => {
    const res = await googleLogin(boss, false, `teste-${stamp}-nao-verificado`)
    assert.equal(res.statusCode, 403)
    assert.equal((await logged(`teste-${stamp}-nao-verificado`)).outcome, 'login_denied')
  })

  it('token do Google de outro aplicativo é recusado e registrado', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/v1/admin/auth/google',
      headers: { 'user-agent': `teste-${stamp}-outro-app` },
      payload: { idToken: await googleToken({ sub: 'x', email: boss, email_verified: true }, { aud: 'outro.apps.googleusercontent.com' }) },
    })
    assert.equal(res.statusCode, 401)
    const row = await logged(`teste-${stamp}-outro-app`)
    assert.equal(row.outcome, 'login_denied')
    assert.equal(row.code, 'SOCIAL_TOKEN_INVALID')
  })

  it('sem token, com token inválido ou num caminho que não existe: tudo fica registrado', async () => {
    const cases: Array<[string, Record<string, string>, string, number, string | null]> = [
      ['/v1/admin/overview', {}, 'denied', 401, 'ADMIN_AUTH_REQUIRED'],
      ['/v1/admin/overview', { authorization: 'Bearer nao-e-token' }, 'denied', 401, 'ADMIN_TOKEN_INVALID'],
      ['/v1/admin/segredos', {}, 'not_found', 404, null],
    ]
    for (const [url, headers, outcome, status, code] of cases) {
      const ua = `teste-${stamp}-sonda-${outcome}-${status}-${code}`
      const before = new Date()
      const res = await app.inject({ method: 'GET', url: `${url}?q=nao-guarda`, headers: { ...headers, 'user-agent': ua } })
      assert.equal(res.statusCode, status)
      // Recusa repetida soma na linha que já existe (de outro teste): procura pela rota, não pelo navegador.
      let row: typeof adminAccessLog.$inferSelect | undefined
      for (let i = 0; i < 50 && !row; i++) {
        ;[row] = await db
          .select()
          .from(adminAccessLog)
          .where(and(eq(adminAccessLog.path, url), eq(adminAccessLog.outcome, outcome), sql`${adminAccessLog.lastAt} >= ${before.toISOString()}`))
          .limit(1)
        if (!row) await new Promise((r) => setTimeout(r, 40))
      }
      assert.ok(row, `nada no registro para ${url}`)
      assert.equal(row!.path, url, 'o caminho fica sem a consulta')
      if (code) assert.equal(row!.code, code)
    }
  })

  it('tirar o e-mail da lista do servidor corta quem já está dentro, no próximo pedido', async () => {
    const [row] = await db.select().from(adminAccount).where(eq(adminAccount.email, boss))
    const token = await tokenFor(row!.id)
    assert.equal((await app.inject({ method: 'GET', url: '/v1/admin/auth/me', headers: { authorization: `Bearer ${token}` } })).statusCode, 200)
    useTestAdminEmails([`outra-${stamp}@pinha.test`])
    try {
      const res = await app.inject({ method: 'GET', url: '/v1/admin/auth/me', headers: { authorization: `Bearer ${token}`, 'user-agent': `teste-${stamp}-cortado` } })
      assert.equal(res.statusCode, 403)
      assert.equal((await logged(`teste-${stamp}-cortado`)).outcome, 'denied')
    } finally {
      useTestAdminEmails([boss])
    }
  })

  it('convite para e-mail fora da lista do servidor é recusado', async () => {
    const [row] = await db.select().from(adminAccount).where(eq(adminAccount.email, boss))
    const res = await app.inject({
      method: 'POST',
      url: '/v1/admin/admins',
      headers: { authorization: `Bearer ${await tokenFor(row!.id)}` },
      payload: { name: 'Alguém', email: stranger, role: 'analyst' },
    })
    assert.equal(res.statusCode, 403)
    assert.equal(res.json().error.code, 'ADMIN_EMAIL_NOT_ALLOWED')
  })

  it('o registro aparece para o administrador, com o e-mail de quem tentou', async () => {
    const [row] = await db.select().from(adminAccount).where(eq(adminAccount.email, boss))
    const res = await app.inject({ method: 'GET', url: '/v1/admin/access?outcome=attempts', headers: { authorization: `Bearer ${await tokenFor(row!.id)}` } })
    assert.equal(res.statusCode, 200, res.body)
    const { entries, deniedLastDay } = res.json().data as { entries: Array<{ email: string | null; outcome: string }>; deniedLastDay: number }
    assert.ok(entries.some((e) => e.email === stranger && e.outcome === 'login_denied'))
    assert.ok(entries.every((e) => ['login_denied', 'denied', 'not_found'].includes(e.outcome)))
    assert.ok(deniedLastDay >= 4)
  })

  it('quem martela a porta soma na mesma linha, sem encher o banco', async () => {
    const ua = `teste-${stamp}-martelo`
    for (let i = 0; i < 5; i++) await app.inject({ method: 'GET', url: '/v1/admin/sondagem', headers: { 'user-agent': ua } })
    let rows: Array<typeof adminAccessLog.$inferSelect> = []
    for (let i = 0; i < 50 && (rows.length === 0 || rows.reduce((n, r) => n + r.hits, 0) < 5); i++) {
      await new Promise((r) => setTimeout(r, 40))
      rows = await db.select().from(adminAccessLog).where(eq(adminAccessLog.userAgent, ua))
    }
    assert.equal(rows.length, 1, 'uma linha só')
    assert.equal(rows[0]!.hits, 5)
  })

  it('o desfecho de cada pedido', () => {
    assert.equal(outcomeOf('/v1/admin/auth/google', 200), 'login')
    assert.equal(outcomeOf('/v1/admin/auth/dev', 403), 'login_denied')
    assert.equal(outcomeOf('/v1/admin/overview', 429), 'denied')
    assert.equal(outcomeOf('/v1/admin/overview', 500), 'error')
    assert.equal(outcomeOf('/v1/admin/overview', 204), 'ok')
  })

  it('auditoria 23/12: entrada de desenvolvimento só do próprio computador, nunca por túnel', () => {
    assert.ok(fromThisMachine('127.0.0.1', { host: '127.0.0.1:3341' }))
    assert.ok(fromThisMachine('::1', { host: '[::1]:3341' }))
    assert.ok(fromThisMachine('127.0.0.1', { host: 'localhost:3341' }))
    assert.ok(!fromThisMachine('192.168.0.10', { host: '127.0.0.1:3341' }))
    assert.ok(!fromThisMachine('127.0.0.1', { host: 'abc123.ngrok-free.app' }))
    assert.ok(!fromThisMachine('127.0.0.1', { host: 'localhost:3341', 'x-forwarded-for': '203.0.113.9' }))
    assert.ok(!fromThisMachine('127.0.0.1', { host: '127.0.0.1', forwarded: 'for=203.0.113.9' }))
    assert.ok(!fromThisMachine('127.0.0.1', { host: 'localhost', via: '1.1 tunnel' }))
    assert.ok(!fromThisMachine('127.0.0.1', { host: 'localhost', 'cf-connecting-ip': '203.0.113.9' }))
    assert.ok(!fromThisMachine('127.0.0.1', {}))
  })
})
