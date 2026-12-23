/** Clubes de leitura: quem entra, quem vê, quem escreve, e o que nunca vaza. */
import { after, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { and, eq, inArray } from 'drizzle-orm'
import { closeConnection, db } from '../db/client.ts'
import { club, clubBookLink, clubInvite, clubLinkClick, clubMeeting, clubMember, clubPost, contentReport, notification, notificationPreference, pushToken } from '../db/schema.ts'
import { DomainError } from '../lib/http.ts'
import { localDay } from '../lib/localDay.ts'
import { cleanupAccounts, deleteAccountRow, grantCloud, makeAccount } from '../test/helpers.ts'
import { deleteAccount } from './account.ts'
import {
  acceptInvite,
  approveMember,
  checkClubOwners,
  clubDetail,
  countLinkClick,
  createClub,
  createInvite,
  listInvites,
  listMembers,
  leaveClub,
  listMyClubs,
  previewInvite,
  removeMember,
  revokeInvite,
  saveProfile,
  setBookLinks,
  updateMyMembership,
} from './clubs.ts'
import { blockPerson, createPost, deleteOwnPost, listPosts, reportPost, toggleReaction } from './conversation.ts'
import { closeRoom, createMeeting, meetingDetail, openRoom, roomUrl, rsvp } from './meetings.ts'
import { MAX_PUSH_TOKENS, registerPushToken, setPreferences } from './notifications.ts'

const code = (c: string) => (e: unknown) => e instanceof DomainError && e.code === c
const clubs: string[] = []
const DAY = 86_400_000
const inDays = (n: number) => new Date(Date.now() + n * DAY).toISOString().slice(0, 10)

const BOOK = { title: 'Dom Casmurro', author: 'Machado de Assis', chapters: 20, coverUrl: 'https://covers.openlibrary.org/b/id/15156099-L.jpg' }
const STAGES = [
  { firstChapter: 1, lastChapter: 4, dueOn: inDays(-3) },
  { firstChapter: 5, lastChapter: 8, dueOn: inDays(10) },
  { firstChapter: 9, lastChapter: 20, dueOn: inDays(30) },
]

async function person(name = 'Leitora', avatar = 1) {
  const id = await makeAccount()
  const profile = await saveProfile(db, id, { displayName: name, avatar, adultConfirmed: true, rulesAccepted: true })
  return { id, publicId: profile.publicId }
}

async function owner(joinPolicy: 'invite' | 'approval' = 'invite') {
  const o = await person('Marina', 3)
  await grantCloud(o.id)
  const { clubId } = await createClub(db, o.id, { name: 'Clube das Quintas', joinPolicy, book: BOOK, stages: STAGES })
  clubs.push(clubId)
  return { ...o, clubId }
}

async function joined(clubId: string, ownerId: string, name = 'Joana') {
  const p = await person(name, 1)
  const { code: c } = await createInvite(db, ownerId, clubId)
  await acceptInvite(db, p.id, c)
  return p
}

async function stages(clubId: string, accountId: string) {
  return (await clubDetail(db, accountId, clubId)).book!.stages
}

after(async () => {
  if (clubs.length) await db.delete(club).where(inArray(club.id, clubs))
  await cleanupAccounts()
  await closeConnection()
})

describe('perfil e criação', () => {
  it('perfil pede maioridade, regras e um nome sem link', async () => {
    const id = await makeAccount()
    await assert.rejects(saveProfile(db, id, { displayName: 'Ana', avatar: 1, adultConfirmed: false, rulesAccepted: true }), code('CLUBS_ADULTS_ONLY'))
    await assert.rejects(saveProfile(db, id, { displayName: 'Ana', avatar: 1, adultConfirmed: true, rulesAccepted: false }), code('CLUB_RULES_REQUIRED'))
    await assert.rejects(saveProfile(db, id, { displayName: 'www.ana.com', avatar: 1, adultConfirmed: true, rulesAccepted: true }), code('PROFILE_NAME_INVALID'))
    await assert.rejects(saveProfile(db, id, { displayName: 'Ana', avatar: 9, adultConfirmed: true, rulesAccepted: true }), code('PROFILE_AVATAR_INVALID'))
  })

  it('só assinante da Pinha Cloud cria clube; participar é grátis', async () => {
    const free = await person('Sem nuvem')
    await assert.rejects(createClub(db, free.id, { name: 'Meu clube', joinPolicy: 'invite', book: BOOK, stages: STAGES }), code('CLUB_CREATE_REQUIRES_CLOUD'))
    const o = await owner()
    const reader = await joined(o.clubId, o.id)
    assert.equal((await listMyClubs(db, reader.id))[0]!.membership, 'active')
  })

  it('cronograma sem buraco, em ordem e dentro do livro; capa só da busca de livros', async () => {
    const o = await person('Dona')
    await grantCloud(o.id)
    const bad = (stages: typeof STAGES, book = BOOK) => createClub(db, o.id, { name: 'Clube torto', joinPolicy: 'invite', book, stages })
    await assert.rejects(bad([{ firstChapter: 1, lastChapter: 4, dueOn: inDays(1) }, { firstChapter: 6, lastChapter: 8, dueOn: inDays(2) }]), code('CLUB_SCHEDULE_INVALID'))
    await assert.rejects(bad([{ firstChapter: 1, lastChapter: 4, dueOn: inDays(5) }, { firstChapter: 5, lastChapter: 8, dueOn: inDays(2) }]), code('CLUB_SCHEDULE_INVALID'))
    await assert.rejects(bad([{ firstChapter: 1, lastChapter: 40, dueOn: inDays(5) }]), code('CLUB_SCHEDULE_INVALID'))
    await assert.rejects(bad(STAGES, { ...BOOK, coverUrl: 'https://evil.example.com/x.jpg' }), code('CLUB_SCHEDULE_INVALID'))
  })
})

describe('quem vê o clube', () => {
  it('para quem não participa, o clube não existe', async () => {
    const o = await owner()
    const stranger = await person('Curiosa')
    const [s] = await stages(o.clubId, o.id)
    await assert.rejects(clubDetail(db, stranger.id, o.clubId), code('CLUB_NOT_FOUND'))
    await assert.rejects(listPosts(db, stranger.id, o.clubId, s!.id), code('CLUB_NOT_FOUND'))
    await assert.rejects(createPost(db, stranger.id, o.clubId, s!.id, { body: 'oi' }), code('CLUB_NOT_FOUND'))
    await assert.rejects(listMembers(db, stranger.id, o.clubId), code('CLUB_NOT_FOUND'))
  })

  it('ninguém vê o id da conta de outra pessoa, e o progresso só de quem quis mostrar', async () => {
    const o = await owner()
    const a = await joined(o.clubId, o.id, 'Ana')
    await updateMyMembership(db, a.id, o.clubId, { progressChapter: 6 })
    const list = await listMembers(db, o.id, o.clubId)
    assert.ok(!JSON.stringify(list).includes(a.id), 'id da conta vazou')
    assert.equal(list.find((m) => m.publicId === a.publicId)!.progressChapter, null)
    await updateMyMembership(db, a.id, o.clubId, { shareProgress: true })
    assert.equal((await listMembers(db, o.id, o.clubId)).find((m) => m.publicId === a.publicId)!.progressChapter, 6)
  })
})

describe('convites e entrada', () => {
  it('convite vencido, revogado ou esgotado não vale, e não diz qual', async () => {
    const o = await owner()
    const { code: c } = await createInvite(db, o.id, o.clubId, { maxUses: 1 })
    assert.equal((await previewInvite(db, c)).name, 'Clube das Quintas')
    await acceptInvite(db, (await person('Primeira')).id, c)
    await assert.rejects(acceptInvite(db, (await person('Segunda')).id, c), code('INVITE_INVALID'))
    const { code: old } = await createInvite(db, o.id, o.clubId)
    await db.update(clubInvite).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(clubInvite.clubId, o.clubId))
    await assert.rejects(previewInvite(db, old), code('INVITE_INVALID'))
    await assert.rejects(acceptInvite(db, (await person('Terceira')).id, 'codigo-inventado-123'), code('INVITE_INVALID'))
  })

  it('participante não convida; quem foi tirado não volta por convite', async () => {
    const o = await owner()
    const a = await joined(o.clubId, o.id, 'Ana')
    await assert.rejects(createInvite(db, a.id, o.clubId), code('CLUB_MANAGER_ONLY'))
    await removeMember(db, o.id, o.clubId, a.publicId)
    const { code: c } = await createInvite(db, o.id, o.clubId)
    await assert.rejects(acceptInvite(db, a.id, c), code('INVITE_INVALID'))
    await assert.rejects(clubDetail(db, a.id, o.clubId), code('CLUB_NOT_FOUND'))
  })

  it('com aprovação: espera, avisa quem cuida, e entra quando aprovam', async () => {
    const o = await owner('approval')
    const p = await person('Duda')
    const { code: c } = await createInvite(db, o.id, o.clubId)
    assert.equal((await acceptInvite(db, p.id, c)).membership, 'pending')
    await assert.rejects(clubDetail(db, p.id, o.clubId), code('CLUB_NOT_FOUND'))
    const asked = await db.select().from(notification).where(and(eq(notification.accountId, o.id), eq(notification.kind, 'join_request')))
    assert.equal(asked.length, 1)
    await approveMember(db, o.id, o.clubId, p.publicId)
    assert.equal((await clubDetail(db, p.id, o.clubId)).me.role, 'member')
  })

  it('clube cheio: quem chega vai para a lista de espera, sem cobrar nada', async () => {
    const o = await owner()
    await db.update(club).set({ memberLimit: 2 }).where(eq(club.id, o.clubId))
    await joined(o.clubId, o.id, 'Ana')
    const late = await person('Bia')
    const { code: c } = await createInvite(db, o.id, o.clubId)
    assert.equal((await acceptInvite(db, late.id, c)).membership, 'waitlisted')
    await assert.rejects(approveMember(db, o.id, o.clubId, late.publicId), code('CLUB_FULL'))
  })
})

describe('conversa', () => {
  it('etapa à frente fica fechada até a pessoa chegar lá, ou pedir para ver', async () => {
    const o = await owner()
    const a = await joined(o.clubId, o.id)
    const [, second] = await stages(o.clubId, o.id)
    await createPost(db, o.id, o.clubId, second!.id, { body: 'O que acharam dos olhos de ressaca?' })
    const closed = await listPosts(db, a.id, o.clubId, second!.id)
    assert.equal(closed.locked, true)
    assert.equal(closed.posts.length, 0)
    assert.equal(closed.total, 1)
    assert.equal((await listPosts(db, a.id, o.clubId, second!.id, { reveal: true })).posts.length, 1)
    await updateMyMembership(db, a.id, o.clubId, { progressChapter: 6 })
    assert.equal((await listPosts(db, a.id, o.clubId, second!.id)).locked, false)
  })

  it('participante não manda link; quem cuida do clube pode', async () => {
    const o = await owner()
    const a = await joined(o.clubId, o.id)
    const [first] = await stages(o.clubId, o.id)
    await assert.rejects(createPost(db, a.id, o.clubId, first!.id, { body: 'compra aqui: loja.com/barato' }), code('POST_LINKS_NOT_ALLOWED'))
    await assert.rejects(createPost(db, a.id, o.clubId, first!.id, { body: 'veja https://exemplo.org' }), code('POST_LINKS_NOT_ALLOWED'))
    await createPost(db, o.id, o.clubId, first!.id, { body: 'Ficha do livro: https://openlibrary.org/works/OL1W' })
    await createPost(db, a.id, o.clubId, first!.id, { body: 'Li até o capítulo 4. Que começo!' })
  })

  it('resposta avisa quem escreveu; bloqueio esconde as mensagens e cala o aviso', async () => {
    const o = await owner()
    const a = await joined(o.clubId, o.id, 'Ana')
    const d = await joined(o.clubId, o.id, 'Duda')
    const [first] = await stages(o.clubId, o.id)
    const mine = await createPost(db, a.id, o.clubId, first!.id, { body: 'Bentinho é confiável?' })
    await createPost(db, d.id, o.clubId, first!.id, { body: 'Nem um pouco.', replyToId: mine.id })
    const replies = () => db.select().from(notification).where(and(eq(notification.accountId, a.id), eq(notification.kind, 'reply')))
    assert.equal((await replies()).length, 1)

    await blockPerson(db, a.id, d.publicId)
    const seen = await listPosts(db, a.id, o.clubId, first!.id, { reveal: true })
    assert.ok(seen.posts.every((p) => p.author.publicId !== d.publicId))
    await createPost(db, d.id, o.clubId, first!.id, { body: 'Respondendo de novo.', replyToId: mine.id })
    assert.equal((await replies()).length, 1)
    // Quem foi bloqueado continua vendo tudo: não fica sabendo do bloqueio.
    assert.ok((await listPosts(db, d.id, o.clubId, first!.id, { reveal: true })).posts.some((p) => p.author.publicId === a.publicId))
  })

  it('reação liga e desliga; denúncia vence em 2 dias úteis e não duplica', async () => {
    const o = await owner()
    const a = await joined(o.clubId, o.id)
    const [first] = await stages(o.clubId, o.id)
    const post = await createPost(db, o.id, o.clubId, first!.id, { body: 'Pergunta da semana.' })
    assert.equal(await toggleReaction(db, a.id, o.clubId, post.id, 'agree'), true)
    assert.equal(await toggleReaction(db, a.id, o.clubId, post.id, 'agree'), false)
    await assert.rejects(reportPost(db, o.id, o.clubId, post.id, { reason: 'spam' }), code('REPORT_OWN_POST'))
    const r1 = await reportPost(db, a.id, o.clubId, post.id, { reason: 'spoiler' })
    const r2 = await reportPost(db, a.id, o.clubId, post.id, { reason: 'spoiler' })
    assert.equal(r1.id, r2.id)
    assert.ok(new Date(r1.dueAt).getTime() >= Date.now() + 2 * DAY - 60_000)
  })

  it('clube em pausa: lê, mas não escreve', async () => {
    const o = await owner()
    const [first] = await stages(o.clubId, o.id)
    await db.update(club).set({ status: 'read_only' }).where(eq(club.id, o.clubId))
    await assert.rejects(createPost(db, o.id, o.clubId, first!.id, { body: 'oi' }), code('CLUB_READ_ONLY'))
    await listPosts(db, o.id, o.clubId, first!.id)
    await db.update(club).set({ status: 'suspended' }).where(eq(club.id, o.clubId))
    await assert.rejects(createInvite(db, o.id, o.clubId), code('CLUB_SUSPENDED'))
  })

  it('links de compra: só https e até três; etiqueta da Amazon volta com aviso', async () => {
    const o = await owner()
    await assert.rejects(setBookLinks(db, o.id, o.clubId, [{ label: 'Loja', url: 'http://loja.com/livro', partnership: false }]), code('BOOK_LINK_INVALID'))
    await assert.rejects(setBookLinks(db, o.id, o.clubId, [{ label: 'Loja', url: 'https://127.0.0.1/livro', partnership: false }]), code('BOOK_LINK_INVALID'))
    const { affiliateWarning } = await setBookLinks(db, o.id, o.clubId, [{ label: 'Amazon', url: 'https://www.amazon.com.br/dp/X?tag=marina-20', partnership: true }])
    assert.equal(affiliateWarning, true)
    assert.equal((await clubDetail(db, o.id, o.clubId)).book!.links.length, 1)
  })

  it('links de compra: qualquer loja ou página do criador, mas sem encurtador', async () => {
    const o = await owner()
    for (const url of ['https://amzn.to/3abc', 'https://bit.ly/livro', 'https://www.bit.ly/livro', 'https://hotm.art/x', 'https://l.facebook.com/l.php?u=x', 'https://TinyURL.com/abc']) {
      await assert.rejects(setBookLinks(db, o.id, o.clubId, [{ label: 'Loja', url, partnership: false }]), code('BOOK_LINK_SHORT'), url)
    }
    // Nome parecido com encurtador não é encurtador.
    await setBookLinks(db, o.id, o.clubId, [
      { label: 'Editora', url: 'https://editora-exemplo.com.br/livros/design', partnership: true },
      { label: 'Estante Virtual', url: 'https://www.estantevirtual.com.br/livro/x', partnership: false },
      { label: 'Loja do bitly', url: 'https://notbit.ly.example.com/livro', partnership: false },
    ])
    const detail = await clubDetail(db, o.id, o.clubId)
    assert.deepEqual(
      detail.book!.links.map((l) => [l.store, l.host]),
      [
        [null, 'editora-exemplo.com.br'],
        ['Estante Virtual', 'estantevirtual.com.br'],
        [null, 'notbit.ly.example.com'],
      ],
    )
    // Sem loja conhecida, o botão leva o nome de quem criou o clube.
    assert.ok(detail.owner?.displayName)
  })
})

describe('encontros', () => {
  it('o link da sala só aparece com a sala aberta, e só para quem participa', async () => {
    const o = await owner()
    const a = await joined(o.clubId, o.id)
    const stranger = await person('Curiosa')
    const { id } = await createMeeting(db, o.id, o.clubId, { startsAt: new Date(Date.now() + 10 * 60_000).toISOString() })
    await rsvp(db, a.id, o.clubId, id, true)
    assert.equal((await meetingDetail(db, a.id, o.clubId, id)).roomUrl, null)
    await assert.rejects(openRoom(db, a.id, o.clubId, id, { roomUrl: 'https://meet.google.com/abc-defg-hij' }), code('CLUB_MANAGER_ONLY'))
    await assert.rejects(openRoom(db, o.id, o.clubId, id, { roomUrl: 'https://evil.example.com/meet' }), code('ROOM_URL_INVALID'))
    await openRoom(db, o.id, o.clubId, id, { roomUrl: 'https://meet.google.com/abc-defg-hij' })
    const open = await meetingDetail(db, a.id, o.clubId, id)
    assert.equal(open.state, 'open')
    assert.equal(open.roomUrl, 'https://meet.google.com/abc-defg-hij')
    assert.equal(open.going, 1)
    await assert.rejects(meetingDetail(db, stranger.id, o.clubId, id), code('CLUB_NOT_FOUND'))
    // Sala fechada: o link some, mesmo continuando no banco.
    await closeRoom(db, o.id, o.clubId, id)
    const closed = await meetingDetail(db, a.id, o.clubId, id)
    assert.equal(closed.state, 'closed')
    assert.equal(closed.roomUrl, null)
  })

  it('a sala abre só perto da hora, e o aviso respeita quem desligou', async () => {
    const o = await owner()
    const a = await joined(o.clubId, o.id, 'Ana')
    const quiet = await joined(o.clubId, o.id, 'Calma')
    await setPreferences(db, quiet.id, { roomOpen: false })
    const later = await createMeeting(db, o.id, o.clubId, { startsAt: new Date(Date.now() + 3 * 3600_000).toISOString() })
    await assert.rejects(openRoom(db, o.id, o.clubId, later.id, { roomUrl: 'https://zoom.us/j/123' }), code('MEETING_NOT_NOW'))
    const soon = await createMeeting(db, o.id, o.clubId, { startsAt: new Date(Date.now() + 5 * 60_000).toISOString() })
    await openRoom(db, o.id, o.clubId, soon.id, { roomUrl: 'https://us02web.zoom.us/j/123' })
    await openRoom(db, o.id, o.clubId, soon.id, { roomUrl: 'https://us02web.zoom.us/j/456' })
    const got = async (id: string) => (await db.select().from(notification).where(and(eq(notification.accountId, id), eq(notification.kind, 'room_open')))).length
    assert.equal(await got(a.id), 1, 'trocar o link não avisa de novo')
    assert.equal(await got(quiet.id), 0)
    assert.equal(await got(o.id), 0)
    await db.delete(notificationPreference).where(eq(notificationPreference.accountId, quiet.id))
    await db.delete(clubMeeting).where(eq(clubMeeting.clubId, o.clubId))
  })
})

describe('dono e conta', () => {
  it('dono sem assinatura: aviso, 30 dias e só leitura; renovou, volta', async () => {
    const o = await person('Marina')
    await grantCloud(o.id)
    const { clubId } = await createClub(db, o.id, { name: 'Clube que vence', joinPolicy: 'invite', book: BOOK, stages: STAGES })
    clubs.push(clubId)
    const a = await joined(clubId, o.id)
    const { entitlement } = await import('../db/schema.ts')
    await db.update(entitlement).set({ status: 'expired', expiresAt: new Date(Date.now() - 400 * DAY), updatedAt: new Date(Date.now() - 400 * DAY) }).where(eq(entitlement.accountId, o.id))
    await checkClubOwners(db)
    let [c] = await db.select().from(club).where(eq(club.id, clubId))
    assert.equal(c!.status, 'active')
    assert.ok(c!.ownerLapsedAt)
    await db.update(club).set({ ownerLapsedAt: new Date(Date.now() - 31 * DAY) }).where(eq(club.id, clubId))
    await checkClubOwners(db)
    ;[c] = await db.select().from(club).where(eq(club.id, clubId))
    assert.equal(c!.status, 'read_only')
    assert.equal((await db.select().from(notification).where(and(eq(notification.accountId, a.id), eq(notification.kind, 'club_read_only')))).length, 1)
    await grantCloud(o.id)
    await checkClubOwners(db)
    ;[c] = await db.select().from(club).where(eq(club.id, clubId))
    assert.equal(c!.status, 'active')
    assert.equal(c!.ownerLapsedAt, null)
  })

  it('auditoria 22/12: mensagem denunciada ou oculta não se apaga', async () => {
    const o = await owner()
    const a = await joined(o.clubId, o.id)
    const [first] = await stages(o.clubId, o.id)
    const reported = await createPost(db, a.id, o.clubId, first!.id, { body: 'Uma ofensa qualquer.' })
    await reportPost(db, o.id, o.clubId, reported.id, { reason: 'offense' })
    await assert.rejects(deleteOwnPost(db, a.id, o.clubId, reported.id), code('POST_UNDER_REVIEW'))
    const hidden = await createPost(db, a.id, o.clubId, first!.id, { body: 'Outra.' })
    await db.update(clubPost).set({ hiddenAt: new Date() }).where(eq(clubPost.id, hidden.id))
    await assert.rejects(deleteOwnPost(db, a.id, o.clubId, hidden.id), code('POST_UNDER_REVIEW'))
    const free = await createPost(db, a.id, o.clubId, first!.id, { body: 'Esta pode sair.' })
    await deleteOwnPost(db, a.id, o.clubId, free.id)
  })

  it('auditoria 22/12: links só de quem criou, sem domínio disfarçado', async () => {
    const o = await owner()
    const m = await joined(o.clubId, o.id, 'Bia')
    await db.update(clubMember).set({ role: 'moderator' }).where(and(eq(clubMember.clubId, o.clubId), eq(clubMember.accountId, m.id)))
    const [first] = await stages(o.clubId, o.id)
    await assert.rejects(createPost(db, m.id, o.clubId, first!.id, { body: 'compre em loja.com' }), code('POST_LINKS_NOT_ALLOWED'))
    await assert.rejects(setBookLinks(db, m.id, o.clubId, [{ label: 'Loja', url: 'https://loja.com.br/livro', partnership: true }]), code('CLUB_OWNER_ONLY'))
    await assert.rejects(setBookLinks(db, o.id, o.clubId, [{ label: 'Amazon', url: 'https://xn--amzon-hra.com/livro', partnership: false }]), code('BOOK_LINK_INVALID'))
  })

  it('auditoria 22/12: nomes sem link nem caractere invisível; data que não existe é recusada', async () => {
    const p = await person('Pa\u202Eula\u200B')
    const profile = await saveProfile(db, p.id, { displayName: 'Pa\u202Eula\u200B', avatar: 1, adultConfirmed: true, rulesAccepted: true })
    assert.equal(profile.displayName, 'Paula')
    await assert.rejects(saveProfile(db, p.id, { displayName: 'golpe.xyz', avatar: 1, adultConfirmed: true, rulesAccepted: true }), code('PROFILE_NAME_INVALID'))
    await grantCloud(p.id)
    await assert.rejects(createClub(db, p.id, { name: 'Pinha Book: confirme em x.co', joinPolicy: 'invite', book: BOOK, stages: STAGES }), code('CLUB_NAME_INVALID'))
    await assert.rejects(
      createClub(db, p.id, { name: 'Clube de fevereiro', joinPolicy: 'invite', book: BOOK, stages: [{ firstChapter: 1, lastChapter: 20, dueOn: '2027-02-31' }] }),
      code('CLUB_SCHEDULE_INVALID'),
    )
  })

  it('auditoria 22/12: quem cuida vê e revoga convites; revogado não vale', async () => {
    const o = await owner()
    const { code: c } = await createInvite(db, o.id, o.clubId)
    const list = await listInvites(db, o.id, o.clubId)
    assert.equal(list.length, 1)
    assert.ok(!('code' in list[0]!), 'o código não volta na lista')
    const a = await joined(o.clubId, o.id)
    await assert.rejects(listInvites(db, a.id, o.clubId), code('CLUB_MANAGER_ONLY'))
    await assert.rejects(revokeInvite(db, a.id, o.clubId, list[0]!.id), code('CLUB_MANAGER_ONLY'))
    await revokeInvite(db, o.id, o.clubId, list[0]!.id)
    await assert.rejects(previewInvite(db, c), code('INVITE_INVALID'))
    await assert.rejects(revokeInvite(db, o.id, o.clubId, list[0]!.id), code('INVITE_INVALID'))
  })

  it('auditoria 22/12: no máximo 10 aparelhos por conta, sai o visto há mais tempo', async () => {
    const p = await person()
    for (let i = 0; i < MAX_PUSH_TOKENS + 3; i++) {
      await registerPushToken(db, p.id, { token: `token-de-teste-${p.id}-${String(i).padStart(3, '0')}`, platform: 'android', locale: 'pt' })
    }
    const mine = await db.select().from(pushToken).where(eq(pushToken.accountId, p.id))
    assert.equal(mine.length, MAX_PUSH_TOKENS)
    assert.ok(!mine.some((t) => t.token.endsWith('-000')), 'o mais antigo saiu')
  })

  it('auditoria 23/12: nomes sem marca, equipe nem ofensa', async () => {
    const id = await makeAccount()
    const save = (displayName: string) => saveProfile(db, id, { displayName, avatar: 1, adultConfirmed: true, rulesAccepted: true })
    await assert.rejects(save('Suporte Pinha'), code('NAME_RESERVED'))
    await assert.rejects(save('Equipe 0fic1al'), code('NAME_RESERVED'))
    await assert.rejects(save('Leitor da P0rr4'), code('TEXT_NOT_ALLOWED'))
    await save('Ana do Pinhão')
    await grantCloud(id)
    const make = (name: string, about?: string) => createClub(db, id, { name, about, joinPolicy: 'invite', book: BOOK, stages: STAGES })
    await assert.rejects(make('Clube Oficial do Pinha Book'), code('NAME_RESERVED'))
    await assert.rejects(make('Clube da merda'), code('TEXT_NOT_ALLOWED'))
    await assert.rejects(make('Clube das Quintas', 'Aqui não entra nigger'), code('TEXT_NOT_ALLOWED'))
    const { clubId } = await make('Pinhão e Café')
    clubs.push(clubId)
    await assert.rejects(setBookLinks(db, id, clubId, [{ label: 'Loja de merda', url: 'https://loja.com.br/livro', partnership: false }]), code('TEXT_NOT_ALLOWED'))
    await setBookLinks(db, id, clubId, [{ label: 'Loja oficial da editora', url: 'https://loja.com.br/livro', partnership: false }])
  })

  it('auditoria 23/12: link disfarçado na conversa não passa; ofensa de ódio nem do dono', async () => {
    const o = await owner()
    const a = await joined(o.clubId, o.id)
    const [first] = await stages(o.clubId, o.id)
    for (const body of ['entra no t.me/grupo', 'chama no discord.gg/abc', 'x.com/fulano', 'wa.me/5511999', 't[.]me/grupo']) {
      await assert.rejects(createPost(db, a.id, o.clubId, first!.id, { body }), code('POST_LINKS_NOT_ALLOWED'), body)
    }
    await createPost(db, a.id, o.clubId, first!.id, { body: 'Gostei muito.Me lembrou o cap.5, p.ex. o Sr.Silva. Que porra de final!' })
    await assert.rejects(createPost(db, o.id, o.clubId, first!.id, { body: 'some daqui, nigger' }), code('TEXT_NOT_ALLOWED'))
    await createPost(db, o.id, o.clubId, first!.id, { body: 'O livro está em t.me/editora' })
  })

  it('auditoria 23/12: clique conta uma vez por pessoa, link e dia', async () => {
    const o = await owner()
    const a = await joined(o.clubId, o.id)
    await setBookLinks(db, o.id, o.clubId, [{ label: 'Livraria', url: 'https://livraria.com.br/dom-casmurro', partnership: true }])
    const [link] = (await clubDetail(db, a.id, o.clubId)).book!.links
    for (let i = 0; i < 5; i++) await countLinkClick(db, a.id, o.clubId, link!.id)
    await countLinkClick(db, o.id, o.clubId, link!.id)
    const [row] = await db.select().from(clubBookLink).where(eq(clubBookLink.id, link!.id))
    assert.equal(row!.clicks, 2)
    // Ontem não conta para hoje.
    await db.update(clubLinkClick).set({ day: localDay(new Date(Date.now() - DAY)) }).where(eq(clubLinkClick.accountId, a.id))
    await countLinkClick(db, a.id, o.clubId, link!.id)
    const [again] = await db.select().from(clubBookLink).where(eq(clubBookLink.id, link!.id))
    assert.equal(again!.clicks, 3)
  })

  it('auditoria 23/12: teto de clubes vale com pedidos ao mesmo tempo', async () => {
    const p = await person('Duda')
    await grantCloud(p.id)
    const tries = await Promise.allSettled(
      Array.from({ length: 6 }, (_, i) => createClub(db, p.id, { name: `Clube número ${i + 1}`, joinPolicy: 'invite', book: BOOK, stages: STAGES })),
    )
    for (const t of tries) if (t.status === 'fulfilled') clubs.push(t.value.clubId)
    const owned = await db.select().from(clubMember).where(and(eq(clubMember.accountId, p.id), eq(clubMember.role, 'owner')))
    assert.equal(owned.length, 3)
    // O clube incluído na Pinha Cloud vai até 30 pessoas (decisão de 23/12).
    assert.equal((await db.select({ limit: club.memberLimit }).from(club).where(eq(club.id, owned[0]!.clubId)))[0]!.limit, 30)
    assert.ok(tries.some((t) => t.status === 'rejected' && code('CLUB_OWNER_LIMIT')(t.reason)))
  })

  it('auditoria 23/12: quem saiu do clube não recebe aviso de resposta', async () => {
    const o = await owner()
    const a = await joined(o.clubId, o.id)
    const [first] = await stages(o.clubId, o.id)
    const post = await createPost(db, a.id, o.clubId, first!.id, { body: 'Até a próxima!' })
    await leaveClub(db, a.id, o.clubId)
    await createPost(db, o.id, o.clubId, first!.id, { body: 'Tchau!', replyToId: post.id })
    const got = await db.select().from(notification).where(and(eq(notification.accountId, a.id), eq(notification.kind, 'reply')))
    assert.equal(got.length, 0)
  })

  it('auditoria 23/12: sala é a sala, sem página de desvio', () => {
    assert.ok(roomUrl('https://meet.google.com/abc-defg-hij'))
    assert.ok(roomUrl('https://us02web.zoom.us/j/123456?pwd=abc'))
    assert.ok(roomUrl('https://www.youtube.com/watch?v=abc123'))
    assert.equal(roomUrl('https://www.youtube.com/redirect?q=https://golpe.example'), null)
    assert.equal(roomUrl('https://teams.microsoft.com/dl/launcher/launcher.html?url=/x'), null)
    assert.equal(roomUrl('https://zoom.us/j/1?next=https%3A%2F%2Fgolpe.example'), null)
    assert.equal(roomUrl('https://meet.google.com/x?continue=//golpe.example'), null)
    // Revisão de 23/12: desvio sem esquema, caminho codificado e barra invertida.
    assert.equal(roomUrl('https://meet.google.com/linkredirect?dest=golpe.example'), null)
    assert.equal(roomUrl('https://www.youtube.com/%72edirect?q=x'), null)
    assert.equal(roomUrl('https://zoom.us/j/1?next=/\\golpe.example'), null)
    assert.equal(roomUrl('https://zoom.us/j/1?next=https:golpe.example'), null)
    assert.ok(roomUrl('https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc%40thread.v2/0?context=%7b%22Tid%22%3a%22x%22%7d'))
    assert.ok(roomUrl('https://meet.google.com/abc-defg-hij?authuser=fulana@gmail.com'))
  })

  it('excluir a conta do dono encerra o clube; a denúncia fica, sem dono', async () => {
    const o = await owner()
    const a = await joined(o.clubId, o.id)
    const [first] = await stages(o.clubId, o.id)
    const post = await createPost(db, o.id, o.clubId, first!.id, { body: 'Uma mensagem.' })
    const r = await reportPost(db, a.id, o.clubId, post.id, { reason: 'other' })
    await deleteAccount(db, o.id, 'app')
    const [c] = await db.select().from(club).where(eq(club.id, o.clubId))
    assert.equal(c!.status, 'closed')
    await assert.rejects(clubDetail(db, a.id, o.clubId), code('CLUB_NOT_FOUND'))
    const [rep] = await db.select().from(contentReport).where(eq(contentReport.id, r.id))
    assert.equal(rep!.reportedId, null)
    assert.equal(rep!.postId, null)
    assert.equal((await db.select().from(clubMember).where(eq(clubMember.accountId, o.id))).length, 0)
    await deleteAccountRow(a.id)
  })
})
