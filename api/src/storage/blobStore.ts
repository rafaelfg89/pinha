/**
 * Onde moram os bytes dos livros: no disco do servidor, fora de qualquer pasta
 * servida como estática.
 *
 * Disco e não um bucket porque a hospedagem é a mesma do Bardofolk (Node na
 * Hostinger) e um bucket seria mais uma conta, mais uma chave e mais um
 * terceiro com os livros das pessoas. A interface é pequena de propósito —
 * `append`, `digest`, `commit`, `read`, `remove` — para que trocar por um
 * armazenamento compatível com S3 mexa só neste arquivo.
 *
 *   <STORAGE_DIR>/uploads/<id>.part          envio em andamento
 *   <STORAGE_DIR>/blobs/ab/cd/<sha256>       conteúdo, endereçado pelo hash
 *
 * Nenhum nome de arquivo do usuário chega ao disco: o caminho é feito só de
 * UUID e hash, então não há travessia de diretório possível.
 */

import { createHash } from 'node:crypto'
import { createReadStream, type ReadStream } from 'node:fs'
import { mkdir, open, readdir, rename, rm, stat, statfs, truncate } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { env } from '../env.ts'

const root = resolve(env.STORAGE_DIR)
const uploadsDir = join(root, 'uploads')
const blobsDir = join(root, 'blobs')

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const SHA256 = /^[0-9a-f]{64}$/

function uploadPath(tempKey: string): string {
  if (!UUID.test(tempKey)) throw new Error('chave de envio inválida')
  return join(uploadsDir, `${tempKey}.part`)
}

function blobPath(storageKey: string): string {
  if (!SHA256.test(storageKey)) throw new Error('chave de conteúdo inválida')
  return join(blobsDir, storageKey.slice(0, 2), storageKey.slice(2, 4), storageKey)
}

export async function ensureStorage(): Promise<void> {
  await mkdir(uploadsDir, { recursive: true })
  await mkdir(blobsDir, { recursive: true })
}

/** Bytes livres para este processo no disco que guarda STORAGE_DIR. */
export async function storageFreeBytes(): Promise<number> {
  await mkdir(root, { recursive: true })
  const fs = await statfs(root)
  return fs.bavail * fs.bsize
}

/**
 * Grava uma parte no fim do envio. `offset` é o que o banco diz que já
 * chegou; se o arquivo tem mais que isso (o processo caiu depois de gravar e
 * antes de o banco registrar), o excesso é cortado — o banco é a verdade.
 */
export async function appendChunk(tempKey: string, offset: number, chunk: Buffer): Promise<void> {
  const path = uploadPath(tempKey)
  await mkdir(uploadsDir, { recursive: true })

  const size = await stat(path).then((s) => s.size, () => 0)
  if (size < offset) throw new Error('arquivo de envio menor que o registrado')
  if (size > offset) await truncate(path, offset)

  const handle = await open(path, 'a')
  try {
    await handle.write(chunk)
    await handle.sync()
  } finally {
    await handle.close()
  }
}

export type Digest = { md5: string; sha256: string; size: number }

/**
 * Lê o envio inteiro uma vez, calculando MD5 e SHA-256, e entrega cada pedaço
 * a `inspect` (a varredura de DRM do PDF aproveita a mesma passada).
 */
export async function digestUpload(tempKey: string, inspect?: (chunk: Buffer) => void): Promise<Digest> {
  const md5 = createHash('md5')
  const sha256 = createHash('sha256')
  let size = 0
  for await (const chunk of createReadStream(uploadPath(tempKey), { highWaterMark: 1024 * 1024 })) {
    const buf = chunk as Buffer
    md5.update(buf)
    sha256.update(buf)
    size += buf.length
    inspect?.(buf)
  }
  return { md5: md5.digest('hex'), sha256: sha256.digest('hex'), size }
}

/** Lê `length` bytes a partir de `position` do envio. Para a inspeção de formato. */
export async function readUploadRange(tempKey: string, position: number, length: number): Promise<Buffer> {
  const handle = await open(uploadPath(tempKey), 'r')
  try {
    const buf = Buffer.alloc(length)
    const { bytesRead } = await handle.read(buf, 0, length, position)
    return buf.subarray(0, bytesRead)
  } finally {
    await handle.close()
  }
}

/**
 * Transforma o envio em conteúdo. Se o conteúdo já existe (outra conta enviou
 * os mesmos bytes), o envio é descartado e o existente vale.
 */
export async function commitUpload(tempKey: string, sha256: string): Promise<string> {
  const target = blobPath(sha256)
  const exists = await stat(target).then(() => true, () => false)
  if (exists) {
    await rm(uploadPath(tempKey), { force: true })
  } else {
    await mkdir(join(blobsDir, sha256.slice(0, 2), sha256.slice(2, 4)), { recursive: true })
    await rename(uploadPath(tempKey), target)
  }
  return sha256
}

export async function removeUpload(tempKey: string): Promise<void> {
  await rm(uploadPath(tempKey), { force: true })
}

export async function removeBlob(storageKey: string): Promise<void> {
  await rm(blobPath(storageKey), { force: true })
}

export function readBlob(storageKey: string, range?: { start: number; end: number }): ReadStream {
  return createReadStream(blobPath(storageKey), range)
}

/** Envios que o banco já não conhece (sessão expirada e apagada). Para a limpeza. */
export async function listUploadKeys(): Promise<string[]> {
  const names = await readdir(uploadsDir).catch(() => [] as string[])
  return names.filter((n) => n.endsWith('.part')).map((n) => n.slice(0, -5))
}
