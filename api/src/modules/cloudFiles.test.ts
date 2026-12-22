/**
 * Livros na nuvem: o envio em partes, a retomada, a desduplicação e a cota.
 *
 * Os casos que importam para segurança: o MD5 declarado precisa bater com os
 * bytes; conta B nunca ganha o livro da conta A só por saber o hash; DRM e
 * formato trocado não entram; a URL assinada não abre o livro de outra conta.
 */

import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { eq, sql } from 'drizzle-orm'
import { closeConnection, db } from '../db/client.ts'
import { blob, cloudFile, uploadSession } from '../db/schema.ts'
import { env } from '../env.ts'
import { DomainError } from '../lib/http.ts'
import { storageFreeBytes } from '../storage/blobStore.ts'
import { signDownloadUrl } from '../storage/signedUrl.ts'
import { cleanupAccounts, grantCloud, makeAccount, md5, pdf, sha256 } from '../test/helpers.ts'
import {
  appendPart,
  cancelUpload,
  collectBlobs,
  completeUpload,
  downloadUrl,
  getUpload,
  resolveDownload,
  startUpload,
} from './cloudFiles.ts'

const code = (c: string) => (e: unknown) => {
  assert.ok(e instanceof DomainError, String(e))
  assert.equal(e.code, c)
  return true
}

/** Envia um arquivo inteiro em partes de até 64 KB, como o app faria. */
async function upload(accountId: string, bytes: Buffer, format: 'pdf' | 'epub' = 'pdf', declaredMd5 = md5(bytes)) {
  const start = await startUpload(db, accountId, { md5: declaredMd5, sizeBytes: bytes.length, format })
  if (start.status === 'exists') return start.file
  const { id, chunkMaxBytes } = start.upload
  for (let offset = 0; offset < bytes.length; offset += chunkMaxBytes) {
    await appendPart(db, accountId, id, offset, bytes.subarray(offset, offset + chunkMaxBytes))
  }
  return completeUpload(db, accountId, id)
}

let alice: string
let bob: string
let free: string

describe('livros na nuvem', () => {
  before(async () => {
    alice = await makeAccount()
    bob = await makeAccount()
    free = await makeAccount()
    await grantCloud(alice)
    await grantCloud(bob)
  })
  after(cleanupAccounts)

  it('sem assinatura, não envia', async () => {
    await assert.rejects(startUpload(db, free, { md5: 'a'.repeat(32), sizeBytes: 10, format: 'pdf' }), code('CLOUD_REQUIRED'))
  })

  it('envia em partes, retoma de onde parou e confere o MD5', async () => {
    const book = pdf('', 150_000)
    const start = await startUpload(db, alice, { md5: md5(book), sizeBytes: book.length, format: 'pdf' })
    assert.equal(start.status, 'upload')
    const { id } = start.status === 'upload' ? start.upload : (null as never)

    await appendPart(db, alice, id, 0, book.subarray(0, 65_536))
    // A rede caiu; o app pergunta quanto chegou.
    assert.equal((await getUpload(db, alice, id)).receivedBytes, 65_536)

    // Parte repetida (offset velho): recusada com o número certo.
    await assert.rejects(appendPart(db, alice, id, 0, book.subarray(0, 100)), (e: unknown) => {
      code('UPLOAD_OFFSET_MISMATCH')(e)
      assert.equal((e as DomainError).meta?.receivedBytes, 65_536)
      return true
    })

    // O mesmo livro pedido de novo devolve o mesmo envio, para retomar.
    const again = await startUpload(db, alice, { md5: md5(book), sizeBytes: book.length, format: 'pdf' })
    assert.equal(again.status === 'upload' && again.upload.id, id)

    await appendPart(db, alice, id, 65_536, book.subarray(65_536, 131_072))
    await appendPart(db, alice, id, 131_072, book.subarray(131_072))
    const file = await completeUpload(db, alice, id)
    assert.equal(file.sizeBytes, book.length)

    const [stored] = await db.select().from(cloudFile).where(eq(cloudFile.id, file.id))
    assert.equal(stored!.sha256, sha256(book), 'o SHA-256 é o que o servidor calculou')
  })

  it('o mesmo livro na mesma conta não sobe de novo', async () => {
    const book = pdf('dedup-mesma-conta')
    await upload(alice, book)
    const second = await startUpload(db, alice, { md5: md5(book), sizeBytes: book.length, format: 'pdf' })
    assert.equal(second.status, 'exists')
  })

  it('outra conta com o mesmo hash precisa enviar os bytes — e o disco guarda uma vez', async () => {
    const book = pdf('dedup-entre-contas')
    await upload(alice, book)

    const bobStart = await startUpload(db, bob, { md5: md5(book), sizeBytes: book.length, format: 'pdf' })
    assert.equal(bobStart.status, 'upload', 'saber o hash não dá o livro a ninguém')

    await upload(bob, book)
    const blobs = await db.select().from(blob).where(eq(blob.sha256, sha256(book)))
    assert.equal(blobs.length, 1)
    const owners = await db.select().from(cloudFile).where(eq(cloudFile.sha256, sha256(book)))
    assert.equal(owners.length, 2)
  })

  it('MD5 declarado que não bate com os bytes: recusado e descartado', async () => {
    const book = pdf('md5-errado')
    await assert.rejects(upload(alice, book, 'pdf', 'f'.repeat(32)), code('UPLOAD_CHECKSUM_MISMATCH'))
    const open = await db.select().from(uploadSession).where(eq(uploadSession.md5, 'f'.repeat(32)))
    assert.equal(open.length, 0, 'o envio recusado não fica ocupando cota')
  })

  it('PDF com DRM da Adobe não entra; com senha comum entra', async () => {
    await assert.rejects(upload(alice, pdf('2 0 obj << /Filter /EBX_HANDLER /V 4 >> endobj trailer << /Encrypt 2 0 R >>')), code('BOOK_DRM_PROTECTED'))
    const withPassword = await upload(alice, pdf('2 0 obj << /Filter /Standard /V 2 /R 3 >> endobj trailer << /Encrypt 2 0 R >>'))
    assert.equal(withPassword.format, 'pdf')
  })

  it('formato declarado que não bate com os bytes: recusado', async () => {
    await assert.rejects(upload(alice, Buffer.from('MZ' + 'x'.repeat(100)), 'pdf'), code('BOOK_FORMAT_MISMATCH'))
    await assert.rejects(upload(alice, pdf('não sou epub'), 'epub'), code('BOOK_FORMAT_MISMATCH'))
  })

  it('a cota conta o que está guardado e o que está a caminho', async () => {
    // Cota de teste: 200 000 bytes. A Alice já usou parte dela.
    await assert.rejects(startUpload(db, alice, { md5: 'e'.repeat(32), sizeBytes: 199_000, format: 'pdf' }), code('CLOUD_QUOTA_EXCEEDED'))
  })

  it('disco do servidor quase cheio: o envio novo é recusado com 507, antes de gravar', async () => {
    const floor = env.STORAGE_MIN_FREE_BYTES
    const first = { md5: 'f'.repeat(32), sizeBytes: 20_000, format: 'pdf' as const }
    const isFull = (e: unknown) => {
      assert.ok(e instanceof DomainError, String(e))
      assert.deepEqual([e.status, e.code], [507, 'CLOUD_STORAGE_FULL'])
      assert.ok(e.userMessage)
      return true
    }

    // O leitor de verdade funciona no disco de quem roda.
    assert.ok((await storageFreeBytes()) > 0)

    // Sobraria um byte a menos que o piso.
    await assert.rejects(startUpload(db, bob, first, { freeBytes: async () => floor + first.sizeBytes - 1 }), isFull)
    const opened = await db.select().from(uploadSession).where(sql`${uploadSession.accountId} = ${bob} and ${uploadSession.md5} = ${first.md5}`)
    assert.equal(opened.length, 0, 'nenhum envio aberto')

    // Com folga, abre; e o que esse envio ainda vai gravar conta como ocupado
    // para o próximo, mesmo que o disco ainda não tenha mudado.
    const roomy = async () => 10 * 1024 ** 4
    const started = await startUpload(db, bob, first, { freeBytes: roomy })
    assert.equal(started.status, 'upload')
    try {
      const second = { md5: '0'.repeat(32), sizeBytes: 20_000, format: 'pdf' as const }
      const diskBeforeBoth = floor + first.sizeBytes + second.sizeBytes - 1
      await assert.rejects(startUpload(db, bob, second, { freeBytes: async () => diskBeforeBoth }), isFull)
    } finally {
      if (started.status === 'upload') await cancelUpload(db, bob, started.upload.id)
    }
  })

  it('a URL assinada abre o livro da conta, e só dela', async () => {
    const book = pdf('download')
    const file = await upload(bob, book)
    const { url } = await downloadUrl(db, bob, file.md5)
    const token = new URL(url).searchParams.get('t')!
    const resolved = await resolveDownload(db, token)
    assert.equal(resolved.sizeBytes, book.length)

    // Um link forjado com o id do arquivo do Bob em nome da Alice não abre nada.
    const forged = new URL((await signDownloadUrl(alice, file.id)).url).searchParams.get('t')!
    await assert.rejects(resolveDownload(db, forged), code('CLOUD_FILE_NOT_FOUND'))
    // E um link adulterado não passa da assinatura. Troca um caractere do meio
    // dela: o último carrega bits que o base64url descarta, e trocá-lo às
    // vezes não mudava nada (o teste falhava de vez em quando).
    const [head, body, signature] = token.split('.') as [string, string, string]
    const i = Math.floor(signature.length / 2)
    const tampered = `${head}.${body}.${signature.slice(0, i)}${signature[i] === 'A' ? 'B' : 'A'}${signature.slice(i + 1)}`
    await assert.rejects(resolveDownload(db, tampered), code('DOWNLOAD_LINK_INVALID'))
  })

  it('a coleta apaga o conteúdo que ninguém usa mais, e só ele', async () => {
    const book = pdf('coleta')
    const file = await upload(alice, book)
    await db.delete(cloudFile).where(eq(cloudFile.id, file.id))
    await db.update(blob).set({ createdAt: sql`now() - interval '2 hours'` }).where(eq(blob.sha256, sha256(book)))

    // Um conteúdo que ainda tem dono, envelhecido do mesmo jeito, não pode sair.
    const kept = await upload(bob, pdf('mantido'))
    const [keptRow] = await db.select().from(cloudFile).where(eq(cloudFile.id, kept.id))
    await db.update(blob).set({ createdAt: sql`now() - interval '2 hours'` }).where(eq(blob.sha256, keptRow!.sha256))

    await collectBlobs(db)
    assert.equal((await db.select().from(blob).where(eq(blob.sha256, sha256(book)))).length, 0)
    assert.equal((await db.select().from(blob).where(eq(blob.sha256, keptRow!.sha256))).length, 1)
  })
})

after(closeConnection)
