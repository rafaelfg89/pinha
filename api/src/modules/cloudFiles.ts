/**
 * Livros na nuvem (Pinha Cloud): envio em partes, cota, desduplicação e
 * download por URL assinada.
 *
 * ## O envio
 *
 *   POST /v1/uploads                { md5, sizeBytes, format }  → sessão (ou "já está na nuvem")
 *   PUT  /v1/uploads/:id?offset=N   bytes da parte               → receivedBytes
 *   GET  /v1/uploads/:id                                          → receivedBytes (retomar)
 *   POST /v1/uploads/:id/complete                                 → o arquivo na nuvem
 *
 * Retomar é perguntar quanto chegou e continuar dali. O `offset` de cada
 * parte tem de ser exatamente o que o servidor já tem: parte fora de ordem é
 * recusada com o número certo, e o app se acerta sozinho.
 *
 * ## A desduplicação, e por que ela nunca pula o envio entre contas
 *
 * Dentro de uma conta, o MD5 (que o app já calcula) basta: o mesmo livro não
 * sobe duas vezes, e o app fica sabendo antes de mandar um byte.
 *
 * **Entre contas, não.** "Já temos esse arquivo, não precisa enviar" é a
 * resposta que deixa qualquer um, sabendo só o hash de um arquivo, ganhar uma
 * cópia dele — o problema conhecido de prova de posse da desduplicação no
 * cliente. E MD5 tem colisão fabricável. Então cada conta envia os bytes
 * inteiros; o servidor calcula o SHA-256 do que **recebeu**, e só então, se o
 * conteúdo já existe, descarta a cópia e aponta para a existente. Economiza
 * disco, não economiza prova.
 *
 * ## A cota
 *
 * É da conta, contada pelo tamanho de cada livro dela — mesmo que o conteúdo
 * seja compartilhado em disco com outra conta. Cobrar menos de quem tem um
 * livro popular contaria a essa pessoa que outra pessoa tem o mesmo livro.
 */

import { randomUUID } from 'node:crypto'
import { and, eq, isNull, ne, sql } from 'drizzle-orm'
import type { Database } from '../db/client.ts'
import { blob, cloudFile, uploadSession } from '../db/schema.ts'
import { env } from '../env.ts'
import { DomainError, errors } from '../lib/http.ts'
import {
  appendChunk,
  commitUpload,
  digestUpload,
  readUploadRange,
  removeBlob,
  removeUpload,
  storageFreeBytes,
} from '../storage/blobStore.ts'
import { signDownloadUrl, verifyDownloadToken } from '../storage/signedUrl.ts'
import { createPdfScanner, inspectBook, type BookFormat } from './bookInspection.ts'
import { requireCloudRead, requireCloudWrite } from './entitlements.ts'

const UPLOAD_TTL_MS = 24 * 3_600_000
/** Envios abertos ao mesmo tempo por conta. Cinco cobre uma importação em lote. */
const MAX_OPEN_UPLOADS = 5

export type CloudFileView = {
  id: string
  md5: string
  sizeBytes: number
  format: BookFormat
  createdAt: string
}

const view = (f: typeof cloudFile.$inferSelect): CloudFileView => ({
  id: f.id,
  md5: f.md5,
  sizeBytes: f.sizeBytes,
  format: f.format,
  createdAt: f.createdAt.toISOString(),
})

export async function cloudUsage(db: Database, accountId: string) {
  const [row] = await db
    .select({
      usedBytes: sql<number>`coalesce(sum(${cloudFile.sizeBytes}), 0)::bigint`,
      files: sql<number>`count(*)::int`,
    })
    .from(cloudFile)
    .where(eq(cloudFile.accountId, accountId))
  return { usedBytes: Number(row?.usedBytes ?? 0), files: row?.files ?? 0, quotaBytes: env.CLOUD_QUOTA_BYTES }
}

/** O que já está ocupado mais o que está reservado por envios abertos. */
async function committedBytes(db: Database, accountId: string, exceptUploadId?: string): Promise<number> {
  const { usedBytes } = await cloudUsage(db, accountId)
  const [pending] = await db
    .select({ bytes: sql<number>`coalesce(sum(${uploadSession.sizeBytes}), 0)::bigint` })
    .from(uploadSession)
    .where(
      and(
        eq(uploadSession.accountId, accountId),
        isNull(uploadSession.completedAt),
        sql`${uploadSession.expiresAt} > now()`,
        exceptUploadId ? ne(uploadSession.id, exceptUploadId) : undefined,
      ),
    )
  return usedBytes + Number(pending?.bytes ?? 0)
}

/**
 * O disco do servidor é um só para todos os assinantes. A cota de cada um não
 * impede que a soma passe do disco; esta trava recusa o envio novo antes.
 */
const storageFull = () =>
  new DomainError(507, 'CLOUD_STORAGE_FULL', 'Pouco espaço livre no disco do servidor', {
    userMessage: 'Não conseguimos guardar este livro agora. Ele continua no seu aparelho, e tentamos de novo mais tarde.',
    retryAfterSeconds: 3600,
  })

/** O que se pode trocar nos testes: o leitor do espaço livre do disco. */
export type UploadDeps = { freeBytes: () => Promise<number> }
const defaultDeps: UploadDeps = { freeBytes: storageFreeBytes }

const quotaExceeded = (needed: number, available: number) =>
  new DomainError(413, 'CLOUD_QUOTA_EXCEEDED', 'Cota da nuvem excedida', {
    userMessage: 'Sua nuvem está cheia. Remova livros da nuvem para enviar este.',
    meta: { neededBytes: needed, availableBytes: Math.max(0, available) },
  })

export type StartUpload =
  | { status: 'exists'; file: CloudFileView }
  | { status: 'upload'; upload: UploadView }

export type UploadView = {
  id: string
  sizeBytes: number
  receivedBytes: number
  chunkMaxBytes: number
  expiresAt: string
}

const uploadView = (u: typeof uploadSession.$inferSelect): UploadView => ({
  id: u.id,
  sizeBytes: u.sizeBytes,
  receivedBytes: u.receivedBytes,
  chunkMaxBytes: env.UPLOAD_CHUNK_MAX_BYTES,
  expiresAt: u.expiresAt.toISOString(),
})

export async function startUpload(
  db: Database,
  accountId: string,
  input: { md5: string; sizeBytes: number; format: BookFormat },
  deps: UploadDeps = defaultDeps,
): Promise<StartUpload> {
  await requireCloudWrite(db, accountId)

  if (input.sizeBytes > env.MAX_BOOK_BYTES) {
    throw new DomainError(413, 'BOOK_TOO_LARGE', 'Arquivo acima do teto', {
      userMessage: 'Este arquivo é grande demais para a nuvem.',
      meta: { maxBytes: env.MAX_BOOK_BYTES },
    })
  }

  const [existing] = await db
    .select()
    .from(cloudFile)
    .where(and(eq(cloudFile.accountId, accountId), eq(cloudFile.md5, input.md5)))
    .limit(1)
  if (existing) return { status: 'exists', file: view(existing) }

  // O mesmo livro com envio aberto: devolve o mesmo, e o app retoma.
  const [open] = await db
    .select()
    .from(uploadSession)
    .where(
      and(
        eq(uploadSession.accountId, accountId),
        eq(uploadSession.md5, input.md5),
        isNull(uploadSession.completedAt),
        sql`${uploadSession.expiresAt} > now()`,
      ),
    )
    .limit(1)
  if (open && open.sizeBytes === input.sizeBytes && open.format === input.format) {
    return { status: 'upload', upload: uploadView(open) }
  }

  const [{ count }] = (await db
    .select({ count: sql<number>`count(*)::int` })
    .from(uploadSession)
    .where(
      and(
        eq(uploadSession.accountId, accountId),
        isNull(uploadSession.completedAt),
        sql`${uploadSession.expiresAt} > now()`,
      ),
    )) as [{ count: number }]
  if (count >= MAX_OPEN_UPLOADS) {
    throw errors.conflict('TOO_MANY_UPLOADS', 'Envios abertos demais', {
      userMessage: 'Espere os envios em andamento terminarem.',
    })
  }

  const committed = await committedBytes(db, accountId)
  if (committed + input.sizeBytes > env.CLOUD_QUOTA_BYTES) {
    throw quotaExceeded(input.sizeBytes, env.CLOUD_QUOTA_BYTES - committed)
  }

  // O que os envios abertos de todas as contas ainda vão gravar já está
  // prometido: conta como ocupado, senão dez envios grandes ao mesmo tempo
  // passariam juntos pela trava.
  const [promised] = await db
    .select({ bytes: sql<number>`coalesce(sum(${uploadSession.sizeBytes} - ${uploadSession.receivedBytes}), 0)::bigint` })
    .from(uploadSession)
    .where(and(isNull(uploadSession.completedAt), sql`${uploadSession.expiresAt} > now()`))
  const free = (await deps.freeBytes()) - Number(promised?.bytes ?? 0)
  if (free - input.sizeBytes < env.STORAGE_MIN_FREE_BYTES) throw storageFull()

  const [created] = await db
    .insert(uploadSession)
    .values({
      accountId,
      md5: input.md5,
      sizeBytes: input.sizeBytes,
      format: input.format,
      tempKey: randomUUID(),
      expiresAt: new Date(Date.now() + UPLOAD_TTL_MS),
    })
    .returning()
  return { status: 'upload', upload: uploadView(created!) }
}

async function ownUpload(db: Database, accountId: string, id: string) {
  const [row] = await db
    .select()
    .from(uploadSession)
    .where(and(eq(uploadSession.id, id), eq(uploadSession.accountId, accountId)))
    .limit(1)
  // Envio de outra conta responde igual a inexistente: não confirma que o id existe.
  if (!row || row.completedAt || row.expiresAt < new Date()) {
    throw errors.notFound('Envio', 'UPLOAD_NOT_FOUND', {
      userMessage: 'Este envio expirou. Comece de novo.',
    })
  }
  return row
}

export async function getUpload(db: Database, accountId: string, id: string): Promise<UploadView> {
  return uploadView(await ownUpload(db, accountId, id))
}

export async function appendPart(
  db: Database,
  accountId: string,
  id: string,
  offset: number,
  chunk: Buffer,
): Promise<UploadView> {
  if (chunk.length === 0) throw errors.invalid('UPLOAD_EMPTY_PART', 'Parte vazia')
  if (chunk.length > env.UPLOAD_CHUNK_MAX_BYTES) {
    throw new DomainError(413, 'UPLOAD_PART_TOO_LARGE', 'Parte acima do teto', {
      meta: { chunkMaxBytes: env.UPLOAD_CHUNK_MAX_BYTES },
    })
  }

  return db.transaction(async (tx) => {
    // A linha travada serializa duas partes do mesmo envio chegando juntas.
    const [row] = await tx
      .select()
      .from(uploadSession)
      .where(and(eq(uploadSession.id, id), eq(uploadSession.accountId, accountId)))
      .limit(1)
      .for('update')
    if (!row || row.completedAt || row.expiresAt < new Date()) {
      throw errors.notFound('Envio', 'UPLOAD_NOT_FOUND', { userMessage: 'Este envio expirou. Comece de novo.' })
    }

    if (offset !== row.receivedBytes) {
      throw errors.conflict('UPLOAD_OFFSET_MISMATCH', 'Offset diferente do recebido', {
        meta: { receivedBytes: row.receivedBytes },
      })
    }
    if (offset + chunk.length > row.sizeBytes) {
      throw errors.invalid('UPLOAD_OVERFLOW', 'Parte passa do tamanho declarado', {
        meta: { sizeBytes: row.sizeBytes },
      })
    }

    await appendChunk(row.tempKey, offset, chunk)
    const [updated] = await tx
      .update(uploadSession)
      .set({ receivedBytes: offset + chunk.length })
      .where(eq(uploadSession.id, id))
      .returning()
    return uploadView(updated!)
  })
}

/**
 * Fecha o envio: confere o MD5 do que chegou, o formato pelos bytes e a
 * ausência de DRM, e só então o livro entra na nuvem.
 *
 * Qualquer recusa apaga o envio inteiro: um arquivo que não passou não fica
 * ocupando cota nem disco.
 */
export async function completeUpload(db: Database, accountId: string, id: string): Promise<CloudFileView> {
  const row = await ownUpload(db, accountId, id)
  if (row.receivedBytes !== row.sizeBytes) {
    throw errors.conflict('UPLOAD_INCOMPLETE', 'Envio incompleto', {
      meta: { receivedBytes: row.receivedBytes, sizeBytes: row.sizeBytes },
    })
  }

  const discard = async () => {
    await removeUpload(row.tempKey)
    await db.delete(uploadSession).where(eq(uploadSession.id, row.id))
  }

  const scanner = row.format === 'pdf' ? createPdfScanner() : null
  const digest = await digestUpload(row.tempKey, scanner ? (c) => scanner.feed(c) : undefined)

  if (digest.md5 !== row.md5 || digest.size !== row.sizeBytes) {
    await discard()
    throw errors.invalid('UPLOAD_CHECKSUM_MISMATCH', 'MD5 do recebido não confere', {
      userMessage: 'O arquivo chegou corrompido. Tente enviar de novo.',
    })
  }

  const inspection = await inspectBook(
    { size: digest.size, read: (p, l) => readUploadRange(row.tempKey, p, l) },
    row.format,
    scanner?.verdict(),
  )
  if (!inspection.ok) {
    await discard()
    const userMessage =
      inspection.code === 'BOOK_DRM_PROTECTED'
        ? 'Este livro tem DRM e não pode ir para a nuvem.'
        : 'O conteúdo do arquivo não corresponde ao formato informado.'
    throw errors.invalid(inspection.code, inspection.reason, { userMessage })
  }

  // A assinatura pode ter acabado no meio de um envio longo.
  await requireCloudWrite(db, accountId)
  const committed = await committedBytes(db, accountId, row.id)
  if (committed + row.sizeBytes > env.CLOUD_QUOTA_BYTES) {
    await discard()
    throw quotaExceeded(row.sizeBytes, env.CLOUD_QUOTA_BYTES - committed)
  }

  /*
    Primeiro a linha do conteúdo, com `created_at` renovado — isso trava a
    linha contra a coleta (`collectBlobs`), que só apaga conteúdo sem dono há
    mais de uma hora e faz isso segurando a mesma linha. Só depois o arquivo
    vai para o lugar.
  */
  await db
    .insert(blob)
    .values({ sha256: digest.sha256, sizeBytes: digest.size, storageKey: digest.sha256 })
    .onConflictDoUpdate({ target: blob.sha256, set: { createdAt: new Date() } })
  await commitUpload(row.tempKey, digest.sha256)

  return db.transaction(async (tx) => {
    const [file] = await tx
      .insert(cloudFile)
      .values({ accountId, md5: row.md5, sha256: digest.sha256, sizeBytes: digest.size, format: inspection.format })
      .onConflictDoNothing({ target: [cloudFile.accountId, cloudFile.md5] })
      .returning()
    await tx.delete(uploadSession).where(eq(uploadSession.id, row.id))

    if (file) return view(file)
    // Dois envios do mesmo livro terminaram juntos: vale o que chegou antes.
    const [already] = await tx
      .select()
      .from(cloudFile)
      .where(and(eq(cloudFile.accountId, accountId), eq(cloudFile.md5, row.md5)))
    return view(already!)
  })
}

export async function cancelUpload(db: Database, accountId: string, id: string): Promise<void> {
  const row = await ownUpload(db, accountId, id)
  await removeUpload(row.tempKey)
  await db.delete(uploadSession).where(eq(uploadSession.id, row.id))
}

/**
 * Os livros da nuvem da conta. Sem título: título é dado da biblioteca e
 * chega pelo sync (coleção `book`, ligada pelo `md5`). Assim o desktop e a
 * web veem o que o celular enviou, com o nome que a pessoa deu.
 */
export async function listCloudFiles(db: Database, accountId: string): Promise<CloudFileView[]> {
  await requireCloudRead(db, accountId)
  const rows = await db.select().from(cloudFile).where(eq(cloudFile.accountId, accountId))
  return rows.map(view)
}

export async function removeCloudFile(db: Database, accountId: string, md5: string): Promise<void> {
  // Remover vale mesmo sem assinatura: liberar espaço e apagar dado é direito, não recurso.
  const removed = await db
    .delete(cloudFile)
    .where(and(eq(cloudFile.accountId, accountId), eq(cloudFile.md5, md5)))
    .returning({ id: cloudFile.id })
  if (removed.length === 0) throw errors.notFound('Livro na nuvem', 'CLOUD_FILE_NOT_FOUND')
}

export async function downloadUrl(db: Database, accountId: string, md5: string) {
  await requireCloudRead(db, accountId)
  const [file] = await db
    .select()
    .from(cloudFile)
    .where(and(eq(cloudFile.accountId, accountId), eq(cloudFile.md5, md5)))
    .limit(1)
  if (!file) throw errors.notFound('Livro na nuvem', 'CLOUD_FILE_NOT_FOUND')
  return { ...(await signDownloadUrl(accountId, file.id)), sizeBytes: file.sizeBytes, format: file.format }
}

/** O lado do download: o link ainda vale, e o livro ainda é daquela conta. */
export async function resolveDownload(db: Database, token: string) {
  const { accountId, cloudFileId } = await verifyDownloadToken(token)
  const [row] = await db
    .select({ storageKey: blob.storageKey, sizeBytes: cloudFile.sizeBytes, format: cloudFile.format })
    .from(cloudFile)
    .innerJoin(blob, eq(blob.sha256, cloudFile.sha256))
    .where(and(eq(cloudFile.id, cloudFileId), eq(cloudFile.accountId, accountId)))
    .limit(1)
  if (!row) throw errors.notFound('Livro na nuvem', 'CLOUD_FILE_NOT_FOUND')
  return row
}

/**
 * Apaga o conteúdo que nenhuma conta usa mais (exclusão de conta, livro
 * removido, nuvem vencida). Linha e arquivo saem na mesma transação, com a
 * linha travada — ver o comentário em `completeUpload`.
 */
export async function collectBlobs(db: Database): Promise<number> {
  const candidates = await db
    .select({ sha256: blob.sha256 })
    .from(blob)
    .where(
      /*
        Nomes escritos à mão, e não `${cloudFile.sha256}`: subconsulta
        correlacionada dentro de um `sql` do Drizzle não correlaciona (regra 8
        do Bardofolk) — a coluna sai sem a tabela, e a condição vira sempre
        verdadeira. O teste da coleta prova esta.
      */
      sql`blob.created_at < now() - interval '1 hour'
        and not exists (select 1 from cloud_file cf where cf.sha256 = blob.sha256)`,
    )
    .limit(500)

  let removed = 0
  for (const { sha256 } of candidates) {
    await db.transaction(async (tx) => {
      const [gone] = await tx
        .delete(blob)
        .where(
          sql`blob.sha256 = ${sha256} and blob.created_at < now() - interval '1 hour'
            and not exists (select 1 from cloud_file cf where cf.sha256 = ${sha256})`,
        )
        .returning({ storageKey: blob.storageKey })
      if (gone) {
        await removeBlob(gone.storageKey)
        removed++
      }
    })
  }
  return removed
}

/** Envios abandonados: a sessão e o arquivo parcial. */
export async function purgeStaleUploads(db: Database): Promise<number> {
  const stale = await db
    .delete(uploadSession)
    .where(sql`${uploadSession.expiresAt} < now()`)
    .returning({ tempKey: uploadSession.tempKey })
  for (const s of stale) await removeUpload(s.tempKey)
  return stale.length
}
