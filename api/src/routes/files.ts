/**
 * Livros na nuvem.
 *
 *   POST   /v1/uploads                  { md5, sizeBytes, format }
 *   GET    /v1/uploads/:id              quanto já chegou (para retomar)
 *   PUT    /v1/uploads/:id?offset=N     application/octet-stream, ≤ UPLOAD_CHUNK_MAX_BYTES
 *   POST   /v1/uploads/:id/complete
 *   DELETE /v1/uploads/:id
 *   GET    /v1/files                    os livros da nuvem (sem título: título vem do sync)
 *   POST   /v1/files/:md5/url           URL assinada de download (5 min)
 *   DELETE /v1/files/:md5
 *   GET    /v1/files/download?t=…       o download em si, sem sessão (a URL é a permissão)
 */

import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { db } from '../db/client.ts'
import { currentAccount, requireAccount } from '../auth/guard.ts'
import { env } from '../env.ts'
import { errors, ok } from '../lib/http.ts'
import {
  appendPart,
  cancelUpload,
  completeUpload,
  downloadUrl,
  getUpload,
  listCloudFiles,
  removeCloudFile,
  resolveDownload,
  startUpload,
} from '../modules/cloudFiles.ts'
import { readBlob } from '../storage/blobStore.ts'

const md5 = z.string().regex(/^[a-f0-9]{32}$/)
const idParam = z.object({ id: z.string().uuid() })
const md5Param = z.object({ md5 })
const startBody = z.object({
  md5,
  sizeBytes: z.number().int().positive(),
  format: z.enum(['pdf', 'epub', 'mobi', 'azw3', 'fb2', 'cbz', 'txt']),
})

const EXTENSION: Record<string, string> = {
  pdf: 'pdf', epub: 'epub', mobi: 'mobi', azw3: 'azw3', fb2: 'fb2', cbz: 'cbz', txt: 'txt',
}

export async function fileRoutes(app: FastifyInstance) {
  /*
    O corpo das partes chega cru. Multipart não serve aqui: cada parte é um
    pedaço de um arquivo só, na posição que o `offset` diz, e o boundary do
    multipart só acrescentaria parse e um lugar para o tamanho mentir.
  */
  app.addContentTypeParser(
    'application/octet-stream',
    { parseAs: 'buffer', bodyLimit: env.UPLOAD_CHUNK_MAX_BYTES },
    (_req, body, done) => done(null, body),
  )

  // O download é o único sem sessão: quem baixa em segundo plano não manda
  // cabeçalho, e a URL assinada já carrega a permissão.
  app.get('/v1/files/download', async (req, reply) => {
    const { t } = z.object({ t: z.string().min(20).max(2048) }).parse(req.query)
    const file = await resolveDownload(db, t)

    reply
      .header('content-type', 'application/octet-stream')
      // Nome genérico: o nome verdadeiro é dado da pessoa, e o app já o tem.
      .header('content-disposition', `attachment; filename="pinha-book.${EXTENSION[file.format]}"`)
      .header('cache-control', 'private, no-store')
      .header('accept-ranges', 'bytes')

    // Retomar download: um intervalo só (`bytes=N-` ou `bytes=N-M`).
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '')
    if (range) {
      const start = Number(range[1])
      const end = range[2] ? Math.min(Number(range[2]), file.sizeBytes - 1) : file.sizeBytes - 1
      if (start >= file.sizeBytes || start > end) {
        return reply.status(416).header('content-range', `bytes */${file.sizeBytes}`).send()
      }
      return reply
        .status(206)
        .header('content-range', `bytes ${start}-${end}/${file.sizeBytes}`)
        .header('content-length', String(end - start + 1))
        .send(readBlob(file.storageKey, { start, end }))
    }

    return reply.header('content-length', String(file.sizeBytes)).send(readBlob(file.storageKey))
  })

  await app.register(async (authed) => {
    authed.addHook('preHandler', requireAccount)

    authed.post('/v1/uploads', async (req) => {
      const body = startBody.parse(req.body)
      return ok(await startUpload(db, currentAccount(req).id, body))
    })

    authed.get('/v1/uploads/:id', async (req) => {
      const { id } = idParam.parse(req.params)
      return ok(await getUpload(db, currentAccount(req).id, id))
    })

    authed.put('/v1/uploads/:id', async (req) => {
      const { id } = idParam.parse(req.params)
      const { offset } = z.object({ offset: z.coerce.number().int().min(0) }).parse(req.query)
      if (!Buffer.isBuffer(req.body)) {
        throw errors.invalid('UPLOAD_BODY_REQUIRED', 'Mande a parte como application/octet-stream')
      }
      return ok(await appendPart(db, currentAccount(req).id, id, offset, req.body))
    })

    authed.post('/v1/uploads/:id/complete', async (req) => {
      const { id } = idParam.parse(req.params)
      return ok(await completeUpload(db, currentAccount(req).id, id))
    })

    authed.delete('/v1/uploads/:id', async (req, reply) => {
      const { id } = idParam.parse(req.params)
      await cancelUpload(db, currentAccount(req).id, id)
      return reply.status(204).send()
    })

    authed.get('/v1/files', async (req) => ok(await listCloudFiles(db, currentAccount(req).id)))

    authed.post('/v1/files/:md5/url', async (req) => {
      const { md5: hash } = md5Param.parse(req.params)
      return ok(await downloadUrl(db, currentAccount(req).id, hash))
    })

    authed.delete('/v1/files/:md5', async (req, reply) => {
      const { md5: hash } = md5Param.parse(req.params)
      await removeCloudFile(db, currentAccount(req).id, hash)
      return reply.status(204).send()
    })
  })
}
