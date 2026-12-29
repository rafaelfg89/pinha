/**
 * A sincronização de ponta a ponta: o código do app do Windows e o do celular,
 * cada um com o seu banco, conversando por esta API de verdade.
 *
 *   npm run test:sync-apps        (precisa do banco local e das dependências dos dois apps)
 *
 * Só o que é do sistema é trocado: Electron, módulos nativos do Expo e a folha
 * do Google. O servidor escuta só em 127.0.0.1.
 */

import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
import { cleanupAccounts, googleToken, installProviderKeys, trackAccount } from '../src/test/helpers.ts'

const root = fileURLToPath(new URL('../..', import.meta.url))
const { build } = createRequire(join(root, 'mobile/package.json'))('esbuild')
const dir = mkdtempSync(join(tmpdir(), 'pinha-sync-'))
const TERMS = '2026-12-23'

let server: FastifyInstance
let api = ''
let person = ''
/** Cai a internet de um aparelho sem derrubar o outro. */
const offline = new Set<string>()
/** Um servidor que responde a busca com o que quiser (para ver o app se defender). */
const tamperPull = new Map<string, (data: any) => any>()

type App = any

const banner = { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" }

async function openPhone(name: string): Promise<App> {
  const db = new DatabaseSync(':memory:')
  const kv = new Map<string, string>()
  const key = `__${name}`
  ;(globalThis as any)[key] = {
    fetch: (url: string, init: object) => (offline.has(name) ? Promise.reject(new Error('sem internet')) : fetch(url, init)),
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
    AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
    default: { expoConfig: { version: '0.1.0' } },
    getLocales: () => [{ languageTag: 'pt-BR' }],
    requireOptionalNativeModule: () => null,
  }
  const stubs: Record<string, string[]> = {
    expo: ['requireOptionalNativeModule'],
    'expo-sqlite': ['openDatabaseSync'],
    'expo-sqlite/kv-store': ['Storage'],
    'expo-secure-store': ['getItem', 'setItem', 'WHEN_UNLOCKED_THIS_DEVICE_ONLY'],
    'expo-crypto': ['randomUUID', 'digestStringAsync', 'CryptoDigestAlgorithm'],
    'react-native': ['Platform', 'AppState'],
    'expo-constants': ['default'],
    'expo-localization': ['getLocales'],
    'expo-document-picker': [],
    'expo-file-system/legacy': [],
    'expo-image-manipulator': ['ImageManipulator', 'SaveFormat'],
    'expo-image-picker': [],
    'expo-notifications': ['AndroidImportance'],
  }
  const outfile = join(dir, `${name}.mjs`)
  await build({
    stdin: {
      contents: `export * as account from '@/data/account'
export * as sync from '@/data/sync'
export * as library from '@/data/library'
export * as paper from '@/data/paperBooks'
export * as vocab from '@/data/vocabulary'
export * as highlights from '@/data/highlights'
export * as stats from '@/data/stats'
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
  app.getDb() // cria as tabelas, como na abertura do app
  app.account.openSession(await signIn(name, 'android'), 'google')
  app.account.acceptTerms()
  return { ...app, db }
}

async function openPc(name: string): Promise<App> {
  const userData = mkdtempSync(join(dir, `${name}-`))
  const key = `__${name}`
  ;(globalThis as any)[key] = {
    fetch: async (url: string, init: object) => {
      if (offline.has(name)) throw new Error('sem internet')
      const res = await fetch(url, init)
      const edit = tamperPull.get(name)
      if (!edit || !url.includes('/v1/sync/pull') || !res.ok) return res
      const json = (await res.json()) as any
      return new Response(JSON.stringify({ ...json, data: edit(json.data) }), { status: res.status, headers: { 'content-type': 'application/json' } })
    },
    app: { isPackaged: false, getPath: () => userData, getVersion: () => '0.1.0', getLocale: () => 'pt-BR', on() {} },
    safeStorage: { isEncryptionAvailable: () => true, encryptString: (s: string) => Buffer.from(s), decryptString: (b: Buffer) => b.toString() },
    shell: {},
    BrowserWindow: class {},
  }
  const outfile = join(dir, `${name}.mjs`)
  await build({
    stdin: {
      contents: `export * as database from './src/main/db'
export * as account from './src/main/services/account'
export * as sync from './src/main/services/sync'
export * as library from './src/main/services/library'
export * as reading from './src/main/services/reading'
export * as paper from './src/main/services/paper'
export * as vocab from './src/main/services/vocabulary'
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
  const app = await import(pathToFileURL(outfile).href)
  app.database.openDb()
  const session = await signIn(name, 'windows')
  app.settings.setRaw('account_refresh', Buffer.from(session.refreshToken).toString('base64'))
  app.settings.setRaw('account', JSON.stringify({ id: session.account.id, email: null, providers: ['google'], createdAt: 0, plan: 'free' }))
  app.account.initAccount(() => {})
  app.account.acceptTerms()
  return app
}

async function signIn(name: string, platform: string): Promise<any> {
  const res = await fetch(`${api}/v1/auth/google`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ idToken: await googleToken({ sub: person }), device: { deviceId: `sync-test-${name}-0001`, platform, appVersion: '0.1.0' } }),
  })
  const json = (await res.json()) as any
  assert.equal(res.status, 200, JSON.stringify(json))
  trackAccount(json.data.account.id)
  return json.data
}

const PDF = (n: number) => Buffer.from(`%PDF-1.7 livro de teste ${n}`)
const md5 = (b: Buffer) => createHash('md5').update(b).digest('hex')

/** O que o seletor de arquivos do celular faria: o arquivo já copiado e com o MD5 calculado. */
function phoneImport(phone: App, bytes: Buffer, title: string): string {
  const known = phone.db.prepare('SELECT id FROM books WHERE fingerprint = ?').get(md5(bytes)) as { id: string } | undefined
  if (known) {
    phone.db.prepare("UPDATE books SET file_uri = 'file://livro.pdf' WHERE id = ?").run(known.id)
    return known.id
  }
  const id = randomUUID()
  phone.db
    .prepare("INSERT INTO books (id, fingerprint, title, author, format, file_uri, size, page_count, added_at) VALUES (?, ?, ?, 'Autora', 'pdf', 'file://livro.pdf', ?, 200, ?)")
    .run(id, md5(bytes), title, bytes.length, Date.now())
  return id
}
async function pcImport(pc: App, bytes: Buffer, name: string): Promise<string> {
  const path = join(dir, name)
  writeFileSync(path, bytes)
  const [doc] = await pc.library.importPaths([path])
  if (!doc.pageCount) pc.library.updateMeta(doc.id, { pageCount: 200 })
  return doc.id
}
const read = (phone: App, id: string, page: number) =>
  phone.library.savePosition(id, { locator: String(page), page, progress: (page - 1) / 199, pageCount: 200 })
const pcRead = (pc: App, id: string, page: number) => pc.reading.savePosition(id, { page, top: 700, left: 0, scale: 'auto' })
const tick = () => new Promise((r) => setTimeout(r, 15))
/** Um envia, o outro busca. */
async function pass(from: App, to: App) {
  await tick()
  await from.sync.syncNow()
  await to.sync.syncNow()
}
const outbox = (all: <T>(sql: string) => T[]) => all<{ n: number }>('SELECT COUNT(*) AS n FROM sync_outbox')[0]!.n
const phoneOutbox = (p: App) => outbox((sql) => p.db.prepare(sql).all())
const pcOutbox = (p: App) => outbox((sql) => p.database.getDb().prepare(sql).all())

describe('Windows e celular na mesma conta', () => {
  let phone: App
  let pc: App
  let pcBook = ''
  let phoneBook = ''

  before(async () => {
    await installProviderKeys()
    server = await createServer()
    await server.listen({ host: '127.0.0.1', port: 0 })
    api = `http://127.0.0.1:${(server.server.address() as AddressInfo).port}`
    person = `sync-apps-${Date.now()}`
    phone = await openPhone('phone')
    pc = await openPc('pc')
  })
  after(async () => {
    pc?.database.closeDb()
    await cleanupAccounts()
    await server.close()
    await closeConnection()
    rmSync(dir, { recursive: true, force: true })
  })

  it('o motor é o mesmo arquivo nos dois apps', () => {
    const text = (f: string) => readFileSync(join(root, f), 'utf8').replace(/\r\n/g, '\n')
    assert.equal(text('src/shared/syncEngine.ts'), text('mobile/src/data/syncEngine.ts'))
    assert.equal(text('src/shared/streak.ts'), text('mobile/src/lib/streak.ts'))
    assert.equal(text('src/renderer/src/lib/textMarks.ts'), text('mobile/reader-web/textMarks.ts'))
    assert.match(text('src/shared/telemetry.ts'), new RegExp(`TERMS_VERSION = '${TERMS}'`))
    assert.match(text('mobile/src/data/telemetryEvents.ts'), new RegExp(`TERMS_VERSION = '${TERMS}'`))
  })

  it('o livro que está nos dois segue da página mais recente, nos dois sentidos', async () => {
    pcBook = await pcImport(pc, PDF(1), 'Iracema.pdf')
    phoneBook = phoneImport(phone, PDF(1), 'Iracema')
    assert.notEqual(pcBook, phoneBook)
    read(phone, phoneBook, 20)
    await tick()
    pcRead(pc, pcBook, 80)
    await pass(pc, phone)
    assert.equal(phone.library.getPosition(phoneBook).page, 80)
    assert.equal(phone.library.getPosition(phoneBook).locator, '80')

    read(phone, phoneBook, 95)
    await pass(phone, pc)
    assert.equal(pc.library.getDocument(pcBook).position.page, 95)
    assert.equal(phone.library.listBooks().length, 1)
    assert.equal(pc.library.listDocuments().length, 1)
  })

  it('reabrir um livro na página velha não desfaz a leitura do outro aparelho', async () => {
    read(phone, phoneBook, 120)
    await tick()
    pcRead(pc, pcBook, 95) // abriu no PC antes de buscar: regrava a página em que estava
    await pass(phone, pc)
    await pass(pc, phone)
    assert.equal(pc.library.getDocument(pcBook).position.page, 120)
    assert.equal(phone.library.getPosition(phoneBook).page, 120)
  })

  it('palavras: a mesma salva nos dois vira uma, as consultas somam e apagar vale nos dois', async () => {
    const entry = (term: string) => ({ term, headword: term, phonetic: null, translations: ['acaso feliz'], meanings: [], audio: {}, status: 'ok' })
    pc.vocab.saveWord({ term: 'serendipity', entry: entry('serendipity'), documentId: pcBook, page: 12, sentence: 'What serendipity!' })
    phone.vocab.saveWord(entry('serendipity'), { bookId: phoneBook, page: 30, sentence: 'Pure serendipity.' })
    phone.db.prepare('UPDATE vocabulary SET lookup_count = lookup_count + 4').run()
    await pass(pc, phone)
    await pass(phone, pc)
    await pass(pc, phone)
    const [onPc] = pc.vocab.listVocab()
    const onPhone = phone.vocab.getWord('serendipity')
    assert.equal(pc.vocab.listVocab().length, 1)
    assert.deepEqual([onPc.lookupCount, onPhone.lookupCount], [5, 5])
    assert.equal(onPc.occurrences.length, 2)
    assert.equal(onPhone.occurrences.length, 2)
    assert.ok(onPhone.occurrences.every((o: any) => o.bookId === phoneBook), 'as frases do PC apontam para o livro deste celular')
    assert.ok(onPc.occurrences.every((o: any) => o.documentId === pcBook))

    phone.vocab.setWordStatus('serendipity', 'known')
    await pass(phone, pc)
    assert.equal(pc.vocab.listVocab()[0].status, 'known')
    assert.equal(pc.vocab.listVocab()[0].lookupCount, 5)

    const undo = phone.vocab.removeWord('serendipity')
    await pass(phone, pc)
    assert.equal(pc.vocab.listVocab().length, 0)
    undo()
    await pass(phone, pc)
    assert.equal(pc.vocab.listVocab()[0].occurrences.length, 2, 'desfazer devolve a palavra e as frases')
  })

  it('tempo de leitura soma os aparelhos, sem contar duas vezes', async () => {
    pc.reading.addReading(pcBook, 300, 10)
    phone.stats.addReading(phoneBook, 120, 4)
    for (let i = 0; i < 3; i++) await pass(pc, phone)
    phone.stats.addReading(phoneBook, 60, 1)
    for (let i = 0; i < 2; i++) await pass(phone, pc)
    assert.equal(pc.reading.statsSummary().weekSeconds, 480)
    assert.equal(phone.stats.statsOverview().weekSeconds, 480)
    assert.equal(pc.paper.readSecondsToday(), 480)
    assert.equal(phone.paper.readSecondsToday(), 480)
  })

  it('leitura no papel: livro, sessão e nota aparecem no outro; tirar e desfazer também', async () => {
    const id = phone.paper.addPaperBook({ title: 'Torto Arado', author: 'Itamar Vieira Junior', pageCount: 264, status: 'reading', coverColor: 'ember' })
    phone.paper.saveSession({ bookId: id, mode: 'pomodoro', startedAt: Date.now() - 1000, endedAt: Date.now(), readSeconds: 1500, restSeconds: 300, blocksDone: 1, startPage: 1, endPage: 30 })
    const note = phone.paper.addNote(id, 'Reler o começo.', 12)
    await pass(phone, pc)
    const book = pc.paper.getPaperBook(id)
    assert.deepEqual([book.title, book.currentPage, book.readSeconds, book.sessions, book.coverColor], ['Torto Arado', 30, 1500, 1, 'ember'])
    assert.equal(pc.paper.listNotes(id)[0].text, 'Reler o começo.')
    assert.equal(pc.paper.readSecondsToday(), 1980)

    pc.paper.updateNote(note, 'Reler tudo.', 12)
    pc.paper.setPaperStatus(id, 'done')
    await pass(pc, phone)
    assert.equal(phone.paper.listNotes(id)[0].text, 'Reler tudo.')
    assert.equal(phone.paper.getPaperBook(id).status, 'done')

    const undo = phone.paper.hidePaperBook(id)
    await pass(phone, pc)
    assert.equal(pc.paper.listPaperBooks().length, 0)
    undo()
    await pass(phone, pc)
    assert.equal(pc.paper.listPaperBooks().length, 1)
  })

  it('livro que só existe no PC não vai para a estante do celular; importar o arquivo continua de onde parou', async () => {
    const only = await pcImport(pc, PDF(2), 'Dom Casmurro.pdf')
    pcRead(pc, only, 60)
    await pass(pc, phone)
    assert.equal(phone.library.listBooks().length, 1)
    const id = phoneImport(phone, PDF(2), 'Dom Casmurro')
    assert.equal(phone.library.listBooks().length, 2)
    assert.equal(phone.library.getPosition(id).page, 60)
  })

  it('e no sentido contrário, com o importador de verdade do Windows', async () => {
    const id = phoneImport(phone, PDF(3), 'Quincas Borba')
    read(phone, id, 33)
    await pass(phone, pc)
    const before = pc.library.listDocuments().length
    const doc = await pcImport(pc, PDF(3), 'Quincas Borba.pdf')
    assert.equal(pc.library.listDocuments().length, before + 1)
    assert.equal(pc.library.getDocument(doc).position.page, 33)
  })

  it('tirar o livro da biblioteca de um aparelho não tira do outro', async () => {
    pc.library.removeDocument(pcBook)
    await pass(pc, phone)
    assert.ok(phone.library.listBooks().some((b: any) => b.id === phoneBook))
    await pcImport(pc, PDF(1), 'Iracema.pdf')
  })

  it('livro antigo do PC, sem MD5 e com o arquivo fora do lugar, junta com o que veio do celular', async () => {
    const doc = await pcImport(pc, PDF(4), 'Helena.pdf')
    const db = pc.database.getDb()
    db.prepare("UPDATE documents SET md5 = NULL, file_path = file_path || '.fora' WHERE id = ?").run(doc)
    pc.reading.addHighlight({ documentId: doc, page: 5, text: 'Um trecho do PC.', locator: '5#12', color: 'green' })
    const id = phoneImport(phone, PDF(4), 'Helena')
    read(phone, id, 77)
    await pass(phone, pc)
    assert.ok(pcOutbox(pc) > 0, 'o que aponta para o livro espera por ele')
    db.prepare("UPDATE documents SET file_path = replace(file_path, '.fora', '') WHERE id = ?").run(doc)
    await pass(pc, phone)
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM documents WHERE title = 'Helena'").get().n, 1)
    assert.equal(pc.library.getDocument(doc).position.page, 77)
    assert.equal(pcOutbox(pc), 0)
    assert.equal(pc.reading.listHighlights().length, 1)
    const [mark] = phone.highlights.bookHighlights(id)
    assert.deepEqual([mark.text, mark.page, mark.locator, mark.color], ['Um trecho do PC.', 5, '5#12', 'green'], 'o trecho chega ao celular com ponto e cor')
  })

  it('trecho marcado num aparelho aparece no outro; cor e remoção também acompanham', async () => {
    const id = phone.highlights.addHighlight({ bookId: phoneBook, page: 7, locator: '7#90', text: 'Verdes mares bravios', color: 'pink' })
    await pass(phone, pc)
    const onPc = () => pc.reading.listHighlights().find((h: any) => h.id === id)
    assert.deepEqual([onPc().text, onPc().page, onPc().locator, onPc().color], ['Verdes mares bravios', 7, '7#90', 'pink'])
    pc.reading.setHighlightColor(id, 'green')
    await pass(pc, phone)
    assert.equal(phone.highlights.listHighlights().find((h: any) => h.id === id).color, 'green')
    phone.highlights.removeHighlight(id)
    await pass(phone, pc)
    assert.equal(onPc(), undefined)
  })

  it('metas acompanham a conta', async () => {
    phone.settings.setDailyGoalMinutes(45)
    await pass(phone, pc)
    assert.equal(pc.settings.getSettings().dailyGoalMinutes, 45)
  })

  it('sem internet tudo fica guardado, e vai quando ela volta', async () => {
    offline.add('phone')
    read(phone, phoneBook, 150)
    await phone.sync.syncNow()
    assert.ok(phoneOutbox(phone) > 0)
    offline.delete('phone')
    await pass(phone, pc)
    assert.equal(phoneOutbox(phone), 0)
    assert.equal(pc.library.listDocuments().find((d: any) => d.title === 'Iracema').position.page, 150)
  })

  it('desligada, nada sai nem chega; religada, alcança', async () => {
    phone.settings.setSyncReading(false)
    read(phone, phoneBook, 160)
    const pcDoc = pc.library.listDocuments().find((d: any) => d.title === 'Iracema').id
    await pass(phone, pc)
    assert.equal(pc.library.getDocument(pcDoc).position.page, 150)
    phone.settings.setSyncReading(true)
    await pass(phone, pc)
    assert.equal(pc.library.getDocument(pcDoc).position.page, 160)
  })

  it('depois de tudo, as filas estão vazias e um ciclo a mais não muda nada', async () => {
    for (let i = 0; i < 2; i++) await pass(phone, pc)
    assert.deepEqual([phoneOutbox(phone), pcOutbox(pc)], [0, 0])
    const cursor = () => (phone.db.prepare('SELECT cursor FROM sync_state').get() as { cursor: number }).cursor
    const before = cursor()
    await pass(phone, pc)
    await pass(pc, phone)
    assert.equal(cursor(), before)
  })

  it('um aparelho novo recebe a leitura inteira', async () => {
    const tablet = await openPhone('tablet')
    await tablet.sync.syncNow()
    assert.equal(tablet.paper.listPaperBooks().length, 1)
    assert.equal(tablet.vocab.listWords().length, 1)
    assert.equal(tablet.vocab.listWords()[0].bookTitle, 'Iracema')
    assert.equal(tablet.paper.readSecondsToday(), 1980)
    assert.equal(tablet.settings.dailyGoalMinutes(), 45)
    assert.equal(tablet.library.listBooks().length, 0, 'sem os arquivos, a estante fica vazia')
  })

  it('o que chega malformado do servidor não trava a sincronização nem suja o banco do Windows', async () => {
    const word = randomUUID()
    const shelf = randomUUID()
    const now = Date.now()
    let pulls = 0
    tamperPull.set('pcEvil', (data) => {
      pulls++
      const rev = data.rev
      const change = (collection: unknown, id: unknown, extra: object = {}) => ({ collection, id, rev, updatedAt: now, deletedAt: null, data: {}, ...extra })
      return {
        // Uma página que diz ter mais e não anda: sem teto, o laço nunca acabaria.
        hasMore: true,
        rev,
        changes: [
          ...data.changes,
          change('constructor', randomUUID()),
          change('toString', randomUUID()),
          change('word', '../../fora-da-pasta', { data: { term: 'invasor', lang: 'en', status: 'new', lookupCount: 1 } }),
          change('word', randomUUID(), { updatedAt: 'ontem', data: { term: 'sem data' } }),
          change('word', randomUUID(), { data: 'não é objeto' }),
          change('word', randomUUID(), { data: { term: 42 } }),
          change('word', word, { data: { term: `  ${'p'.repeat(5000)}`, lang: 'xx-INVALIDO', status: 'mestre', lookupCount: 1e15, ipa: 'i'.repeat(9000), createdAt: -1 } }),
          change('paper_book', shelf, {
            data: { title: 'T'.repeat(20_000), author: { nome: 'objeto' }, pageCount: -5, currentPage: 1e12, rating: 99, genre: 'g'.repeat(500), coverColor: 'constructor', status: 'perdido', addedAt: 1e20 },
          }),
          change('position', randomUUID(), { data: { bookId: '../../etc/passwd', page: 1e9, progress: 7 } }),
          change('reading_day', randomUUID(), { data: { bookId: shelf, day: "2026-01-01'; DROP TABLE x; --", seconds: 1e9, pages: -3 } }),
          change('book', randomUUID(), { data: { md5: '../capa', title: 'Sem MD5 de verdade', format: 'pdf', sizeBytes: 1 } }),
        ],
      }
    })
    let evil: App = null
    try {
      evil = await openPc('pcEvil')
      await evil.sync.syncNow()
      const db = evil.database.getDb()
      const cursor = (db.prepare('SELECT cursor FROM sync_state').get() as { cursor: number }).cursor
      assert.ok(cursor > 0, 'a busca terminou e o cursor andou')
      assert.ok(pulls <= 3, `a página que não anda não prende o ciclo (${pulls} buscas)`)
      assert.ok((db.prepare('SELECT COUNT(*) AS n FROM paper_books').get() as any).n >= 2, 'o livro de papel de verdade chegou junto')

      const w = db.prepare('SELECT term, lang, status, ipa, lookup_count + other_lookups AS total, created_at FROM vocabulary WHERE id = ?').get(word) as any
      assert.ok(w, 'o registro com campos exagerados entra, aparado')
      assert.equal(w.term, 'p'.repeat(200))
      assert.equal(w.lang, 'en')
      assert.equal(w.status, 'new')
      assert.equal(w.ipa.length, 200)
      assert.equal(w.total, 1_000_000)
      assert.equal(w.created_at, now)
      for (const term of ['invasor', 'sem data']) {
        assert.equal(db.prepare('SELECT 1 FROM vocabulary WHERE term = ?').get(term), undefined, `"${term}" ficou de fora`)
      }

      const b = db.prepare('SELECT * FROM paper_books WHERE id = ?').get(shelf) as any
      assert.equal(b.title.length, 500)
      assert.equal(b.author, null)
      assert.equal(b.page_count, 0)
      assert.equal(b.current_page, 1_000_000)
      assert.equal(b.rating, 5)
      assert.equal(b.genre.length, 40)
      assert.equal(b.cover_color, 'sage')
      assert.equal(b.status, 'reading')
      assert.equal(b.added_at, now)

      assert.equal((db.prepare('SELECT COUNT(*) AS n FROM remote_reading_days WHERE book_id = ?').get(shelf) as any).n, 0, 'dia com data inválida fica de fora')
      assert.equal(db.prepare("SELECT 1 FROM documents WHERE title = 'Sem MD5 de verdade'").get(), undefined, 'livro sem MD5 válido fica de fora')

      // Com o servidor de volta ao normal, o ciclo seguinte segue sem erro.
      tamperPull.delete('pcEvil')
      await evil.sync.syncNow()
      assert.equal((db.prepare('SELECT cursor FROM sync_state').get() as { cursor: number }).cursor, cursor)
    } finally {
      tamperPull.delete('pcEvil')
      evil?.database.closeDb()
    }
  })

  it('o celular não confia na forma do que chega: registro malformado não trava nem estraga o banco (B14)', async () => {
    const cautious = await openPhone('cautious')
    const stub = (globalThis as any).__cautious
    const real = stub.fetch
    const ids = { book: randomUUID(), noMd5: randomUUID(), paper: randomUUID(), day: randomUUID(), badDay: randomUUID(), word: randomUUID(), session: randomUUID(), mark: randomUUID(), badMark: randomUUID() }
    const strange = md5(Buffer.from('livro estranho'))
    let rev = 0
    let updatedAt = 0
    const change = (collection: string, id: unknown, data: unknown, extra: object = {}) => ({ collection, id, rev, updatedAt, deletedAt: null, data, ...extra })
    /** O que um servidor com defeito mandaria junto com a primeira página de verdade. */
    const hostile = () => [
      change('constructor', randomUUID(), {}),
      change('toString', randomUUID(), {}),
      change('__proto__', randomUUID(), {}),
      change('book', 42, { md5: strange }),
      change('book', randomUUID(), [1, 2]),
      change('book', randomUUID(), { md5: strange }, { updatedAt: 'ontem' }),
      change('book', ids.noMd5, { title: 'Sem identidade' }),
      change('book', ids.book, { md5: strange, title: 'T'.repeat(10_000), author: { nome: 'x' }, format: '../../evil', sizeBytes: -5, pageCount: 'abc', addedAt: 1e20 }),
      change('word', ids.word, { term: 42, status: 'hack' }),
      change('paper_book', ids.paper, { title: null, pageCount: -3, currentPage: 1e12, coverColor: 'neon', rating: 99, status: 'x', genre: 'g'.repeat(500), addedAt: -1 }),
      change('reading_day', ids.badDay, { day: 'ontem', bookId: ids.paper, seconds: 10, pages: 1 }),
      change('reading_day', ids.day, { day: '2026-12-20', bookId: ids.paper, seconds: 1e9, pages: -4 }),
      change('reading_session', ids.session, { bookId: 'nao-existe', mode: 'pomodoro', startedAt: 1, endedAt: 2 }),
      change('position', randomUUID(), { bookId: ids.book, page: 1e12, progress: 7, locator: 'L'.repeat(5000) }),
      change('highlight', ids.mark, { bookId: ids.book, page: 'x', locator: 9, text: 'T'.repeat(9000), color: 'neon' }),
      change('highlight', ids.badMark, { bookId: ids.book, page: 1, text: { a: 1 } }),
      change('highlight', randomUUID(), { bookId: 'nao-existe', page: 1, text: 'x' }),
    ]
    let tampered = false
    stub.fetch = async (url: string, init: object) => {
      const res = await real(url, init)
      if (!String(url).includes('/v1/sync/pull') || tampered) return res
      tampered = true
      const json = (await res.json()) as any
      rev = json.data.rev
      updatedAt = Date.now()
      json.data.changes.push(...hostile())
      return new Response(JSON.stringify(json), { status: res.status, headers: { 'content-type': 'application/json' } })
    }
    const all = <T,>(sql: string, ...p: any[]) => cautious.db.prepare(sql).all(...p) as T[]
    const cursor = () => all<{ cursor: number }>('SELECT cursor FROM sync_state')[0]!.cursor

    await cautious.sync.syncNow()
    assert.ok(tampered)
    assert.equal(cursor(), rev, 'a sincronização terminou e guardou onde parou')
    assert.equal(cautious.vocab.listWords().length, 1, 'o que era de verdade chegou')
    assert.equal(cautious.vocab.listWords()[0].bookTitle, 'Iracema')

    const book = all<any>('SELECT * FROM books WHERE id = ?', ids.book)[0]
    assert.equal(book.title.length, 500)
    assert.equal(book.author, null)
    assert.equal(book.format, 'pdf')
    assert.equal(book.size, 0)
    assert.equal(book.page_count, null)
    assert.equal(book.added_at, updatedAt, 'data impossível vira a do registro')
    assert.equal(all('SELECT 1 FROM books WHERE id = ?', ids.noMd5).length, 0, 'livro sem MD5 não entra')
    assert.equal(all('SELECT 1 FROM vocabulary WHERE id = ?', ids.word).length, 0, 'palavra sem termo não entra')

    const marks = all<any>('SELECT * FROM highlights WHERE book_id = ?', ids.book)
    assert.deepEqual(marks.map(m => [m.id, m.page, m.locator, m.text.length, m.color]), [[ids.mark, null, null, 5000, 'yellow']])

    const paper = all<any>('SELECT * FROM paper_books WHERE id = ?', ids.paper)[0]
    assert.deepEqual(
      [paper.title, paper.page_count, paper.current_page, paper.cover_color, paper.rating, paper.status, paper.genre.length, paper.added_at],
      ['Sem título', 0, 1_000_000, 'sage', 5, 'reading', 40, updatedAt],
    )
    assert.deepEqual(all<object>('SELECT day, seconds, pages FROM remote_reading_days WHERE id IN (?, ?)', ids.day, ids.badDay).map((r) => ({ ...r })), [{ day: '2026-12-20', seconds: 86_400, pages: 0 }])
    assert.equal(all('SELECT 1 FROM reading_sessions WHERE id = ?', ids.session).length, 0)
    const position = all<any>('SELECT * FROM positions WHERE book_id = ?', ids.book)[0]
    assert.deepEqual([position.page, position.progress, position.locator.length], [1_000_000, 1, 2000])

    // Uma página sem a forma de uma página, ou que não anda: o ciclo falha quieto e nada muda.
    const before = cursor()
    for (const page of [{ changes: 'x', rev: before + 1, hasMore: false }, { changes: [], rev: before, hasMore: true }, { changes: [], rev: before - 1, hasMore: false }, null]) {
      stub.fetch = async (url: string, init: object) =>
        String(url).includes('/v1/sync/pull') ? new Response(JSON.stringify({ data: page }), { status: 200, headers: { 'content-type': 'application/json' } }) : real(url, init)
      await cautious.sync.syncNow()
      assert.equal(cursor(), before, JSON.stringify(page))
    }
    stub.fetch = real
    await cautious.sync.syncNow()
    assert.equal(cautious.vocab.listWords().length, 1)
  })
})
