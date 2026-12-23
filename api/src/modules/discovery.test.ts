/** Criar clube completo, a fila de livros, os ajustes e a busca de clubes com revisão. */
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { and, eq, inArray } from 'drizzle-orm'
import { closeConnection, db } from '../db/client.ts'
import { adminAccount, adminAudit, club, clubMember, contentReport, notification } from '../db/schema.ts'
import { DomainError } from '../lib/http.ts'
import { cleanupAccounts, grantCloud, makeAccount } from '../test/helpers.ts'
import {
  acceptInvite,
  clubDetail,
  createClub,
  createInvite,
  discoverClubs,
  joinListedClub,
  publicClub,
  removeMember,
  saveProfile,
  setUpcomingBooks,
  startNextBook,
  updateClubSettings,
  updateMyMembership,
} from './clubs.ts'
import { listClubs, reviewListing } from './moderation.ts'

const code = (c: string) => (e: unknown) => e instanceof DomainError && e.code === c
const clubs: string[] = []
const admins: string[] = []
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const BOOK = { title: 'Dom Casmurro', author: 'Machado de Assis', chapters: 20 }
const STAGES = [
  { firstChapter: 1, lastChapter: 10, dueOn: inDays(10) },
  { firstChapter: 11, lastChapter: 20, dueOn: inDays(24) },
]
const NEXT = [
  { title: 'Vidas secas', author: 'Graciliano Ramos' },
  { title: 'O cortiço', author: 'Aluísio Azevedo' },
]
// Nome único por execução: a busca enxerga os clubes de outras execuções no banco de testes.
const tag = Date.now().toString(36)

let admin: { id: string; ip: string }

async function person(name = 'Leitora', avatar = 1) {
  const id = await makeAccount()
  const p = await saveProfile(db, id, { displayName: name, avatar, adultConfirmed: true, rulesAccepted: true })
  return { id, publicId: p.publicId }
}

async function creator(input: Partial<Parameters<typeof createClub>[2]> = {}) {
  const o = await person('Marina', 3)
  await grantCloud(o.id)
  const { clubId } = await createClub(db, o.id, { name: `Quintas ${tag}`, joinPolicy: 'invite', book: BOOK, stages: STAGES, ...input })
  clubs.push(clubId)
  return { ...o, clubId }
}

before(async () => {
  const [a] = await db.insert(adminAccount).values({ email: `busca-${Date.now()}@pinha.test`, name: 'Revisão', role: 'admin' }).returning()
  admins.push(a!.id)
  admin = { id: a!.id, ip: '127.0.0.1' }
})

after(async () => {
  if (clubs.length) await db.delete(club).where(inArray(club.id, clubs))
  await cleanupAccounts()
  if (admins.length) {
    await db.delete(adminAudit).where(inArray(adminAudit.adminId, admins))
    await db.delete(contentReport).where(inArray(contentReport.resolvedBy, admins))
    await db.delete(adminAccount).where(inArray(adminAccount.id, admins))
  }
  await closeConnection()
})

describe('criar clube em 5 passos', () => {
  it('guarda a fila, os links sem rótulo e o pedido para a busca', async () => {
    const o = await creator({ joinPolicy: 'open', listed: true, upcoming: NEXT, links: [{ url: 'https://www.amazon.com.br/dp/X', partnership: true }] })
    const d = await clubDetail(db, o.id, o.clubId)
    assert.equal(d.listing, 'pending')
    assert.equal(d.joinPolicy, 'open')
    assert.deepEqual(d.upcoming.map((b) => b.title), ['Vidas secas', 'O cortiço'])
    assert.deepEqual(d.shelf, [])
    assert.equal(d.book!.links[0]!.store, 'Amazon')
    assert.equal(d.book!.links[0]!.label, 'Amazon')
  })

  it('link ruim ou fila longa demais: nada é criado', async () => {
    const o = await person('Bia', 2)
    await grantCloud(o.id)
    const base = { name: `Falha ${tag}`, joinPolicy: 'invite' as const, book: BOOK, stages: STAGES }
    await assert.rejects(createClub(db, o.id, { ...base, links: [{ url: 'https://bit.ly/x', partnership: false }] }), code('BOOK_LINK_SHORT'))
    const many = Array.from({ length: 11 }, (_, i) => ({ title: `Livro ${i}` }))
    await assert.rejects(createClub(db, o.id, { ...base, upcoming: many }), code('CLUB_BOOKS_INVALID'))
    await assert.rejects(createClub(db, o.id, { ...base, upcoming: [{ title: 'X', coverUrl: 'https://golpe.example/capa.jpg' }] }), code('CLUB_BOOKS_INVALID'))
    const owned = await db.select().from(clubMember).where(and(eq(clubMember.accountId, o.id), eq(clubMember.role, 'owner')))
    assert.equal(owned.length, 0)
  })
})

describe('fila de livros', () => {
  it('reordenar e começar o próximo: o atual vai para a estante e o capítulo recomeça', async () => {
    const o = await creator({ upcoming: NEXT })
    const { code: c } = await createInvite(db, o.id, o.clubId)
    const p = await person('Joana')
    await acceptInvite(db, p.id, c)
    await updateMyMembership(db, p.id, o.clubId, { progressChapter: 7 })
    await assert.rejects(setUpcomingBooks(db, p.id, o.clubId, []), code('CLUB_OWNER_ONLY'))
    await setUpcomingBooks(db, o.id, o.clubId, [NEXT[1]!, NEXT[0]!])
    assert.deepEqual((await clubDetail(db, o.id, o.clubId)).upcoming.map((b) => b.title), ['O cortiço', 'Vidas secas'])
    await assert.rejects(startNextBook(db, o.id, o.clubId, { chapters: 10, stages: [{ firstChapter: 1, lastChapter: 12, dueOn: inDays(5) }] }), code('CLUB_SCHEDULE_INVALID'))
    await startNextBook(db, o.id, o.clubId, { chapters: 23, stages: [{ firstChapter: 1, lastChapter: 23, dueOn: inDays(30) }] })
    const d = await clubDetail(db, p.id, o.clubId)
    assert.equal(d.book!.title, 'O cortiço')
    assert.equal(d.book!.chapters, 23)
    assert.equal(d.book!.stages.length, 1)
    assert.deepEqual(d.upcoming.map((b) => b.title), ['Vidas secas'])
    assert.deepEqual(d.shelf.map((b) => b.title), ['Dom Casmurro'])
    assert.equal(d.me.progressChapter, null)
    await startNextBook(db, o.id, o.clubId, { chapters: 13, stages: [{ firstChapter: 1, lastChapter: 13, dueOn: inDays(20) }] })
    await assert.rejects(startNextBook(db, o.id, o.clubId, { chapters: 5, stages: [{ firstChapter: 1, lastChapter: 5, dueOn: inDays(9) }] }), code('CLUB_NO_NEXT_BOOK'))
  })
})

describe('busca de clubes', () => {
  it('só aparece depois da revisão; procura por nome e por livro', async () => {
    const o = await creator({ name: `Leituras de Verão ${tag}`, joinPolicy: 'open', listed: true, upcoming: NEXT })
    const reader = await person('Rui')
    assert.equal((await discoverClubs(db, reader.id, { q: tag })).some((c) => c.id === o.clubId), false, 'apareceu antes da revisão')
    await assert.rejects(publicClub(db, reader.id, o.clubId), code('CLUB_NOT_FOUND'))
    assert.ok((await listClubs(db, { listing: 'pending' })).some((c) => c.id === o.clubId))
    await reviewListing(db, admin, o.clubId, { approve: true })
    await assert.rejects(reviewListing(db, admin, o.clubId, { approve: true }), code('LISTING_NOT_PENDING'))
    const found = (await discoverClubs(db, reader.id, { q: `Verão ${tag}` })).find((c) => c.id === o.clubId)
    assert.ok(found, 'não achou pelo nome')
    assert.equal(found.book!.title, 'Dom Casmurro')
    assert.deepEqual(found.upcoming.map((b) => b.title), ['Vidas secas', 'O cortiço'])
    assert.equal(found.owner!.displayName, 'Marina')
    assert.equal(found.membership, null)
    assert.ok(!('people' in found) && !('stages' in found), 'a busca mostrou quem participa ou a conversa')
    assert.ok((await discoverClubs(db, reader.id, { q: 'dom casmurro' })).some((c) => c.id === o.clubId), 'não achou pelo livro')
    assert.equal((await discoverClubs(db, reader.id, { q: tag, access: 'approval' })).some((c) => c.id === o.clubId), false)
    // Curinga do banco no texto da busca não lista tudo.
    assert.equal((await discoverClubs(db, reader.id, { q: '%' })).some((c) => c.id === o.clubId), false)
    assert.equal((await publicClub(db, reader.id, o.clubId)).name, `Leituras de Verão ${tag}`)
    const audit = await db.select().from(adminAudit).where(and(eq(adminAudit.adminId, admin.id), eq(adminAudit.target, o.clubId)))
    assert.deepEqual(audit.map((a) => a.action), ['club.listing.approve'])
    assert.equal((await db.select().from(notification).where(and(eq(notification.accountId, o.id), eq(notification.kind, 'club_listed')))).length, 1)
  })

  it('aberto entra na hora; com aprovação vira pedido; quem saiu pela moderação não volta', async () => {
    const open = await creator({ joinPolicy: 'open', listed: true })
    await reviewListing(db, admin, open.clubId, { approve: true })
    const r = await person('Rui')
    assert.equal((await joinListedClub(db, r.id, open.clubId)).membership, 'active')
    assert.equal((await joinListedClub(db, r.id, open.clubId)).membership, 'active', 'entrar de novo duplicou')
    await removeMember(db, open.id, open.clubId, r.publicId)
    await assert.rejects(joinListedClub(db, r.id, open.clubId), code('CLUB_NOT_FOUND'))
    assert.equal((await discoverClubs(db, r.id, { q: tag })).some((c) => c.id === open.clubId), false, 'quem foi tirado ainda vê o clube na busca')

    const closed = await creator({ joinPolicy: 'approval', listed: true })
    await reviewListing(db, admin, closed.clubId, { approve: true })
    const s = await person('Sol')
    assert.equal((await joinListedClub(db, s.id, closed.clubId)).membership, 'pending')
    await assert.rejects(clubDetail(db, s.id, closed.clubId), code('CLUB_NOT_FOUND'))
    assert.equal((await db.select().from(notification).where(and(eq(notification.accountId, closed.id), eq(notification.kind, 'join_request')))).length, 1)

    const hidden = await creator({ joinPolicy: 'open' })
    await assert.rejects(joinListedClub(db, s.id, hidden.clubId), code('CLUB_NOT_FOUND'))
  })

  it('recusar avisa o dono; mudar nome ou sobre volta para a revisão; desligar tira da busca', async () => {
    const o = await creator({ joinPolicy: 'invite', listed: true })
    const { code: c } = await createInvite(db, o.id, o.clubId)
    const p = await person('Joana')
    await acceptInvite(db, p.id, c)
    await reviewListing(db, admin, o.clubId, { approve: false, note: 'nome confuso' })
    assert.equal((await clubDetail(db, o.id, o.clubId)).listing, 'rejected')
    assert.equal((await db.select().from(notification).where(and(eq(notification.accountId, o.id), eq(notification.kind, 'club_listing_rejected')))).length, 1)
    assert.equal((await updateClubSettings(db, o.id, o.clubId, { listed: true })).listing, 'pending')
    await reviewListing(db, admin, o.clubId, { approve: true })
    assert.equal((await updateClubSettings(db, o.id, o.clubId, { joinPolicy: 'approval' })).listing, 'listed', 'mudar quem participa não precisa de revisão')
    assert.equal((await updateClubSettings(db, o.id, o.clubId, { about: 'Agora com outro texto.' })).listing, 'pending')
    await reviewListing(db, admin, o.clubId, { approve: true })
    assert.equal((await updateClubSettings(db, o.id, o.clubId, { name: `Outro nome ${tag}` })).listing, 'pending')
    assert.equal((await updateClubSettings(db, o.id, o.clubId, { listed: false })).listing, 'hidden')
    await assert.rejects(updateClubSettings(db, o.id, o.clubId, { name: 'Suporte Pinha' }), code('NAME_RESERVED'))
    await assert.rejects(updateClubSettings(db, p.id, o.clubId, { listed: true }), code('CLUB_OWNER_ONLY'))
  })
})
