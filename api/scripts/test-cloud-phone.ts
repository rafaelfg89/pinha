/**
 * A Pinha Cloud do celular de ponta a ponta: o código do app (mobile/src/data/cloud.ts), com o
 * banco e os arquivos de cada aparelho, conversando por esta API de verdade.
 *
 *   npm run test:cloud-phone      (precisa do banco local e das dependências do app do celular)
 *
 * Só o que é do sistema é trocado: módulos nativos do Expo (arquivos sobre a pasta temporária,
 * rede com Wi-Fi que liga e desliga). O servidor escuta só em 127.0.0.1.
 */

import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, before, describe, it } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { FastifyInstance } from 'fastify'
import { closeConnection } from '../src/db/client.ts'
import { createServer } from '../src/server.ts'
import { cleanupAccounts, googleToken, grantCloud, installProviderKeys, pdf, trackAccount } from '../src/test/helpers.ts'

const root = fileURLToPath(new URL('../..', import.meta.url))
const { build } = createRequire(join(root, 'mobile/package.json'))('esbuild')
const dir = mkdtempSync(join(tmpdir(), 'pinha-cloud-'))
const person = `cloud-phone-${Date.now()}`

let server: FastifyInstance
let api = ''
let accountId = ''

type Phone = any
const md5 = (b: Buffer) => createHash('md5').update(b).digest('hex')
const banner = { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" }

/** A URL assinada vem com o endereço público da API; aqui o servidor é outra porta. */
const local = (url: string) => {
  const u = new URL(url)
  return `${api}${u.pathname}${u.search}`
}

/** O expo-file-system "legacy" sobre a pasta de cada aparelho. `seen` guarda as opções do último download. */
function fileSystem(home: string, seen: { download?: any } = {}) {
  const docs = join(home, 'docs') + '/'
  const cache = join(home, 'cache') + '/'
  mkdirSync(docs, { recursive: true })
  mkdirSync(cache, { recursive: true })
  return {
    documentDirectory: docs,
    cacheDirectory: cache,
    EncodingType: { Base64: 'base64', UTF8: 'utf8' },
    FileSystemUploadType: { BINARY_CONTENT: 0, MULTIPART: 1 },
    FileSystemSessionType: { BACKGROUND: 0, FOREGROUND: 1 },
    async getInfoAsync(uri: string, opts: { md5?: boolean } = {}) {
      if (!existsSync(uri)) return { exists: false }
      const bytes = statSync(uri).isFile() ? readFileSync(uri) : null
      return { exists: true, size: bytes?.length ?? 0, md5: opts.md5 && bytes ? md5(bytes) : undefined, isDirectory: !bytes }
    },
    async makeDirectoryAsync(uri: string) {
      mkdirSync(uri, { recursive: true })
    },
    async readAsStringAsync(uri: string, opts: { position?: number; length?: number } = {}) {
      const bytes = readFileSync(uri)
      const start = opts.position ?? 0
      return bytes.subarray(start, opts.length === undefined ? undefined : start + opts.length).toString('base64')
    },
    async writeAsStringAsync(uri: string, contents: string) {
      writeFileSync(uri, Buffer.from(contents, 'base64'))
    },
    async deleteAsync(uri: string) {
      rmSync(uri, { force: true, recursive: true })
    },
    async moveAsync({ from, to }: { from: string; to: string }) {
      renameSync(from, to)
    },
    async uploadAsync(url: string, fileUri: string, opts: { httpMethod: string; headers: Record<string, string> }) {
      const res = await fetch(url, { method: opts.httpMethod, headers: opts.headers, body: readFileSync(fileUri) })
      return { status: res.status, body: await res.text(), headers: {} }
    },
    createDownloadResumable(url: string, fileUri: string, opts: object, progress: (p: { totalBytesWritten: number; totalBytesExpectedToWrite: number }) => void) {
      seen.download = opts
      return {
        async downloadAsync() {
          const res = await fetch(local(url))
          const bytes = Buffer.from(await res.arrayBuffer())
          writeFileSync(fileUri, bytes)
          progress({ totalBytesWritten: bytes.length, totalBytesExpectedToWrite: bytes.length })
          return { status: res.status, uri: fileUri }
        },
      }
    },
  }
}

async function openPhone(name: string): Promise<Phone> {
  const db = new DatabaseSync(':memory:')
  const kv = new Map<string, string>()
  const key = `__${name}`
  const home = mkdtempSync(join(dir, `${name}-`))
  const network = { type: 'WIFI' }
  const seen: { download?: any } = {}
  const appState = { currentState: 'active', addEventListener: () => ({ remove() {} }) }
  const globals = {
    fetch: (url: string, init: object) => fetch(url, init),
    openDatabaseSync: () => ({
      execSync: (sql: string) => db.exec(sql),
      runSync: (sql: string, ...p: any[]) => db.prepare(sql).run(...p),
      getFirstSync: (sql: string, ...p: any[]) => db.prepare(sql).get(...p) ?? null,
      getAllSync: (sql: string, ...p: any[]) => db.prepare(sql).all(...p),
      withTransactionSync(fn: () => void) {
        db.exec('BEGIN')
        try {
          fn()
          db.exec('COMMIT')
        } catch (e) {
          db.exec('ROLLBACK')
          throw e
        }
      },
    }),
    Storage: {
      getItemSync: (k: string) => kv.get(k) ?? null,
      setItemSync: (k: string, v: string) => void kv.set(k, v),
      removeItemSync: (k: string) => void kv.delete(k),
    },
    getItem: () => null,
    setItem: () => {},
    randomUUID,
    Platform: { OS: 'android' },
    AppState: appState,
    default: { expoConfig: { version: '0.1.0' } },
    getLocales: () => [{ languageTag: 'pt-BR' }],
    requireOptionalNativeModule: () => null,
    NetworkStateType: { WIFI: 'WIFI', ETHERNET: 'ETHERNET', CELLULAR: 'CELLULAR', NONE: 'NONE' },
    getNetworkStateAsync: async () => ({ ...network, isConnected: network.type !== 'NONE' }),
    addNetworkStateListener: () => ({ remove() {} }),
    ...fileSystem(home, seen),
  }
  ;(globalThis as any)[key] = globals
  const fsNames = Object.keys(fileSystem(join(home, 'probe')))
  const stubs: Record<string, string[]> = {
    expo: ['requireOptionalNativeModule'],
    'expo-notifications': ['AndroidImportance'],
    'expo-sqlite': ['openDatabaseSync'],
    'expo-sqlite/kv-store': ['Storage'],
    'expo-secure-store': ['getItem', 'setItem', 'WHEN_UNLOCKED_THIS_DEVICE_ONLY'],
    'expo-crypto': ['randomUUID', 'digestStringAsync', 'CryptoDigestAlgorithm'],
    'react-native': ['Platform', 'AppState'],
    'expo-constants': ['default'],
    'expo-localization': ['getLocales'],
    'expo-document-picker': [],
    'expo-file-system/legacy': fsNames,
    'expo-network': ['NetworkStateType', 'getNetworkStateAsync', 'addNetworkStateListener'],
    'expo-image-manipulator': ['ImageManipulator', 'SaveFormat'],
    'expo-image-picker': [],
  }
  const outfile = join(dir, `${name}.mjs`)
  await build({
    stdin: {
      contents: `export * as account from '@/data/account'
export * as sync from '@/data/sync'
export * as library from '@/data/library'
export * as cloud from '@/data/cloud'
export { settings } from '@/data/settings'
export { getDb } from '@/data/db'`,
      resolveDir: join(root, 'mobile'),
      loader: 'ts',
    },
    tsconfig: join(root, 'mobile/tsconfig.json'),
    absWorkingDir: join(root, 'mobile'),
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    jsx: 'automatic',
    logLevel: 'error',
    banner,
    define: { __DEV__: 'true', fetch: `globalThis.${key}.fetch`, 'process.env.EXPO_PUBLIC_API_URL': JSON.stringify(api), 'process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID': '"web"' },
    plugins: [
      {
        name: 'stubs',
        setup(b: any) {
          b.onResolve({ filter: /^expo(-|$)|^react-native$/ }, (a: any) => (a.path in stubs ? { path: a.path, namespace: 'stub' } : null))
          b.onLoad({ filter: /.*/, namespace: 'stub' }, (a: any) => ({
            contents: stubs[a.path]!.map((k) => `export ${k === 'default' ? 'default' : `const ${k} =`} globalThis.${key}.${k}`).join('\n') || 'export {}',
          }))
        },
      },
    ],
  })
  const app = await import(pathToFileURL(outfile).href)
  app.getDb()
  app.account.openSession(await signIn(name), 'google')
  app.account.acceptTerms()
  return { ...app, db, home, network, seen, appState, docs: globals.documentDirectory }
}

async function signIn(name: string): Promise<any> {
  const res = await fetch(`${api}/v1/auth/google`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ idToken: await googleToken({ sub: person }), device: { deviceId: `cloud-test-${name}-0001`, platform: 'android', appVersion: '0.1.0' } }),
  })
  const json = (await res.json()) as any
  assert.equal(res.status, 200, JSON.stringify(json))
  trackAccount(json.data.account.id)
  accountId = json.data.account.id
  return json.data
}

/** O que a importação faria: o arquivo na pasta do app e a linha com o MD5. */
function importBook(phone: Phone, bytes: Buffer, title: string): string {
  const id = randomUUID()
  const uri = join(phone.docs, `${md5(bytes)}.pdf`)
  writeFileSync(uri, bytes)
  phone.db
    .prepare("INSERT INTO books (id, fingerprint, title, author, format, file_uri, size, added_at) VALUES (?, ?, ?, 'Autora', 'pdf', ?, ?, ?)")
    .run(id, md5(bytes), title, uri, bytes.length, Date.now())
  return id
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
  rmSync(dir, { recursive: true, force: true })
})

describe('Pinha Cloud no celular', () => {
  let phone: Phone
  let tablet: Phone
  const walden = pdf('% Walden', 90_000)
  const dune = pdf('% Duna')

  before(async () => {
    phone = await openPhone('phone')
    tablet = await openPhone('tablet')
  })

  it('sem assinatura, nada sobe e os Ajustes mostram a conta sem nuvem', async () => {
    const id = importBook(phone, walden, 'Walden')
    phone.library.savePosition(id, { locator: '42', page: 42, progress: 0.2, pageCount: 210 })
    await phone.cloud.cloudNow()
    assert.equal(phone.account.accountState().account.cloud.mode, 'none')
    assert.deepEqual(Object.keys(phone.cloud.cloudView().files), [])
  })

  it('com a assinatura, no Wi-Fi, o livro sobe sozinho; nos dados móveis, só se a pessoa liberar', async () => {
    await grantCloud(accountId)
    phone.network.type = 'CELLULAR'
    await phone.account.refreshAccount()
    assert.equal(phone.account.accountState().account.cloud.mode, 'full')
    await phone.cloud.cloudNow()
    assert.deepEqual(Object.keys(phone.cloud.cloudView().files), [], 'nos dados móveis, espera o Wi-Fi')

    phone.cloud.setCloudCellular(true)
    await phone.cloud.cloudNow()
    assert.deepEqual(Object.keys(phone.cloud.cloudView().files), [md5(walden)])
    assert.equal(phone.account.accountState().account.cloud.usage.files, 1)

    phone.cloud.setCloudCellular(false)
    phone.network.type = 'WIFI'
    importBook(phone, dune, 'Duna')
    await phone.cloud.cloudNow()
    assert.deepEqual(Object.keys(phone.cloud.cloudView().files).sort(), [md5(walden), md5(dune)].sort())
  })

  it('no outro aparelho, o livro aparece na estante e baixa ao abrir, com a leitura de antes', async () => {
    await phone.sync.syncNow()
    await tablet.sync.syncNow()
    await tablet.account.refreshAccount()
    await tablet.cloud.cloudNow()
    const shelf = tablet.cloud.booksInCloudOnly(tablet.cloud.cloudView().files)
    assert.deepEqual(shelf.map((b: any) => b.title).sort(), ['Duna', 'Walden'])
    assert.equal(tablet.library.listBooks().length, 0, 'ainda não estão neste aparelho')

    const book = shelf.find((b: any) => b.title === 'Walden')
    tablet.network.type = 'CELLULAR'
    assert.equal(await tablet.cloud.downloadBook(book.id), 'needs_wifi')
    assert.equal(await tablet.cloud.downloadBook(book.id, true), 'done', 'a pessoa aceitou usar os dados desta vez')
    assert.equal(tablet.seen.download?.sessionType, 0, 'o download segue se a pessoa sair do app (sessão BACKGROUND)')

    const local = tablet.library.getBook(book.id)
    assert.ok(readFileSync(local.fileUri).equals(walden), 'o arquivo baixado é o mesmo que subiu')
    assert.equal(local.page, 42, 'abre na página em que a leitura parou no outro aparelho')
    assert.deepEqual(tablet.library.listBooks().map((b: any) => b.title), ['Walden'])
    assert.deepEqual(tablet.cloud.booksInCloudOnly(tablet.cloud.cloudView().files).map((b: any) => b.title), ['Duna'])
  })

  it('tirar da nuvem não apaga o livro de quem já baixou', async () => {
    const book = tablet.library.listBooks()[0]
    assert.equal(await tablet.cloud.removeFromCloud(book.fingerprint), true)
    assert.ok(!(book.fingerprint in tablet.cloud.cloudView().files))
    assert.ok(existsSync(tablet.library.getBook(book.id).fileUri), 'continua no aparelho')
    // O celular ainda tem o arquivo: pela sincronização, fica sabendo que não é para mandar de novo.
    await tablet.sync.syncNow()
    await phone.sync.syncNow()
    await phone.cloud.cloudNow()
    assert.ok(!(md5(walden) in phone.cloud.cloudView().files), 'nenhum aparelho manda de novo')
    assert.equal(phone.library.listBooks().find((b: any) => b.title === 'Walden').keepOffCloud, true)

    // "Guardar na nuvem" devolve.
    phone.cloud.keepInCloud(md5(walden))
    await phone.cloud.cloudNow()
    assert.ok(md5(walden) in phone.cloud.cloudView().files)
  })

  it('livro com proteção fica de fora uma vez só, e o aviso sai uma vez', async () => {
    const notices: any[] = []
    const stop = phone.cloud.onCloudNotice((n: any) => notices.push(n))
    importBook(phone, pdf('2 0 obj << /Filter /EBX_HANDLER /V 4 >> endobj\ntrailer << /Encrypt 2 0 R >>'), 'Trancado')
    await phone.cloud.cloudNow()
    await phone.cloud.cloudNow()
    stop()
    assert.deepEqual(notices, [{ kind: 'protected', title: 'Trancado' }])
  })

  it('com o app em segundo plano, a tarefa do sistema envia com as mesmas regras e para quando o tempo acaba', async () => {
    const lua = pdf('% Lua', 50_000)
    importBook(phone, lua, 'Lua')
    phone.appState.currentState = 'background'
    const inCloud = () => md5(lua) in phone.cloud.cloudView().files
    try {
      await phone.cloud.cloudInBackground(0)
      assert.ok(!inCloud(), 'sem tempo, nada começa')

      phone.network.type = 'CELLULAR'
      await phone.cloud.cloudInBackground(60_000)
      assert.ok(!inCloud(), 'nos dados móveis, espera o Wi-Fi')
      phone.network.type = 'WIFI'

      // O sistema avisa que vai cortar logo depois de o envio abrir: a parte não sai.
      let checks = 0
      await phone.cloud.cloudInBackground(60_000, () => ++checks > 2)
      assert.ok(checks > 2, 'o relógio é conferido entre as etapas')
      assert.ok(!inCloud(), 'parou antes de mandar a parte')

      // Na próxima vez, continua de onde parou.
      await phone.cloud.cloudInBackground(60_000)
      assert.ok(inCloud(), 'o livro chegou na volta seguinte')
    } finally {
      phone.appState.currentState = 'active'
    }
  })
})
