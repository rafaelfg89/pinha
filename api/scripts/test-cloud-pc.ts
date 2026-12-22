/**
 * A Pinha Cloud do app do Windows de ponta a ponta: dois computadores na mesma conta, com o código de
 * verdade do app (src/main/services/cloud.ts e companhia), conversando por esta API.
 *
 *   npm run test:cloud-pc        (precisa do banco local e das dependências do app do Windows)
 *
 * Só o Electron é trocado. O servidor escuta só em 127.0.0.1.
 */

import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, it } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { FastifyInstance } from 'fastify'
import { closeConnection } from '../src/db/client.ts'
import { createServer } from '../src/server.ts'
import { cleanupAccounts, googleToken, grantCloud, installProviderKeys, md5, pdf, trackAccount } from '../src/test/helpers.ts'

const root = fileURLToPath(new URL('../..', import.meta.url))
const { build } = createRequire(join(root, 'mobile/package.json'))('esbuild')
const dir = mkdtempSync(join(tmpdir(), 'pinha-cloud-pc-'))
const person = `cloud-pc-${Date.now()}`
const banner = { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" }

let server: FastifyInstance
let api = ''
let accountId = ''

type Pc = any

async function openPc(name: string): Promise<Pc> {
  const userData = mkdtempSync(join(dir, `${name}-`))
  const key = `__${name}`
  const sent: Array<[string, any]> = []
  /** Troca a rede só do download do arquivo (para cortar a conexão no meio, por exemplo). */
  const net: { onDownload: null | ((url: string, init?: RequestInit) => Promise<Response>) } = { onDownload: null }
  ;(globalThis as any)[key] = {
    // O link assinado leva o endereço público da API; aqui o servidor é outra porta.
    fetch: (url: string, init?: RequestInit) => {
      const u = new URL(url)
      if (u.pathname !== '/v1/files/download') return fetch(url, init)
      const local = `${api}${u.pathname}${u.search}`
      return net.onDownload ? net.onDownload(local, init) : fetch(local, init)
    },
    app: { isPackaged: false, getPath: () => userData, getVersion: () => '0.1.0', getLocale: () => 'pt-BR', on() {} },
    safeStorage: { isEncryptionAvailable: () => true, encryptString: (s: string) => Buffer.from(s), decryptString: (b: Buffer) => b.toString() },
    shell: { openExternal: async () => {} },
    BrowserWindow: class {},
  }
  const outfile = join(dir, `${name}.mjs`)
  await build({
    stdin: {
      contents: `export * as database from './src/main/db'
export * as account from './src/main/services/account'
export * as sync from './src/main/services/sync'
export * as cloud from './src/main/services/cloud'
export * as library from './src/main/services/library'
export * as settings from './src/main/services/settings'`,
      resolveDir: root,
      loader: 'ts',
    },
    absWorkingDir: root,
    alias: { '@shared': join(root, 'src/shared') },
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'error',
    banner,
    define: { fetch: `globalThis.${key}.fetch`, 'import.meta.env': '{}', 'process.env': JSON.stringify({ PINHA_API_URL: api, PINHA_GOOGLE_CLIENT_ID: 'desktop' }) },
    plugins: [
      {
        name: 'electron',
        setup(b: any) {
          b.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'stub' }))
          b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
            contents: ['app', 'safeStorage', 'shell', 'BrowserWindow', 'Notification', 'powerMonitor', 'nativeImage'].map((k) => `export const ${k} = globalThis.${key}.${k}`).join('\n'),
          }))
        },
      },
    ],
  })
  const pc = await import(pathToFileURL(outfile).href)
  pc.database.openDb()
  const res = await fetch(`${api}/v1/auth/google`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ idToken: await googleToken({ sub: person }), device: { deviceId: `cloud-pc-${name}-0001`, platform: 'windows', appVersion: '0.1.0' } }),
  })
  const session = ((await res.json()) as any).data
  trackAccount(session.account.id)
  accountId = session.account.id
  pc.settings.setRaw('account_refresh', Buffer.from(session.refreshToken).toString('base64'))
  pc.settings.setRaw('account', JSON.stringify({ id: session.account.id, email: null, providers: ['google'], createdAt: 0, plan: 'free' }))
  pc.account.initAccount(() => {})
  pc.account.acceptTerms()
  pc.cloud.initCloud(() => ({ isDestroyed: () => false, webContents: { send: (channel: string, payload: unknown) => sent.push([channel, payload]) } }))
  return { ...pc, sent, userData, net }
}

type Call = { range: string | null; status: number; served: number }

/** Passa o download adiante contando os bytes; com `cut`, a conexão cai depois de tantos bytes. */
function watchDownloads(pc: Pc, calls: Call[], options: { cut?: number; dropRange?: boolean } = {}): void {
  pc.net.onDownload = async (url: string, init?: RequestInit) => {
    const headers = new Headers(init?.headers)
    if (options.dropRange) headers.delete('range')
    const res = await fetch(url, { ...init, headers })
    const call: Call = { range: headers.get('range'), status: res.status, served: 0 }
    calls.push(call)
    const cut = calls.length === 1 && options.cut ? options.cut : Infinity
    const reader = res.body!.getReader()
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        const { done, value } = await reader.read()
        if (done) return controller.close()
        const room = cut - call.served
        if (value.length <= room) {
          call.served += value.length
          return controller.enqueue(value)
        }
        if (room > 0) controller.enqueue(value.subarray(0, room))
        call.served += room
        // Dá tempo de o que chegou ir para o disco, e a conexão cai.
        await new Promise((r) => setTimeout(r, 100))
        await reader.cancel()
        controller.error(new Error('a conexão caiu'))
      },
    })
    return new Response(body, { status: res.status, headers: res.headers })
  }
}

/** A sobe um livro novo e B passa a vê-lo na nuvem, ainda sem o arquivo. */
async function shareBook(a: Pc, b: Pc, bytes: Buffer, name: string): Promise<{ id: string; dest: string; part: string }> {
  await importBook(a, bytes, `${name}.pdf`)
  await a.cloud.cloudNow()
  await a.sync.syncNow()
  await b.sync.syncNow()
  await b.cloud.cloudNow()
  const remote = b.cloud.cloudState().remote.find((d: any) => d.title.toLowerCase().includes(name))
  assert.ok(remote, `${name} aparece em B, na nuvem`)
  const dest = join(b.userData, 'livros', `${md5(bytes)}.pdf`)
  return { id: remote.id, dest, part: `${dest}.part` }
}

async function importBook(pc: Pc, bytes: Buffer, name: string): Promise<string> {
  const path = join(dir, name)
  writeFileSync(path, bytes)
  const [doc] = await pc.library.importPaths([path])
  return doc.id
}

const notices = (pc: Pc) => pc.sent.filter(([c]: [string]) => c === 'cloud:notice').map(([, n]: [string, any]) => n)

describe('Pinha Cloud no Windows', () => {
  let a: Pc
  let b: Pc

  before(async () => {
    await installProviderKeys()
    server = await createServer()
    await server.listen({ host: '127.0.0.1', port: 0 })
    api = `http://127.0.0.1:${(server.server.address() as AddressInfo).port}`
    a = await openPc('pcA')
    b = await openPc('pcB')
  })
  after(async () => {
    a?.cloud.stopCloud()
    b?.cloud.stopCloud()
    a?.database.closeDb()
    b?.database.closeDb()
    await cleanupAccounts()
    await server.close()
    await closeConnection()
    rmSync(dir, { recursive: true, force: true })
  })

  it('sem assinatura, nada sobe e a estante não muda', async () => {
    await importBook(a, pdf('% sem nuvem'), 'sem-nuvem.pdf')
    await a.account.refreshAccount()
    await a.cloud.cloudNow()
    const state = a.cloud.cloudState()
    assert.equal(state.mode, 'none')
    assert.equal(state.files, 0)
  })

  it('com a assinatura, o livro sobe sozinho e aparece no outro computador, que baixa ao abrir', async () => {
    await grantCloud(accountId)
    await a.account.refreshAccount()
    assert.equal(a.account.accountState().account.cloud.mode, 'full')
    const bytes = pdf('% Walden', 90_000)
    const id = await importBook(a, bytes, 'walden.pdf')
    await a.cloud.cloudNow()
    let state = a.cloud.cloudState()
    assert.ok(state.storedDocIds.includes(id), 'o livro de A está na nuvem')
    assert.ok(state.files >= 2, 'os dois livros de A subiram')
    assert.ok(a.account.accountState().account.cloud.usage.usedBytes >= bytes.length, 'o uso da conta foi atualizado')

    await a.sync.syncNow()
    await b.sync.syncNow()
    await b.account.refreshAccount()
    await b.cloud.cloudNow()
    state = b.cloud.cloudState()
    const remote = state.remote.find((d: any) => d.title.toLowerCase().includes('walden'))
    assert.ok(remote, 'o livro de A aparece em B, na nuvem')
    assert.equal(b.library.listDocuments().some((d: any) => d.id === remote.id), false, 'ainda sem arquivo em B')

    const opened = await b.cloud.downloadBook(remote.id)
    assert.equal(opened, remote.id, 'o mesmo livro, com a leitura de onde estava')
    assert.ok(existsSync(join(b.userData, 'livros', `${md5(bytes)}.pdf`)), 'o arquivo fica na pasta do Pinha Book')
    assert.ok(b.library.listDocuments().some((d: any) => d.id === remote.id), 'agora está na estante de B')
    assert.equal(b.cloud.cloudState().remote.some((d: any) => d.id === remote.id), false)
    assert.ok(b.sent.some(([c, s]: [string, any]) => c === 'cloud:changed' && s.downloads[remote.id] !== undefined), 'a tela viu o andamento')
  })

  it('tirar da nuvem não apaga o arquivo, e nenhum computador volta a subir o livro sozinho', async () => {
    const [doc] = a.library.listDocuments().filter((d: any) => d.title.toLowerCase().includes('walden'))
    await a.cloud.removeFromCloud(doc.id)
    assert.equal(a.cloud.cloudState().storedDocIds.includes(doc.id), false)
    assert.ok(a.cloud.cloudState().keptOffDocIds.includes(doc.id), 'A marca o livro como fora da nuvem')
    await a.cloud.cloudNow()
    assert.equal(a.cloud.cloudState().storedDocIds.includes(doc.id), false, 'A não sobe de novo')
    assert.ok(existsSync(doc.filePath))

    // B também tem o arquivo (baixou antes): a marca chega pelo sync, e B não sobe o livro de novo.
    await a.sync.syncNow()
    await b.sync.syncNow()
    const inB = b.library.listDocuments().find((d: any) => d.title.toLowerCase().includes('walden'))
    assert.ok(b.cloud.cloudState().keptOffDocIds.includes(inB.id), 'a marca chegou em B')
    await b.cloud.cloudNow()
    assert.equal(b.cloud.cloudState().storedDocIds.includes(inB.id), false, 'B não sobe de novo')

    // "Guardar na nuvem" desfaz: o livro sobe na próxima volta.
    b.cloud.keepInCloud(inB.id)
    await b.cloud.cloudNow()
    assert.ok(b.cloud.cloudState().storedDocIds.includes(inB.id), 'voltou para a nuvem')
    await b.sync.syncNow()
    await a.sync.syncNow()
    assert.equal(a.cloud.cloudState().keptOffDocIds.includes(doc.id), false, 'e a marca saiu em A também')
  })

  it('download interrompido continua de onde parou, sem baixar de novo o que já chegou', async () => {
    const bytes = pdf('% casmurro', 30_000)
    const book = await shareBook(a, b, bytes, 'casmurro')
    const calls: Call[] = []
    watchDownloads(b, calls, { cut: 12_000 })
    try {
      await assert.rejects(b.cloud.downloadBook(book.id), 'a conexão caiu no meio')
      assert.equal(existsSync(book.dest), false)
      assert.ok(existsSync(book.part), 'o que chegou ficou guardado')
      const kept = statSync(book.part).size
      assert.ok(kept > 0 && kept <= 12_000, `pedaço guardado: ${kept} bytes`)
      assert.ok(b.cloud.cloudState().remote.some((d: any) => d.id === book.id), 'continua na nuvem, para tentar de novo')

      assert.equal(await b.cloud.downloadBook(book.id), book.id)
      assert.equal(calls.length, 2)
      assert.deepEqual(calls[1], { range: `bytes=${kept}-`, status: 206, served: bytes.length - kept }, 'só o que faltava veio')
      assert.deepEqual(readFileSync(book.dest), bytes, 'o arquivo montado é o da nuvem')
      assert.equal(existsSync(book.part), false)
      assert.ok(b.library.listDocuments().some((d: any) => d.id === book.id), 'e está na estante de B')
    } finally {
      b.net.onDownload = null
    }
  })

  it('pedaço guardado que não bate com a nuvem: recomeça do zero e confere o MD5', async () => {
    const bytes = pdf('% quincas', 20_000)
    const book = await shareBook(a, b, bytes, 'quincas')
    mkdirSync(join(b.userData, 'livros'), { recursive: true })
    writeFileSync(book.part, Buffer.alloc(9_000, 0x41))
    const calls: Call[] = []
    watchDownloads(b, calls)
    try {
      assert.equal(await b.cloud.downloadBook(book.id), book.id)
      assert.deepEqual(
        calls.map((c) => [c.range, c.status]),
        [
          ['bytes=9000-', 206],
          [null, 200],
        ],
        'continuou, viu que o MD5 não bate e baixou inteiro',
      )
      assert.deepEqual(readFileSync(book.dest), bytes)
      assert.equal(existsSync(book.part), false)
    } finally {
      b.net.onDownload = null
    }
  })

  it('servidor que ignora o Range: o arquivo inteiro substitui o pedaço, sem duplicar', async () => {
    const bytes = pdf('% helena', 15_000)
    const book = await shareBook(a, b, bytes, 'helena')
    mkdirSync(join(b.userData, 'livros'), { recursive: true })
    writeFileSync(book.part, bytes.subarray(0, 6_000))
    const calls: Call[] = []
    watchDownloads(b, calls, { dropRange: true })
    try {
      assert.equal(await b.cloud.downloadBook(book.id), book.id)
      assert.deepEqual(calls, [{ range: null, status: 200, served: bytes.length }], 'uma volta só, sem recomeçar')
      assert.deepEqual(readFileSync(book.dest), bytes)
    } finally {
      b.net.onDownload = null
    }
  })

  it('livro protegido fica de fora, com um aviso só', async () => {
    await importBook(a, pdf('2 0 obj << /Filter /EBX_HANDLER /V 4 >> endobj\ntrailer << /Encrypt 2 0 R >>'), 'trancado.pdf')
    await a.cloud.cloudNow()
    await a.cloud.cloudNow()
    const protectedNotices = notices(a).filter((n: any) => n.kind === 'protected')
    assert.equal(protectedNotices.length, 1)
    assert.match(protectedNotices[0].title, /trancado/i)
  })

  it('nuvem cheia: para a fila e avisa uma vez', async () => {
    // Os tetos de teste (src/test/setup.ts) dão 200 KB de nuvem.
    await importBook(a, pdf('% grande um', 120_000), 'grande-um.pdf')
    await importBook(a, pdf('% grande dois', 120_000), 'grande-dois.pdf')
    await a.cloud.cloudNow()
    assert.equal(a.cloud.cloudState().full, true)
    await a.cloud.cloudNow()
    assert.equal(notices(a).filter((n: any) => n.kind === 'full').length, 1)
  })

  it('assinatura encerrada: nada sobe, mas os livros continuam para baixar', async () => {
    await cleanupEntitlements()
    await grantCloud(accountId, 10)
    await b.account.refreshAccount()
    assert.equal(b.account.accountState().account.cloud.mode, 'read_only')
    assert.ok(b.account.accountState().account.cloud.readOnlyUntil > Date.now())
    const before = b.cloud.cloudState().files
    await importBook(b, pdf('% novo em B'), 'novo-b.pdf')
    await b.cloud.cloudNow()
    assert.equal(b.cloud.cloudState().files, before, 'só para baixar: nada novo sobe')
  })
})

async function cleanupEntitlements() {
  const { db } = await import('../src/db/client.ts')
  const { entitlement } = await import('../src/db/schema.ts')
  const { eq } = await import('drizzle-orm')
  await db.delete(entitlement).where(eq(entitlement.accountId, accountId))
}
