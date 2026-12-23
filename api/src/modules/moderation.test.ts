/** Moderação no backoffice e as rotas dos clubes, de ponta a ponta. */
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { and, eq, inArray } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import { closeConnection, db } from '../db/client.ts'
import { adminAccount, adminAudit, club, clubMember, contentReport, notification } from '../db/schema.ts'
import { DomainError } from '../lib/http.ts'
import { createServer } from '../server.ts'
import { cleanupAccounts, device, googleToken, grantCloud, installProviderKeys, makeAccount, trackAccount } from '../test/helpers.ts'
import { acceptInvite, clubDetail, createClub, createInvite, reportLink, saveProfile, setBookLinks } from './clubs.ts'
import { createPost, listPosts, reportPost } from './conversation.ts'
import { clubForAdmin, listClubs, listReports, reportDetail, resolveReport, setClubSuspended } from './moderation.ts'

const code = (c: string) => (e: unknown) => e instanceof DomainError && e.code === c
const clubs: string[] = []
const admins: string[] = []
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const BOOK = { title: 'O alienista', author: 'Machado de Assis', chapters: 13 }
const STAGES = [{ firstChapter: 1, lastChapter: 13, dueOn: inDays(20) }]

let app: FastifyInstance
let admin: { id: string; ip: string }

async function person(name: string, avatar = 1) {
  const id = await makeAccount()
  const p = await saveProfile(db, id, { displayName: name, avatar, adultConfirmed: true, rulesAccepted: true })
  return { id, publicId: p.publicId }
}

/**
 * O banco dos testes é o mesmo dos testes de ponta a ponta, e as denúncias
 * deles se acumulam. A fila mostra as 200 de prazo mais curto: com prazo
 * vencido, as deste teste vêm na frente, não importa quantas existam.
 */
async function toFront(reportId: string) {
  await db.update(contentReport).set({ dueAt: new Date(Date.now() - 86_400_000) }).where(eq(contentReport.id, reportId))
}

/** Um clube com dono, uma participante, uma mensagem dela e a denúncia do dono. */
async function scene() {
  const o = await person('Marina', 3)
  await grantCloud(o.id)
  const { clubId } = await createClub(db, o.id, { name: 'Sala de Estar', joinPolicy: 'invite', book: BOOK, stages: STAGES })
  clubs.push(clubId)
  const d = await person('Duda', 4)
  await acceptInvite(db, d.id, (await createInvite(db, o.id, clubId)).code)
  const stageId = (await clubDetail(db, o.id, clubId)).book!.stages[0]!.id
  const post = await createPost(db, d.id, clubId, stageId, { body: 'Uma mensagem fora do tom.' })
  const report = await reportPost(db, o.id, clubId, post.id, { reason: 'offense' })
  await toFront(report.id)
  return { owner: o, duda: d, clubId, stageId, postId: post.id, reportId: report.id }
}

before(async () => {
  await installProviderKeys()
  app = await createServer()
  const [a] = await db.insert(adminAccount).values({ email: `mod-${Date.now()}@pinha.test`, name: 'Moderação', role: 'admin' }).returning()
  admins.push(a!.id)
  admin = { id: a!.id, ip: '127.0.0.1' }
})

after(async () => {
  await app.close()
  if (clubs.length) await db.delete(contentReport).where(inArray(contentReport.clubId, clubs))
  if (clubs.length) await db.delete(club).where(inArray(club.id, clubs))
  await cleanupAccounts()
  if (admins.length) {
    await db.delete(adminAudit).where(inArray(adminAudit.adminId, admins))
    const { contentReport } = await import('../db/schema.ts')
    await db.delete(contentReport).where(inArray(contentReport.resolvedBy, admins))
    await db.delete(adminAccount).where(inArray(adminAccount.id, admins))
  }
  await closeConnection()
})

describe('moderação', () => {
  it('a fila não mostra texto; abrir o detalhe deixa rastro', async () => {
    const s = await scene()
    const open = await listReports(db, { status: 'open' })
    const row = open.find((r) => r.id === s.reportId)!
    assert.equal(row.reason, 'offense')
    assert.ok(!JSON.stringify(open).includes('fora do tom'), 'a lista mostrou o texto da mensagem')
    assert.ok(!JSON.stringify(open).includes('Duda'), 'a lista mostrou o nome público')
    const detail = await reportDetail(db, admin, s.reportId)
    assert.equal(detail.post!.body, 'Uma mensagem fora do tom.')
    const trail = await db.select().from(adminAudit).where(and(eq(adminAudit.adminId, admin.id), eq(adminAudit.target, s.reportId)))
    assert.deepEqual(trail.map((t) => t.action), ['report.view'])
  })

  it('ocultar: a mensagem some da conversa, quem denunciou é avisado, e fica o rastro', async () => {
    const s = await scene()
    await resolveReport(db, admin, s.reportId, { action: 'hide_post' })
    const posts = await listPosts(db, s.owner.id, s.clubId, s.stageId)
    const hidden = posts.posts.find((p) => p.id === s.postId)!
    assert.equal(hidden.body, null)
    assert.equal(hidden.hidden, true)
    assert.equal((await db.select().from(notification).where(and(eq(notification.accountId, s.owner.id), eq(notification.kind, 'report_answered')))).length, 1)
    const trail = await db.select().from(adminAudit).where(and(eq(adminAudit.target, s.reportId), eq(adminAudit.action, 'report.resolve')))
    assert.equal(trail.length, 1)
    await assert.rejects(resolveReport(db, admin, s.reportId, { action: 'dismiss' }), code('REPORT_CLOSED'))
  })

  it('tirar do clube: a pessoa sai e para de escrever; o dono não sai por denúncia', async () => {
    const s = await scene()
    await resolveReport(db, admin, s.reportId, { action: 'remove_member' })
    const [m] = await db.select().from(clubMember).where(and(eq(clubMember.clubId, s.clubId), eq(clubMember.accountId, s.duda.id)))
    assert.equal(m!.status, 'removed')
    await assert.rejects(createPost(db, s.duda.id, s.clubId, s.stageId, { body: 'voltei' }), code('CLUB_NOT_FOUND'))

    const t = await scene()
    const ownPost = await createPost(db, t.owner.id, t.clubId, t.stageId, { body: 'Mensagem do dono.' })
    const r = await reportPost(db, t.duda.id, t.clubId, ownPost.id, { reason: 'offense' })
    await assert.rejects(resolveReport(db, admin, r.id, { action: 'remove_member' }), code('REPORT_OWNER'))
  })

  it('a lista de clubes mostra o dono por pseudônimo e as denúncias abertas', async () => {
    const s = await scene()
    const row = (await listClubs(db)).find((c) => c.id === s.clubId)!
    assert.equal(row.members, 2)
    assert.equal(row.openReports, 1)
    assert.match(row.owner!, /^T-/)
  })
})

describe('denúncia de link de compra', () => {
  const LINK = 'https://loja-falsa.example.com/pagar'

  it('quem participa denuncia; responde quem criou; a decisão tira o link e ele não volta', async () => {
    const s = await scene()
    await setBookLinks(db, s.owner.id, s.clubId, [{ label: 'Loja do autor', url: LINK, partnership: true }])
    const linkId = (await clubDetail(db, s.duda.id, s.clubId)).book!.links[0]!.id
    await assert.rejects(reportLink(db, s.owner.id, s.clubId, linkId, { reason: 'scam' }), code('REPORT_OWN_LINK'))
    const first = await reportLink(db, s.duda.id, s.clubId, linkId, { reason: 'scam', note: 'pede senha do banco' })
    await toFront(first.id)
    assert.equal((await reportLink(db, s.duda.id, s.clubId, linkId, { reason: 'scam' })).id, first.id, 'denunciar de novo duplicou')
    const [row] = await db.select().from(contentReport).where(eq(contentReport.id, first.id))
    assert.equal(row!.reportedId, s.owner.id)

    // O dono salva os links de novo (o id muda): outra pessoa denuncia o mesmo endereço.
    await setBookLinks(db, s.owner.id, s.clubId, [{ label: 'Loja do autor', url: LINK, partnership: true }])
    const bia = await person('Bia', 2)
    await acceptInvite(db, bia.id, (await createInvite(db, s.owner.id, s.clubId)).code)
    const newId = (await clubDetail(db, bia.id, s.clubId)).book!.links[0]!.id
    assert.notEqual(newId, linkId)
    const second = await reportLink(db, bia.id, s.clubId, newId, { reason: 'scam' })

    const queue = await listReports(db, { status: 'open' })
    assert.equal(queue.find((r) => r.id === first.id)!.target, 'link')
    const detail = await reportDetail(db, admin, first.id)
    assert.deepEqual(detail.link, { url: LINK, label: 'Loja do autor', online: true })
    await assert.rejects(resolveReport(db, admin, first.id, { action: 'hide_post' }), code('REPORT_ACTION_INVALID'))
    await assert.rejects(resolveReport(db, admin, first.id, { action: 'remove_member' }), code('REPORT_ACTION_INVALID'))

    await resolveReport(db, admin, first.id, { action: 'remove_link' })
    assert.equal((await clubDetail(db, s.duda.id, s.clubId)).book!.links.length, 0)
    const closed = await db.select().from(contentReport).where(inArray(contentReport.id, [first.id, second.id]))
    assert.deepEqual(closed.map((r) => r.status), ['resolved', 'resolved'], 'a denúncia do mesmo endereço ficou aberta')
    assert.equal((await db.select().from(notification).where(and(eq(notification.accountId, bia.id), eq(notification.kind, 'report_answered')))).length, 1)
    assert.equal((await reportDetail(db, admin, first.id)).link!.online, false)

    await assert.rejects(setBookLinks(db, s.owner.id, s.clubId, [{ label: 'De novo', url: LINK, partnership: false }]), code('BOOK_LINK_REMOVED'))
    await setBookLinks(db, s.owner.id, s.clubId, [{ label: 'Outra loja', url: 'https://outra-loja.example.com/livro', partnership: false }])
    await assert.rejects(reportLink(db, s.duda.id, s.clubId, linkId, { reason: 'spam' }), code('BOOK_LINK_NOT_FOUND'))
  })

  it('avisar o dono também tira o link; denúncia de mensagem não aceita tirar link', async () => {
    const s = await scene()
    await setBookLinks(db, s.owner.id, s.clubId, [{ label: 'Loja', url: LINK, partnership: false }])
    const linkId = (await clubDetail(db, s.duda.id, s.clubId)).book!.links[0]!.id
    const r = await reportLink(db, s.duda.id, s.clubId, linkId, { reason: 'inappropriate' })
    await resolveReport(db, admin, r.id, { action: 'warn' })
    assert.equal((await clubDetail(db, s.owner.id, s.clubId)).book!.links.length, 0)
    assert.equal((await db.select().from(notification).where(and(eq(notification.accountId, s.owner.id), eq(notification.kind, 'moderation_warning')))).length, 1)
    await assert.rejects(resolveReport(db, admin, s.reportId, { action: 'remove_link' }), code('REPORT_ACTION_INVALID'))
  })

  it('quem não participa não denuncia link de clube alheio', async () => {
    const s = await scene()
    await setBookLinks(db, s.owner.id, s.clubId, [{ label: 'Loja', url: LINK, partnership: false }])
    const linkId = (await clubDetail(db, s.duda.id, s.clubId)).book!.links[0]!.id
    const outsider = await person('Rui')
    await assert.rejects(reportLink(db, outsider.id, s.clubId, linkId, { reason: 'scam' }), code('CLUB_NOT_FOUND'))
    // Link de outro clube, com o id de um clube onde a pessoa está: não encontrado.
    const other = await scene()
    await assert.rejects(reportLink(db, other.duda.id, other.clubId, linkId, { reason: 'scam' }), code('BOOK_LINK_NOT_FOUND'))
  })
})

describe('clube no backoffice', () => {
  it('mostra o clube e a atividade por pseudônimo, sem mensagem nem nome público, e deixa rastro', async () => {
    const s = await scene()
    const c = await clubForAdmin(db, admin, s.clubId)
    assert.equal(c.name, 'Sala de Estar')
    assert.equal(c.members, 2)
    assert.equal(c.book!.title, 'O alienista')
    assert.equal(c.openReports, 1)
    assert.match(c.owner ?? '', /^[LT]-/, 'o dono aparece por pseudônimo')
    assert.ok(c.activity.some((a) => a.kind === 'report_received'))
    assert.ok(c.activity.some((a) => a.kind === 'member_joined' && /^[LT]-/.test(a.who ?? '')))
    const text = JSON.stringify(c)
    assert.ok(!text.includes('fora do tom'), 'o detalhe do clube mostrou uma mensagem')
    assert.ok(!text.includes('Duda') && !text.includes('Marina'), 'o detalhe do clube mostrou um nome público')
    const trail = await db.select().from(adminAudit).where(and(eq(adminAudit.adminId, admin.id), eq(adminAudit.action, 'club.view')))
    assert.ok(trail.some((t) => t.target === s.clubId))
  })
})

describe('suspensão', () => {
  it('reativar só desfaz a suspensão, e clube de dono sem assinatura volta a só leitura', async () => {
    const s = await scene()
    await assert.rejects(setClubSuspended(db, admin, s.clubId, false, 'sem suspensão'), code('CLUB_NOT_SUSPENDED'))
    await setClubSuspended(db, admin, s.clubId, true, 'teste')
    await db.update(club).set({ ownerLapsedAt: new Date(Date.now() - 40 * 86_400_000) }).where(eq(club.id, s.clubId))
    await setClubSuspended(db, admin, s.clubId, false, 'teste')
    const [c] = await db.select().from(club).where(eq(club.id, s.clubId))
    assert.equal(c!.status, 'read_only')
  })
})

describe('rotas', () => {
  const auth = (t: string) => ({ authorization: `Bearer ${t}` })
  async function login(sub: string) {
    const res = await app.inject({ method: 'POST', url: '/v1/auth/google', payload: { idToken: await googleToken({ sub }), device: device(sub.slice(-4)) } })
    assert.equal(res.statusCode, 200, res.body)
    trackAccount(res.json().data.account.id)
    return res.json().data as { accessToken: string; account: { id: string } }
  }

  it('sem entrar, nada de clube; com conta, o caminho inteiro funciona', async () => {
    assert.equal((await app.inject({ method: 'GET', url: '/v1/clubs' })).statusCode, 401)
    const o = await login(`club-owner-${Date.now()}`)
    await grantCloud(o.account.id)
    const put = (url: string, payload: object, t = o.accessToken) => app.inject({ method: 'PUT', url, headers: auth(t), payload })
    const post = (url: string, payload: object, t = o.accessToken) => app.inject({ method: 'POST', url, headers: auth(t), payload })
    assert.equal((await put('/v1/clubs/profile', { displayName: 'Marina', avatar: 3, adultConfirmed: true, rulesAccepted: true })).statusCode, 200)
    const created = await post('/v1/clubs', { name: 'Clube das Quintas', joinPolicy: 'invite', book: BOOK, stages: STAGES })
    assert.equal(created.statusCode, 200, created.body)
    const clubId = created.json().data.clubId
    clubs.push(clubId)
    const invite = (await post(`/v1/clubs/${clubId}/invites`, {})).json().data.code

    const r = await login(`club-reader-${Date.now()}`)
    assert.equal((await app.inject({ method: 'GET', url: `/v1/clubs/invites/${invite}`, headers: auth(r.accessToken) })).json().data.name, 'Clube das Quintas')
    assert.equal((await post(`/v1/clubs/invites/${invite}/accept`, {}, r.accessToken)).json().error.code, 'PROFILE_REQUIRED')
    await put('/v1/clubs/profile', { displayName: 'Ana', avatar: 1, adultConfirmed: true, rulesAccepted: true }, r.accessToken)
    assert.equal((await post(`/v1/clubs/invites/${invite}/accept`, {}, r.accessToken)).json().data.membership, 'active')
    const detail = (await app.inject({ method: 'GET', url: `/v1/clubs/${clubId}`, headers: auth(r.accessToken) })).json().data
    const stageId = detail.book.stages[0].id
    const sent = await post(`/v1/clubs/${clubId}/stages/${stageId}/posts`, { body: 'Que começo!' }, r.accessToken)
    assert.equal(sent.statusCode, 200, sent.body)
    assert.equal((await post('/v1/push-tokens', { token: `t-${'y'.repeat(30)}`, platform: 'android', locale: 'pt' }, r.accessToken)).statusCode, 204)
    // Perfil errado volta com o código estável, para o app traduzir.
    assert.equal((await put('/v1/clubs/profile', { displayName: 'A', avatar: 1, adultConfirmed: true, rulesAccepted: true }, r.accessToken)).json().error.code, 'PROFILE_NAME_INVALID')
  })

  it('a moderação é só de quem é admin no backoffice', async () => {
    const appUser = await login(`club-nosy-${Date.now()}`)
    assert.equal((await app.inject({ method: 'GET', url: '/v1/admin/reports', headers: auth(appUser.accessToken) })).statusCode, 401)
    const [analyst] = await db.insert(adminAccount).values({ email: `analyst-${Date.now()}@pinha.test`, name: 'Analista', role: 'analyst' }).returning()
    admins.push(analyst!.id)
    const signed = await app.inject({ method: 'POST', url: '/v1/admin/auth/google', payload: { idToken: await googleToken({ sub: `a-${Date.now()}`, email: analyst!.email, email_verified: true }, { aud: 'test-backoffice.apps.googleusercontent.com' }) } })
    assert.equal(signed.statusCode, 200, signed.body)
    const t = signed.json().data.token
    assert.equal((await app.inject({ method: 'GET', url: '/v1/admin/reports', headers: auth(t) })).statusCode, 403)
    assert.equal((await app.inject({ method: 'GET', url: '/v1/admin/clubs', headers: auth(t) })).statusCode, 403)
  })
})

