/** Os e-mails da conta: quem recebe, uma vez só, e o descadastro que não aceita link forjado. */
import { after, before, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { eq, sql } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import { closeConnection, db } from '../db/client.ts'
import { account, accountNotice, blob, cloudFile, storeProduct, termsAcceptance } from '../db/schema.ts'
import { encrypt } from '../lib/crypto.ts'
import { replaceOutbound } from '../lib/outbound.ts'
import { createServer } from '../server.ts'
import { cleanupAccounts, grantCloud, makeAccount } from '../test/helpers.ts'
import { optOutOfOffers, readUnsubscribeToken, sendAccountNotices, sendAccountWelcome, unsubscribeToken } from './accountMail.ts'

type Sent = { to: string[]; subject: string; html: string; headers?: Record<string, string> }

let sent: Sent[] = []
let failing = false
let restore: typeof fetch
const blobs: string[] = []

const to = (address: string) => sent.filter((m) => m.to.includes(address))

/** Uma conta com e-mail próprio, para achar os envios dela no meio dos outros. */
async function person(acceptedTermsDaysAgo: number | null = 0): Promise<{ id: string; email: string }> {
  const id = await makeAccount()
  const email = `conta-${id.slice(0, 8)}@exemplo.test`
  await db.update(account).set({ emailEncrypted: encrypt(email) }).where(eq(account.id, id))
  if (acceptedTermsDaysAgo !== null) {
    await db.insert(termsAcceptance).values({ accountId: id, version: '2026-12-22', acceptedAt: new Date(Date.now() - acceptedTermsDaysAgo * 86_400_000) })
  }
  return { id, email }
}

/** Um livro na nuvem da conta, direto nas tabelas. */
async function storeBook(accountId: string) {
  const sha = randomUUID().replaceAll('-', '').padEnd(64, '0')
  blobs.push(sha)
  await db.insert(blob).values({ sha256: sha, sizeBytes: 10, storageKey: `test/${sha}` })
  await db.insert(cloudFile).values({ accountId, md5: sha.slice(0, 32), sha256: sha, sizeBytes: 10, format: 'pdf' })
}

before(async () => {
  restore = replaceOutbound((async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input))
    if (url.hostname !== 'api.resend.com') throw new Error(`destino inesperado: ${url.hostname}`)
    if (failing) return new Response('{}', { status: 500 })
    sent.push(JSON.parse(String(init!.body)))
    return Response.json({ id: 'mail' })
  }) as typeof fetch)
  await db
    .insert(storeProduct)
    .values({ store: 'web', productId: 'pinha_cloud_yearly', period: 'yearly', priceCents: 5990 })
    .onConflictDoUpdate({ target: [storeProduct.store, storeProduct.productId], set: { active: true } })
})

beforeEach(() => {
  sent = []
  failing = false
})

after(async () => {
  replaceOutbound(restore)
  await cleanupAccounts()
  for (const sha of blobs) await db.delete(blob).where(eq(blob.sha256, sha))
  await closeConnection()
})

describe('link de descadastro', () => {
  it('abre a conta certa e recusa qualquer pedaço trocado', () => {
    const id = randomUUID()
    const token = unsubscribeToken(id)
    assert.equal(readUnsubscribeToken(token), id)
    const [, mac] = token.split('.')
    assert.equal(readUnsubscribeToken(`${randomUUID()}.${mac}`), null, 'assinatura de outra conta')
    assert.equal(readUnsubscribeToken(`${id}.${mac!.slice(0, -1)}${mac!.endsWith('A') ? 'B' : 'A'}`), null, 'assinatura mexida')
    assert.equal(readUnsubscribeToken(id), null, 'sem assinatura')
    assert.equal(readUnsubscribeToken(`não-é-id.${mac}`), null)
    assert.equal(readUnsubscribeToken(''), null)
  })
})

describe('boas-vindas da conta', () => {
  it('sai uma vez só, com a oferta e o descadastro de um clique', async () => {
    const { id, email } = await person()
    assert.equal(await sendAccountWelcome(db, id), true)
    assert.equal(await sendAccountWelcome(db, id), false)
    const [mail] = to(email)
    assert.equal(to(email).length, 1)
    assert.equal(mail!.subject, 'Que bom ter você no Pinha Book')
    assert.match(mail!.html, /R\$ 59,90 por ano/)
    assert.equal(mail!.headers?.['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click')
    assert.ok(mail!.headers?.['List-Unsubscribe']?.includes(`t=${unsubscribeToken(id)}`))
    assert.ok(mail!.html.includes(unsubscribeToken(id)))
  })

  it('quem saiu das ofertas recebe as boas-vindas sem oferta e sem cabeçalho de lista', async () => {
    const { id, email } = await person()
    await optOutOfOffers(db, id)
    await sendAccountWelcome(db, id)
    const [mail] = to(email)
    assert.doesNotMatch(mail!.html, /Pinha Cloud|Descadastrar/)
    assert.equal(mail!.headers, undefined)
  })

  it('sem e-mail na conta, nada sai e nada fica marcado', async () => {
    const id = await makeAccount()
    assert.equal(await sendAccountWelcome(db, id), false)
    assert.equal((await db.select().from(accountNotice).where(eq(accountNotice.accountId, id))).length, 0)
  })

  it('envio que falha não fica marcado, e o laço manda depois; aceite antigo não recebe', async () => {
    const recent = await person(0)
    const old = await person(3)
    const never = await person(null)
    failing = true
    assert.equal(await sendAccountWelcome(db, recent.id), false)
    assert.equal((await db.select().from(accountNotice).where(eq(accountNotice.accountId, recent.id))).length, 0)

    failing = false
    await sendAccountNotices(db)
    assert.equal(to(recent.email).length, 1)
    assert.equal(to(old.email).length, 0, 'conta antiga não ganha boas-vindas de repente')
    assert.equal(to(never.email).length, 0, 'sem aceite dos termos, a conta ainda não está pronta')
    await sendAccountNotices(db)
    assert.equal(to(recent.email).length, 1)
  })
})

describe('livros perto de sair da nuvem', () => {
  it('avisa uma vez nos últimos 7 dias, e só quem tem livro na nuvem', async () => {
    const leaving = await person(30)
    await grantCloud(leaving.id, 85) // a leitura de 90 dias acaba em 5
    await storeBook(leaving.id)

    const early = await person(30)
    await grantCloud(early.id, 60) // acaba em 30 dias: ainda não
    await storeBook(early.id)

    const subscribed = await person(30)
    await grantCloud(subscribed.id)
    await storeBook(subscribed.id)

    const noBooks = await person(30)
    await grantCloud(noBooks.id, 85)

    await sendAccountNotices(db)
    const [mail] = to(leaving.email)
    assert.equal(to(leaving.email).length, 1)
    assert.match(mail!.subject, /^Seus livros saem da nuvem em /)
    assert.match(mail!.html, /Faltam 5 dias/)
    assert.equal(mail!.headers, undefined, 'aviso de serviço não tem descadastro')
    for (const other of [early, subscribed, noBooks]) assert.equal(to(other.email).length, 0)

    await sendAccountNotices(db)
    assert.equal(to(leaving.email).length, 1)
  })
})

describe('rota de descadastro', () => {
  let app: FastifyInstance
  before(async () => {
    app = await createServer()
    await app.ready()
  })
  after(() => app.close())

  const optedOut = async (id: string) => (await db.select({ at: account.offersOptedOutAt }).from(account).where(eq(account.id, id)))[0]!.at

  it('abrir o link só mostra o botão; o POST (ou o um clique do Gmail) descadastra', async () => {
    const { id } = await person()
    const url = `/v1/mail/unsubscribe?t=${unsubscribeToken(id)}`

    const page = await app.inject({ method: 'GET', url })
    assert.equal(page.statusCode, 200)
    assert.match(page.headers['content-type'] as string, /text\/html/)
    assert.match(page.body, /<form method="post"/)
    assert.equal(await optedOut(id), null, 'abrir o link não descadastra')

    const done = await app.inject({
      method: 'POST',
      url,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: 'List-Unsubscribe=One-Click',
    })
    assert.equal(done.statusCode, 200)
    assert.match(done.body, /Pronto/)
    const first = await optedOut(id)
    assert.ok(first instanceof Date)

    await app.inject({ method: 'POST', url })
    assert.deepEqual(await optedOut(id), first, 'repetir não muda a data')
  })

  it('link forjado ou cortado não descadastra ninguém', async () => {
    const { id } = await person()
    const [, mac] = unsubscribeToken(id).split('.')
    const other = await person()
    for (const t of [`${other.id}.${mac}`, id, '', 'x'.repeat(300)]) {
      const res = await app.inject({ method: 'POST', url: `/v1/mail/unsubscribe?t=${encodeURIComponent(t)}` })
      assert.equal(res.statusCode, 400, t)
    }
    assert.equal((await app.inject({ method: 'GET', url: '/v1/mail/unsubscribe' })).statusCode, 400)
    assert.equal(await optedOut(id), null)
    assert.equal(await optedOut(other.id), null)
    // A conta excluída depois do e-mail: o link vale, só não acha ninguém.
    const gone = randomUUID()
    assert.equal((await app.inject({ method: 'POST', url: `/v1/mail/unsubscribe?t=${unsubscribeToken(gone)}` })).statusCode, 200)
    assert.equal((await db.execute(sql`select 1 from account where id = ${gone}`)).length, 0)
  })
})
