/**
 * Clubes de leitura e avisos, para os apps.
 *
 *   GET    /v1/clubs/profile                         o perfil público (ou null)
 *   PUT    /v1/clubs/profile                         { displayName, avatar, adultConfirmed, rulesAccepted }
 *   GET    /v1/clubs                                 meus clubes
 *   POST   /v1/clubs                                 criar (só Pinha Cloud)
 *   GET    /v1/clubs/:id                             o clube, o livro, o cronograma, a fila e a estante
 *   PATCH  /v1/clubs/:id                             ajustes { name?, about?, joinPolicy?, listed? } (dono)
 *   DELETE /v1/clubs/:id                             encerrar (dono)
 *   GET    /v1/clubs/discover                        ?q&access=all|open|approval — clubes na busca
 *   GET    /v1/clubs/:id/public                      o que a busca mostra do clube
 *   POST   /v1/clubs/:id/join                        entrar pela busca (aberto) ou pedir (os outros)
 *   PUT    /v1/clubs/:id/books/upcoming              { books } a fila dos próximos (dono)
 *   POST   /v1/clubs/:id/books/next                  { chapters, stages } começa o próximo (dono)
 *   PATCH  /v1/clubs/:id/me                          { progressChapter?, shareProgress? }
 *   DELETE /v1/clubs/:id/me                          sair
 *   GET    /v1/clubs/:id/members                     participantes (e pedidos, para quem cuida)
 *   POST   /v1/clubs/:id/members/:publicId/approve   aprovar pedido ou lista de espera
 *   POST   /v1/clubs/:id/members/:publicId/decline   recusar pedido
 *   DELETE /v1/clubs/:id/members/:publicId           tirar do clube
 *   PUT    /v1/clubs/:id/members/:publicId/moderator { moderator }   (dono)
 *   POST   /v1/clubs/:id/invites                     → { code, expiresAt }
 *   GET    /v1/clubs/:id/invites                     convites que ainda valem (quem cuida)
 *   DELETE /v1/clubs/:id/invites/:inviteId           revogar um convite (quem cuida)
 *   GET    /v1/clubs/invites/:code                   o que o convite mostra
 *   POST   /v1/clubs/invites/:code/accept            entrar
 *   PUT    /v1/clubs/:id/book/links                  onde comprar (até 3)
 *   POST   /v1/clubs/:id/book/links/:linkId/click    conta o clique
 *   POST   /v1/clubs/:id/book/links/:linkId/report   { reason, note? }
 *   GET    /v1/clubs/:id/stages/:stageId/posts       ?reveal&before
 *   POST   /v1/clubs/:id/stages/:stageId/posts       { body, replyToId? }
 *   DELETE /v1/clubs/:id/posts/:postId               apagar a própria mensagem
 *   POST   /v1/clubs/:id/posts/:postId/reactions     { kind } liga ou desliga
 *   POST   /v1/clubs/:id/posts/:postId/report        { reason, note? }
 *   GET    /v1/clubs/:id/meetings                    próximos encontros
 *   POST   /v1/clubs/:id/meetings                    { startsAt, durationMinutes?, stageId?, note? }
 *   GET    /v1/clubs/:id/meetings/:meetingId         detalhe (link só com a sala aberta)
 *   POST   /v1/clubs/:id/meetings/:meetingId/rsvp    { going }
 *   POST   /v1/clubs/:id/meetings/:meetingId/open    { roomUrl, note? }
 *   POST   /v1/clubs/:id/meetings/:meetingId/close
 *   DELETE /v1/clubs/:id/meetings/:meetingId         cancelar
 *   GET    /v1/clubs/blocks · PUT|DELETE /v1/clubs/blocks/:publicId
 *
 *   GET    /v1/notifications?after                   caixa de entrada
 *   POST   /v1/notifications/read  { upTo }
 *   GET|PUT /v1/notifications/preferences
 *   POST   /v1/push-tokens  { token, platform, locale } · DELETE /v1/push-tokens { token }
 */

import type { FastifyInstance } from 'fastify'
import rateLimit from '@fastify/rate-limit'
import { z } from 'zod'
import { db } from '../db/client.ts'
import { currentAccount, requireAccount } from '../auth/guard.ts'
import { ok } from '../lib/http.ts'
import {
  acceptInvite,
  approveMember,
  closeClub,
  clubDetail,
  countLinkClick,
  discoverClubs,
  joinListedClub,
  publicClub,
  setUpcomingBooks,
  startNextBook,
  updateClubSettings,
  reportLink,
  createClub,
  createInvite,
  declineMember,
  getProfile,
  leaveClub,
  listInvites,
  listMembers,
  listMyClubs,
  previewInvite,
  removeMember,
  revokeInvite,
  saveProfile,
  setBookLinks,
  setModerator,
  updateMyMembership,
} from '../modules/clubs.ts'
import { blockPerson, createPost, deleteOwnPost, listBlocks, listPosts, reportPost, toggleReaction, unblockPerson } from '../modules/conversation.ts'
import { cancelMeeting, closeRoom, createMeeting, listMeetings, meetingDetail, openRoom, rsvp } from '../modules/meetings.ts'
import { getPreferences, listNotifications, markRead, registerPushToken, removePushToken, setPreferences } from '../modules/notifications.ts'

const uuid = z.string().uuid()
const clubParam = z.object({ id: uuid })
const memberParam = z.object({ id: uuid, publicId: uuid })
const postParam = z.object({ id: uuid, postId: uuid })
const meetingParam = z.object({ id: uuid, meetingId: uuid })
const codeParam = z.object({ code: z.string().regex(/^[A-Za-z0-9_-]{10,20}$/) })
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

const upcomingShape = z.object({
  title: z.string().max(200),
  author: z.string().max(200).nullish(),
  isbn: z.string().max(20).nullish(),
  coverUrl: z.string().max(500).nullish(),
})
const linkShape = z.object({ label: z.string().max(60).nullish(), url: z.string().max(2000), partnership: z.boolean().default(false) })
const stagesShape = z.array(z.object({ firstChapter: z.number().int(), lastChapter: z.number().int(), dueOn: day })).max(30)
const joinPolicy = z.enum(['invite', 'approval', 'open'])

const createShape = z.object({
  name: z.string().max(80),
  about: z.string().max(400).nullish(),
  joinPolicy: joinPolicy.default('invite'),
  listed: z.boolean().default(false),
  upcoming: z.array(upcomingShape).max(20).default([]),
  links: z.array(linkShape).max(5).default([]),
  book: z.object({
    title: z.string().max(200),
    author: z.string().max(200).nullish(),
    isbn: z.string().max(20).nullish(),
    coverUrl: z.string().max(500).nullish(),
    chapters: z.number().int(),
  }),
  stages: stagesShape,
})

export async function clubRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAccount)
  const me = (req: Parameters<typeof currentAccount>[0]) => currentAccount(req).id

  // ------------------------------------------------------------- perfil
  app.get('/v1/clubs/profile', async (req) => ok(await getProfile(db, me(req))))
  app.put('/v1/clubs/profile', async (req) => {
    const body = z.object({ displayName: z.string().max(60), avatar: z.number().int(), adultConfirmed: z.boolean(), rulesAccepted: z.boolean() }).parse(req.body)
    return ok(await saveProfile(db, me(req), body))
  })

  // -------------------------------------------------------------- clubes
  app.get('/v1/clubs', async (req) => ok(await listMyClubs(db, me(req))))
  app.get('/v1/clubs/discover', async (req) => {
    const q = z.object({ q: z.string().max(200).optional(), access: z.enum(['all', 'open', 'approval']).default('all') }).parse(req.query)
    return ok(await discoverClubs(db, me(req), q))
  })
  app.get('/v1/clubs/:id', async (req) => ok(await clubDetail(db, me(req), clubParam.parse(req.params).id)))
  app.get('/v1/clubs/:id/public', async (req) => ok(await publicClub(db, me(req), clubParam.parse(req.params).id)))
  app.patch('/v1/clubs/:id', async (req) => {
    const body = z.object({ name: z.string().max(80).optional(), about: z.string().max(400).nullish(), joinPolicy: joinPolicy.optional(), listed: z.boolean().optional() }).parse(req.body)
    return ok(await updateClubSettings(db, me(req), clubParam.parse(req.params).id, body))
  })
  app.put('/v1/clubs/:id/books/upcoming', async (req, reply) => {
    const body = z.object({ books: z.array(upcomingShape).max(20) }).parse(req.body)
    await setUpcomingBooks(db, me(req), clubParam.parse(req.params).id, body.books)
    return reply.status(204).send()
  })
  app.post('/v1/clubs/:id/books/next', async (req) => {
    const body = z.object({ chapters: z.number().int(), stages: stagesShape }).parse(req.body)
    return ok(await startNextBook(db, me(req), clubParam.parse(req.params).id, body))
  })
  app.delete('/v1/clubs/:id', async (req, reply) => {
    await closeClub(db, me(req), clubParam.parse(req.params).id)
    return reply.status(204).send()
  })
  app.patch('/v1/clubs/:id/me', async (req, reply) => {
    const body = z.object({ progressChapter: z.number().int().min(0).max(500).nullish(), shareProgress: z.boolean().optional() }).parse(req.body)
    await updateMyMembership(db, me(req), clubParam.parse(req.params).id, body)
    return reply.status(204).send()
  })
  app.delete('/v1/clubs/:id/me', async (req, reply) => {
    await leaveClub(db, me(req), clubParam.parse(req.params).id)
    return reply.status(204).send()
  })
  app.get('/v1/clubs/:id/members', async (req) => ok(await listMembers(db, me(req), clubParam.parse(req.params).id)))
  app.post('/v1/clubs/:id/members/:publicId/approve', async (req, reply) => {
    const p = memberParam.parse(req.params)
    await approveMember(db, me(req), p.id, p.publicId)
    return reply.status(204).send()
  })
  app.post('/v1/clubs/:id/members/:publicId/decline', async (req, reply) => {
    const p = memberParam.parse(req.params)
    await declineMember(db, me(req), p.id, p.publicId)
    return reply.status(204).send()
  })
  app.delete('/v1/clubs/:id/members/:publicId', async (req, reply) => {
    const p = memberParam.parse(req.params)
    await removeMember(db, me(req), p.id, p.publicId)
    return reply.status(204).send()
  })
  app.put('/v1/clubs/:id/members/:publicId/moderator', async (req, reply) => {
    const p = memberParam.parse(req.params)
    await setModerator(db, me(req), p.id, p.publicId, z.object({ moderator: z.boolean() }).parse(req.body).moderator)
    return reply.status(204).send()
  })
  app.get('/v1/clubs/invites/:code', async (req) => ok(await previewInvite(db, codeParam.parse(req.params).code)))
  app.put('/v1/clubs/:id/book/links', async (req) => {
    const body = z.object({ links: z.array(linkShape).max(5) }).parse(req.body)
    return ok(await setBookLinks(db, me(req), clubParam.parse(req.params).id, body.links))
  })

  // -------------------------------------------------------------- leitura
  app.get('/v1/clubs/:id/stages/:stageId/posts', async (req) => {
    const p = z.object({ id: uuid, stageId: uuid }).parse(req.params)
    const q = z.object({ reveal: z.enum(['true', 'false']).optional(), before: z.string().datetime().optional() }).parse(req.query)
    return ok(await listPosts(db, me(req), p.id, p.stageId, { reveal: q.reveal === 'true', before: q.before }))
  })
  app.get('/v1/clubs/:id/meetings', async (req) => ok(await listMeetings(db, me(req), clubParam.parse(req.params).id)))
  app.get('/v1/clubs/:id/meetings/:meetingId', async (req) => {
    const p = meetingParam.parse(req.params)
    return ok(await meetingDetail(db, me(req), p.id, p.meetingId))
  })
  app.get('/v1/clubs/blocks', async (req) => ok(await listBlocks(db, me(req))))

  // ------------------------------------------------------------- avisos
  app.get('/v1/notifications', async (req) => {
    const q = z.object({ after: z.coerce.number().int().min(0).optional() }).parse(req.query)
    return ok(await listNotifications(db, me(req), { after: q.after }))
  })
  app.post('/v1/notifications/read', async (req, reply) => {
    await markRead(db, me(req), z.object({ upTo: z.number().int().min(0) }).parse(req.body).upTo)
    return reply.status(204).send()
  })
  app.get('/v1/notifications/preferences', async (req) => ok(await getPreferences(db, me(req))))
  app.put('/v1/notifications/preferences', async (req) => {
    const body = z.object({ meetings: z.boolean(), roomOpen: z.boolean(), messages: z.boolean(), invites: z.boolean() }).partial().parse(req.body)
    return ok(await setPreferences(db, me(req), body))
  })
  app.delete('/v1/push-tokens', async (req, reply) => {
    await removePushToken(db, me(req), z.object({ token: z.string().max(4096) }).parse(req.body).token)
    return reply.status(204).send()
  })

  // Quem escreve no clube: teto por conta, para ninguém inundar a conversa nem tentar convites em série.
  await app.register(async (writing) => {
    await writing.register(rateLimit, { max: 30, timeWindow: '1 minute', hook: 'preHandler', keyGenerator: (req) => `clubs:${req.account?.id ?? req.ip}` })

    writing.post('/v1/clubs', async (req) => ok(await createClub(db, me(req), createShape.parse(req.body))))
    // Entrar pela busca também conta no teto: sem ele, dava para pedir entrada em série.
    writing.post('/v1/clubs/:id/join', async (req) => ok(await joinListedClub(db, me(req), clubParam.parse(req.params).id)))
    // Clique e aparelho também contam no teto: sem ele, dava para inflar a métrica da parceria e encher a fila do Firebase.
    writing.post('/v1/clubs/:id/book/links/:linkId/click', async (req, reply) => {
      const p = z.object({ id: uuid, linkId: uuid }).parse(req.params)
      await countLinkClick(db, me(req), p.id, p.linkId)
      return reply.status(204).send()
    })
    writing.post('/v1/push-tokens', async (req, reply) => {
      const body = z.object({ token: z.string().min(20).max(4096), platform: z.enum(['android', 'ios']), locale: z.enum(['pt', 'en', 'es']).default('pt') }).parse(req.body)
      await registerPushToken(db, me(req), body)
      return reply.status(204).send()
    })
    writing.get('/v1/clubs/:id/invites', async (req) => ok(await listInvites(db, me(req), clubParam.parse(req.params).id)))
    writing.delete('/v1/clubs/:id/invites/:inviteId', async (req, reply) => {
      const p = z.object({ id: uuid, inviteId: uuid }).parse(req.params)
      await revokeInvite(db, me(req), p.id, p.inviteId)
      return reply.status(204).send()
    })
    writing.post('/v1/clubs/:id/invites', async (req) => {
      const body = z.object({ maxUses: z.number().int().optional(), days: z.number().int().optional() }).parse(req.body ?? {})
      return ok(await createInvite(db, me(req), clubParam.parse(req.params).id, body))
    })
    writing.post('/v1/clubs/invites/:code/accept', async (req) => ok(await acceptInvite(db, me(req), codeParam.parse(req.params).code)))
    writing.post('/v1/clubs/:id/stages/:stageId/posts', async (req) => {
      const p = z.object({ id: uuid, stageId: uuid }).parse(req.params)
      const body = z.object({ body: z.string().max(4000), replyToId: uuid.nullish() }).parse(req.body)
      return ok(await createPost(db, me(req), p.id, p.stageId, body))
    })
    writing.delete('/v1/clubs/:id/posts/:postId', async (req, reply) => {
      const p = postParam.parse(req.params)
      await deleteOwnPost(db, me(req), p.id, p.postId)
      return reply.status(204).send()
    })
    writing.post('/v1/clubs/:id/posts/:postId/reactions', async (req) => {
      const p = postParam.parse(req.params)
      const { kind } = z.object({ kind: z.enum(['agree', 'love', 'hmm']) }).parse(req.body)
      return ok({ on: await toggleReaction(db, me(req), p.id, p.postId, kind) })
    })
    writing.post('/v1/clubs/:id/book/links/:linkId/report', async (req) => {
      const p = z.object({ id: uuid, linkId: uuid }).parse(req.params)
      const body = z.object({ reason: z.enum(['scam', 'spam', 'inappropriate', 'other']), note: z.string().max(1000).nullish() }).parse(req.body)
      return ok(await reportLink(db, me(req), p.id, p.linkId, body))
    })
    writing.post('/v1/clubs/:id/posts/:postId/report', async (req) => {
      const p = postParam.parse(req.params)
      const body = z.object({ reason: z.enum(['spoiler', 'offense', 'spam', 'inappropriate', 'other']), note: z.string().max(1000).nullish() }).parse(req.body)
      return ok(await reportPost(db, me(req), p.id, p.postId, body))
    })
    writing.put('/v1/clubs/blocks/:publicId', async (req, reply) => {
      await blockPerson(db, me(req), z.object({ publicId: uuid }).parse(req.params).publicId)
      return reply.status(204).send()
    })
    writing.delete('/v1/clubs/blocks/:publicId', async (req, reply) => {
      await unblockPerson(db, me(req), z.object({ publicId: uuid }).parse(req.params).publicId)
      return reply.status(204).send()
    })
    writing.post('/v1/clubs/:id/meetings', async (req) => {
      const body = z.object({ startsAt: z.string().datetime({ offset: true }), durationMinutes: z.number().int().optional(), stageId: uuid.nullish(), note: z.string().max(400).nullish() }).parse(req.body)
      return ok(await createMeeting(db, me(req), clubParam.parse(req.params).id, body))
    })
    writing.post('/v1/clubs/:id/meetings/:meetingId/rsvp', async (req, reply) => {
      const p = meetingParam.parse(req.params)
      await rsvp(db, me(req), p.id, p.meetingId, z.object({ going: z.boolean() }).parse(req.body).going)
      return reply.status(204).send()
    })
    writing.post('/v1/clubs/:id/meetings/:meetingId/open', async (req, reply) => {
      const p = meetingParam.parse(req.params)
      const body = z.object({ roomUrl: z.string().max(500), note: z.string().max(400).nullish() }).parse(req.body)
      await openRoom(db, me(req), p.id, p.meetingId, body)
      return reply.status(204).send()
    })
    writing.post('/v1/clubs/:id/meetings/:meetingId/close', async (req, reply) => {
      const p = meetingParam.parse(req.params)
      await closeRoom(db, me(req), p.id, p.meetingId)
      return reply.status(204).send()
    })
    writing.delete('/v1/clubs/:id/meetings/:meetingId', async (req, reply) => {
      const p = meetingParam.parse(req.params)
      await cancelMeeting(db, me(req), p.id, p.meetingId)
      return reply.status(204).send()
    })
  })
}
