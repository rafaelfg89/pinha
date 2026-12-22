/**
 * O motor da Pinha Cloud dos apps (`src/shared/cloudEngine.ts`, igual no celular) contra esta API
 * de verdade: envio em partes, retomada, recusas e download.
 *
 *   npm run test:cloud-engine     (precisa do banco local)
 *
 * O servidor escuta só em 127.0.0.1. Os tetos de teste vêm de src/test/setup.ts: partes de 64 KB
 * e nuvem de 200 KB.
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { after, before, describe, it } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { FastifyInstance } from 'fastify'
import { closeConnection } from '../src/db/client.ts'
import { createServer } from '../src/server.ts'
import { cleanupAccounts, device, googleToken, grantCloud, installProviderKeys, md5, pdf, trackAccount } from '../src/test/helpers.ts'
/*
  O motor é do app (src/shared, fora deste pacote). Importado pelo caminho, para o typecheck da API
  não compilar o código do app com as regras dela.
*/
type UploadCandidate = { md5: string; sizeBytes: number; format: string; title: string; ref: string }
type CloudTransport = {
  call<T>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<T>
  sendPart(uploadId: string, offset: number, length: number, book: UploadCandidate): Promise<{ receivedBytes: number }>
}
type Engine = {
  uploadBook(t: CloudTransport, book: UploadCandidate, keepGoing?: () => boolean): Promise<{ kind: string; [k: string]: unknown }>
  uploadQueue(
    t: CloudTransport,
    queue: UploadCandidate[],
    hooks: { keepGoing: () => boolean; onStored: (book: UploadCandidate) => void; onSkipped: (book: UploadCandidate, problem: string) => void },
  ): Promise<string>
  pendingUploads(local: UploadCandidate[], inCloud: Set<string>, skipped: Record<string, string>): UploadCandidate[]
  listCloudFiles(t: CloudTransport): Promise<Array<{ md5: string }>>
  downloadUrl(t: CloudTransport, md5: string): Promise<{ url: string }>
  removeCloudFile(t: CloudTransport, md5: string): Promise<void>
}
const engineFile = fileURLToPath(new URL('../../src/shared/cloudEngine.ts', import.meta.url))
const { uploadBook, uploadQueue, pendingUploads, listCloudFiles, downloadUrl, removeCloudFile } = (await import(pathToFileURL(engineFile).href)) as Engine

const root = fileURLToPath(new URL('../..', import.meta.url))
let server: FastifyInstance
let api = ''

class HttpError extends Error {
  readonly status: number
  readonly code: string
  readonly meta?: Record<string, unknown>
  constructor(status: number, code: string, meta?: Record<string, unknown>) {
    super(code)
    this.status = status
    this.code = code
    this.meta = meta
  }
}

async function unwrap<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T
  const json = (await res.json()) as { data?: T; error?: { code: string }; meta?: Record<string, unknown> }
  if (!res.ok) throw new HttpError(res.status, json.error?.code ?? 'UNKNOWN', json.meta)
  return json.data as T
}

/** Um aparelho: a sessão de uma conta e os arquivos que ele tem. */
function transport(token: string, files: Map<string, Buffer>, opts: { failAfterParts?: number; sent?: number[] } = {}): CloudTransport {
  let parts = 0
  return {
    call: async (method, path, body) =>
      unwrap(
        await fetch(`${api}${path}`, {
          method,
          headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
          body: body === undefined ? undefined : JSON.stringify(body),
        }),
      ),
    sendPart: async (id, offset, length, book) => {
      if (opts.failAfterParts !== undefined && parts >= opts.failAfterParts) throw new HttpError(0, 'NETWORK')
      parts++
      opts.sent?.push(length)
      const bytes = files.get(book.ref)!.subarray(offset, offset + length)
      return unwrap(
        await fetch(`${api}/v1/uploads/${id}?offset=${offset}`, {
          method: 'PUT',
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/octet-stream' },
          body: bytes,
        }),
      )
    },
  }
}

async function signIn(): Promise<{ id: string; token: string }> {
  const res = await fetch(`${api}/v1/auth/google`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ idToken: await googleToken({ sub: `cloud-engine-${Date.now()}-${Math.random()}` }), device: device('cld') }),
  })
  const data = await unwrap<{ accessToken: string; account: { id: string } }>(res)
  trackAccount(data.account.id)
  return { id: data.account.id, token: data.accessToken }
}

function book(name: string, bytes: Buffer): UploadCandidate {
  return { md5: md5(bytes), sizeBytes: bytes.length, format: 'pdf', title: name, ref: name }
}

before(async () => {
  await installProviderKeys()
  server = await createServer()
  await server.listen({ host: '127.0.0.1', port: 0 })
  api = `http://127.0.0.1:${(server.server.address() as AddressInfo).port}`
})

after(async () => {
  await cleanupAccounts()
  await server.close()
  await closeConnection()
})

describe('motor da Pinha Cloud', () => {
  it('é o mesmo arquivo nos dois apps', () => {
    const text = (f: string) => readFileSync(join(root, f), 'utf8').replace(/\r\n/g, '\n')
    assert.equal(text('src/shared/cloudEngine.ts'), text('mobile/src/data/cloudEngine.ts'))
  })

  it('a fila: só o que falta, sem repetir, menores primeiro', () => {
    const a = { md5: 'a'.repeat(32), sizeBytes: 30, format: 'pdf', title: 'A', ref: 'a' }
    const b = { md5: 'b'.repeat(32), sizeBytes: 10, format: 'pdf', title: 'B', ref: 'b' }
    const c = { md5: 'c'.repeat(32), sizeBytes: 20, format: 'pdf', title: 'C', ref: 'c' }
    const noHash = { md5: 'livro.pdf:123', sizeBytes: 5, format: 'pdf', title: 'D', ref: 'd' }
    const queue = pendingUploads([a, b, c, { ...b, ref: 'b2' }, noHash], new Set([c.md5]), { [a.md5]: 'protected' })
    assert.deepEqual(queue.map((x) => x.ref), ['b'])
  })

  it('sobe em partes, retoma depois de cair a rede e não sobe de novo o que já está lá', async () => {
    const { id, token } = await signIn()
    await grantCloud(id)
    const bytes = pdf('', 150_000)
    const files = new Map([['grande', bytes]])
    const item = book('grande', bytes)

    // A rede cai depois da primeira parte.
    assert.deepEqual(await uploadBook(transport(token, files, { failAfterParts: 1 }), item), { kind: 'retry' })

    const sent: number[] = []
    const done = await uploadBook(transport(token, files, { sent }), item)
    assert.equal(done.kind, 'stored')
    assert.equal(sent.reduce((s, n) => s + n, 0), bytes.length - 65536, 'retomou de onde parou, sem reenviar a primeira parte')

    const again: number[] = []
    const second = await uploadBook(transport(token, files, { sent: again }), item)
    assert.equal(second.kind, 'stored')
    assert.equal(again.length, 0, 'já estava na nuvem: nenhum byte enviado')

    const t = transport(token, files)
    const listed = await listCloudFiles(t)
    assert.deepEqual(listed.map((f) => f.md5), [item.md5])

    const link = await downloadUrl(t, item.md5)
    // A URL vem com o endereço público da API (PUBLIC_API_URL); aqui o servidor é outra porta.
    const signed = new URL(link.url)
    const response = await fetch(`${api}${signed.pathname}${signed.search}`)
    const downloaded = Buffer.from(await response.arrayBuffer())
    assert.equal(response.status, 200, `${link.url.slice(0, 40)} ${downloaded.subarray(0, 120).toString()}`)
    assert.ok(downloaded.equals(bytes), 'o arquivo baixado é o mesmo que subiu')

    await removeCloudFile(t, item.md5)
    assert.deepEqual(await listCloudFiles(t), [])
  })

  it('livro protegido fica de fora, e a fila segue com os outros', async () => {
    const { id, token } = await signIn()
    await grantCloud(id)
    const locked = pdf('2 0 obj << /Filter /EBX_HANDLER /V 4 >> endobj\ntrailer << /Encrypt 2 0 R >>')
    const free = pdf('% livre')
    const files = new Map([['trancado', locked], ['livre', free]])
    const stored: string[] = []
    const skipped: Array<[string, string]> = []
    const result = await uploadQueue(transport(token, files), [book('trancado', locked), book('livre', free)], {
      keepGoing: () => true,
      onStored: (b) => stored.push(b.ref),
      onSkipped: (b, problem) => skipped.push([b.ref, problem]),
    })
    assert.equal(result, 'done')
    assert.deepEqual(skipped, [['trancado', 'protected']])
    assert.deepEqual(stored, ['livre'])
  })

  it('nuvem cheia para a fila; sem assinatura ou só para baixar, nada sobe', async () => {
    const { id, token } = await signIn()
    await grantCloud(id)
    const first = pdf('% um', 120_000)
    const second = pdf('% dois', 120_000)
    const third = pdf('% três')
    const files = new Map([['um', first], ['dois', second], ['tres', third]])
    const stored: string[] = []
    const result = await uploadQueue(transport(token, files), [book('um', first), book('dois', second), book('tres', third)], {
      keepGoing: () => true,
      onStored: (b) => stored.push(b.ref),
      onSkipped: () => assert.fail('nada deveria ficar de fora'),
    })
    assert.equal(result, 'full')
    assert.deepEqual(stored, ['um'], 'parou no primeiro que não coube, sem tentar o resto')

    const free = await signIn()
    assert.deepEqual(await uploadBook(transport(free.token, files), book('tres', third)), { kind: 'stopped' })

    const ended = await signIn()
    await grantCloud(ended.id, 10)
    assert.deepEqual(await uploadBook(transport(ended.token, files), book('tres', third)), { kind: 'stopped' })
  })

  it('o app pode parar no meio, e o próximo envio continua dali', async () => {
    const { id, token } = await signIn()
    await grantCloud(id)
    const bytes = pdf('% pausa', 140_000)
    const files = new Map([['pausa', bytes]])
    let parts = 0
    const paused = await uploadBook(transport(token, files, { sent: { push: () => parts++ } as unknown as number[] }), book('pausa', bytes), () => parts < 1)
    assert.deepEqual(paused, { kind: 'retry' })
    const sent: number[] = []
    assert.equal((await uploadBook(transport(token, files, { sent }), book('pausa', bytes))).kind, 'stored')
    assert.equal(sent.reduce((s, n) => s + n, 0), bytes.length - 65536)
  })
})
