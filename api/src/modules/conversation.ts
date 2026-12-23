/**
 * A conversa de cada etapa: mensagens, reações, bloqueio e denúncia.
 *
 * Só texto e reações. Participante não manda link (o app nem o tornaria
 * clicável, mas o servidor recusa antes); quem cuida do clube pode.
 *
 * **Sem spoiler:** a conversa de uma etapa à frente de onde a pessoa está
 * volta fechada, só com a contagem, até ela chegar lá ou pedir para ver.
 */

import { and, desc, eq, inArray, isNull, lt, notInArray, sql } from 'drizzle-orm'
import type { Database } from '../db/client.ts'
import { accountBlock, clubBook, clubMember, clubPost, clubPostReaction, clubStage, contentReport, publicProfile } from '../db/schema.ts'
import { addBusinessDays } from '../lib/businessDays.ts'
import { errors } from '../lib/http.ts'
import { requireMember, requireWritable, textNotAllowed } from './clubs.ts'
import { notify } from './notifications.ts'
import { hasHateTerm, looksLikeLink } from './textRules.ts'

export type ReactionKind = 'agree' | 'love' | 'hmm'
export type ReportReason = 'spoiler' | 'offense' | 'spam' | 'inappropriate' | 'other'

async function stageOfClub(db: Database, clubId: string, stageId: string) {
  const [row] = await db
    .select({ stage: clubStage })
    .from(clubStage)
    .innerJoin(clubBook, eq(clubBook.id, clubStage.bookId))
    .where(and(eq(clubStage.id, stageId), eq(clubBook.clubId, clubId)))
    .limit(1)
  if (!row) throw errors.notFound('Etapa', 'STAGE_NOT_FOUND')
  return row.stage
}

async function postOfClub(db: Database, clubId: string, postId: string) {
  const [row] = await db.select().from(clubPost).where(and(eq(clubPost.id, postId), eq(clubPost.clubId, clubId))).limit(1)
  if (!row) throw errors.notFound('Mensagem', 'POST_NOT_FOUND')
  return row
}

export async function listPosts(
  db: Database,
  accountId: string,
  clubId: string,
  stageId: string,
  opts: { reveal?: boolean; before?: string; limit?: number } = {},
) {
  const { member } = await requireMember(db, accountId, clubId)
  const stage = await stageOfClub(db, clubId, stageId)
  const [{ total }] = (await db
    .select({ total: sql<number>`count(*)::int` })
    .from(clubPost)
    .where(and(eq(clubPost.stageId, stageId), isNull(clubPost.hiddenAt)))) as [{ total: number }]

  // Quem cuida do clube precisa ver tudo para moderar; o resto, só até onde leu.
  const ahead = member.role === 'member' && (member.progressChapter ?? 0) < stage.firstChapter
  if (ahead && !opts.reveal) {
    return { locked: true as const, stage: { id: stage.id, firstChapter: stage.firstChapter, lastChapter: stage.lastChapter }, total, posts: [] }
  }

  const blocked = db.select({ id: accountBlock.blockedId }).from(accountBlock).where(eq(accountBlock.blockerId, accountId))
  const before = opts.before ? new Date(opts.before) : null
  const rows = await db
    .select({
      id: clubPost.id,
      body: clubPost.body,
      replyToId: clubPost.replyToId,
      createdAt: clubPost.createdAt,
      hiddenAt: clubPost.hiddenAt,
      mine: sql<boolean>`${clubPost.authorId} = ${accountId}`,
      authorPublicId: publicProfile.publicId,
      authorName: publicProfile.displayName,
      authorAvatar: publicProfile.avatar,
      authorRole: clubMember.role,
    })
    .from(clubPost)
    .innerJoin(publicProfile, eq(publicProfile.accountId, clubPost.authorId))
    .leftJoin(clubMember, and(eq(clubMember.clubId, clubPost.clubId), eq(clubMember.accountId, clubPost.authorId)))
    .where(
      and(
        eq(clubPost.stageId, stageId),
        notInArray(clubPost.authorId, blocked),
        before && !Number.isNaN(before.getTime()) ? lt(clubPost.createdAt, before) : undefined,
      ),
    )
    .orderBy(desc(clubPost.createdAt))
    .limit(Math.min(opts.limit ?? 50, 100))

  const ids = rows.map((r) => r.id)
  const reactions = ids.length
    ? await db
        .select({ postId: clubPostReaction.postId, kind: clubPostReaction.kind, n: sql<number>`count(*)::int`, mine: sql<boolean>`bool_or(${clubPostReaction.accountId} = ${accountId})` })
        .from(clubPostReaction)
        .where(inArray(clubPostReaction.postId, ids))
        .groupBy(clubPostReaction.postId, clubPostReaction.kind)
    : []

  return {
    locked: false as const,
    stage: { id: stage.id, firstChapter: stage.firstChapter, lastChapter: stage.lastChapter },
    total,
    posts: rows.map((r) => ({
      id: r.id,
      // Mensagem ocultada pela moderação: fica o lugar, sem o texto.
      body: r.hiddenAt ? null : r.body,
      hidden: Boolean(r.hiddenAt),
      replyToId: r.replyToId,
      createdAt: r.createdAt.toISOString(),
      mine: r.mine,
      author: { publicId: r.authorPublicId, displayName: r.authorName, avatar: r.authorAvatar, role: r.authorRole ?? 'member' },
      reactions: reactions.filter((x) => x.postId === r.id).map((x) => ({ kind: x.kind, count: x.n, mine: x.mine })),
    })),
  }
}

export async function createPost(db: Database, accountId: string, clubId: string, stageId: string, input: { body: string; replyToId?: string | null }) {
  const { club: c, member } = await requireMember(db, accountId, clubId)
  requireWritable(c)
  await stageOfClub(db, clubId, stageId)
  const body = input.body.trim()
  if (!body || body.length > 2000) throw errors.invalid('POST_LENGTH', 'Mensagem vazia ou longa demais', { userMessage: 'Escreva uma mensagem de até 2.000 letras.' })
  // Link na conversa é só de quem criou o clube (docs/CLUBES-DE-LEITURA.md), como os de onde comprar.
  if (member.role !== 'owner' && looksLikeLink(body)) {
    throw errors.invalid('POST_LINKS_NOT_ALLOWED', 'Participante não manda link', { userMessage: 'Links ficam com quem cuida do clube. Conte com as suas palavras.' })
  }
  // Ofensa de ódio não entra nem do dono; o resto da conversa fica com a denúncia.
  if (hasHateTerm(body)) throw textNotAllowed()
  let replyAuthor: string | null = null
  if (input.replyToId) {
    const parent = await postOfClub(db, clubId, input.replyToId)
    if (parent.stageId !== stageId) throw errors.invalid('REPLY_OTHER_STAGE', 'Resposta fora da etapa')
    replyAuthor = parent.authorId
  }
  return db.transaction(async (tx) => {
    const [post] = await tx.insert(clubPost).values({ clubId, stageId, authorId: accountId, body, replyToId: input.replyToId ?? null }).returning({ id: clubPost.id, createdAt: clubPost.createdAt })
    if (replyAuthor && replyAuthor !== accountId) {
      // Quem bloqueou não recebe aviso de quem foi bloqueado.
      const [blocked] = await tx.select().from(accountBlock).where(and(eq(accountBlock.blockerId, replyAuthor), eq(accountBlock.blockedId, accountId))).limit(1)
      // Quem saiu ou foi tirado do clube não recebe mais nada dele.
      const [stillIn] = await tx.select({ id: clubMember.accountId }).from(clubMember).where(and(eq(clubMember.clubId, clubId), eq(clubMember.accountId, replyAuthor), eq(clubMember.status, 'active'))).limit(1)
      if (!blocked && stillIn) await notify(tx, [replyAuthor], 'reply', { clubId, payload: { stageId, postId: post!.id } })
    }
    return { id: post!.id, createdAt: post!.createdAt.toISOString() }
  })
}

/** Apagar a própria mensagem. Quem cuida do clube usa a moderação, que oculta e deixa rastro. */
export async function deleteOwnPost(db: Database, accountId: string, clubId: string, postId: string) {
  await requireMember(db, accountId, clubId)
  const post = await postOfClub(db, clubId, postId)
  if (post.authorId !== accountId) throw errors.forbidden('POST_NOT_YOURS', 'Mensagem de outra pessoa')
  // Denunciada ou já oculta, a mensagem é prova: o autor não apaga o que a moderação precisa ler.
  const [open] = await db.select({ id: contentReport.id }).from(contentReport).where(and(eq(contentReport.postId, postId), eq(contentReport.status, 'open'))).limit(1)
  if (post.hiddenAt || open) {
    throw errors.conflict('POST_UNDER_REVIEW', 'Mensagem com a moderação', { userMessage: 'Esta mensagem está com a moderação e não pode ser apagada agora.' })
  }
  await db.delete(clubPost).where(eq(clubPost.id, postId))
}

/** Liga ou desliga uma reação. Devolve se ficou ligada. */
export async function toggleReaction(db: Database, accountId: string, clubId: string, postId: string, kind: ReactionKind): Promise<boolean> {
  const { club: c } = await requireMember(db, accountId, clubId)
  requireWritable(c)
  await postOfClub(db, clubId, postId)
  const removed = await db
    .delete(clubPostReaction)
    .where(and(eq(clubPostReaction.postId, postId), eq(clubPostReaction.accountId, accountId), eq(clubPostReaction.kind, kind)))
    .returning({ postId: clubPostReaction.postId })
  if (removed.length) return false
  await db.insert(clubPostReaction).values({ postId, accountId, kind }).onConflictDoNothing()
  return true
}

// -------------------------------------------------------------- bloqueio

async function accountOfPublicId(db: Database, publicId: string): Promise<string> {
  const [row] = await db.select({ id: publicProfile.accountId }).from(publicProfile).where(eq(publicProfile.publicId, publicId)).limit(1)
  if (!row) throw errors.notFound('Pessoa', 'PROFILE_NOT_FOUND')
  return row.id
}

/** "Não ver mais as mensagens de…". Vale em todos os clubes, e a outra pessoa não fica sabendo. */
export async function blockPerson(db: Database, accountId: string, publicId: string) {
  const target = await accountOfPublicId(db, publicId)
  if (target === accountId) throw errors.invalid('BLOCK_SELF', 'Bloquear a si mesmo')
  await db.insert(accountBlock).values({ blockerId: accountId, blockedId: target }).onConflictDoNothing()
}

export async function unblockPerson(db: Database, accountId: string, publicId: string) {
  const target = await accountOfPublicId(db, publicId)
  await db.delete(accountBlock).where(and(eq(accountBlock.blockerId, accountId), eq(accountBlock.blockedId, target)))
}

export async function listBlocks(db: Database, accountId: string) {
  return db
    .select({ publicId: publicProfile.publicId, displayName: publicProfile.displayName, avatar: publicProfile.avatar })
    .from(accountBlock)
    .innerJoin(publicProfile, eq(publicProfile.accountId, accountBlock.blockedId))
    .where(eq(accountBlock.blockerId, accountId))
}

// -------------------------------------------------------------- denúncia

/** Denúncia de mensagem, com resposta em até 2 dias úteis. Denunciar de novo a mesma não duplica. */
export async function reportPost(db: Database, accountId: string, clubId: string, postId: string, input: { reason: ReportReason; note?: string | null }) {
  await requireMember(db, accountId, clubId)
  const post = await postOfClub(db, clubId, postId)
  if (post.authorId === accountId) throw errors.invalid('REPORT_OWN_POST', 'Denunciar a própria mensagem')
  const [row] = await db
    .insert(contentReport)
    .values({ clubId, postId, reporterId: accountId, reportedId: post.authorId, reason: input.reason, note: input.note?.trim().slice(0, 500) || null, dueAt: addBusinessDays(new Date(), 2) })
    .onConflictDoNothing()
    .returning({ id: contentReport.id, dueAt: contentReport.dueAt })
  if (row) return { id: row.id, dueAt: row.dueAt.toISOString() }
  const [open] = await db
    .select({ id: contentReport.id, dueAt: contentReport.dueAt })
    .from(contentReport)
    .where(and(eq(contentReport.postId, postId), eq(contentReport.reporterId, accountId), eq(contentReport.status, 'open')))
    .limit(1)
  return { id: open!.id, dueAt: open!.dueAt.toISOString() }
}

/** Para o "baixar meus dados": as mensagens da pessoa, com o clube e a etapa. */
export async function exportPosts(db: Database, accountId: string) {
  return db
    .select({ clubId: clubPost.clubId, stageId: clubPost.stageId, body: clubPost.body, createdAt: clubPost.createdAt, hiddenAt: clubPost.hiddenAt })
    .from(clubPost)
    .where(eq(clubPost.authorId, accountId))
}
