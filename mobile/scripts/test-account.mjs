// Conta, termos e dados compartilhados (src/data/{account,telemetry,telemetryEvents}.ts):
//   npm run test:account
// Roda o código do app com o banco de verdade (node:sqlite, com as migrações) e um servidor
// de mentira que segue o contrato da API. A folha do Google é trocada por uma resposta pronta.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { legalModule } from './build-legal.mjs'

// ---------- Módulos nativos trocados por versões de Node ----------
const db = new DatabaseSync(':memory:')
const kv = new Map()
const vault = new Map()
const appStateListeners = new Set()
/** A folha de login do Google: devolve o token ou rejeita com o `code` do módulo Kotlin. */
const google = { calls: [], signOuts: 0, error: null }
globalThis.__stubs = {
  sqlite: {
    openDatabaseSync: () => ({
      execSync: sql => db.exec(sql),
      runSync: (sql, ...p) => db.prepare(sql).run(...p),
      getFirstSync: (sql, ...p) => db.prepare(sql).get(...p) ?? null,
      getAllSync: (sql, ...p) => db.prepare(sql).all(...p),
      withTransactionSync: fn => fn(),
    }),
  },
  kv: {
    Storage: {
      getItemSync: k => kv.get(k) ?? null,
      setItemSync: (k, v) => void kv.set(k, v),
      removeItemSync: k => void kv.delete(k),
    },
  },
  secure: { WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1, getItem: k => vault.get(k) ?? null, setItem: (k, v) => void vault.set(k, v) },
  crypto: { randomUUID, CryptoDigestAlgorithm: {}, digestStringAsync: undefined },
  native: {
    Platform: { OS: 'android' },
    AppState: {
      addEventListener: (_, l) => {
        appStateListeners.add(l)
        return { remove: () => appStateListeners.delete(l) }
      },
    },
  },
  constants: { default: { expoConfig: { version: '0.1.0' } } },
  expo: {
    requireOptionalNativeModule: name =>
      name !== 'GoogleSignIn'
        ? null
        : {
            signIn: async (webClientId, nonce) => {
              google.calls.push({ webClientId, nonce })
              if (google.error) throw Object.assign(new Error(google.error), { code: google.error })
              return `token-${nonce}`
            },
            signOut: async () => void google.signOuts++,
          },
  },
  images: {},
  // Avisos dos clubes: sem permissão no aparelho, o app não registra nada no servidor.
  notices: {
    AndroidImportance: { DEFAULT: 3, HIGH: 4 },
    getPermissionsAsync: async () => ({ granted: false, canAskAgain: true }),
    unregisterForNotificationsAsync: async () => {},
  },
  localization: { getLocales: () => [{ languageTag: 'pt-BR' }] },
}
const STUBS = {
  expo: ['expo', 'requireOptionalNativeModule'],
  'expo-sqlite': ['sqlite', 'openDatabaseSync'],
  'expo-sqlite/kv-store': ['kv', 'Storage'],
  'expo-secure-store': ['secure', 'WHEN_UNLOCKED_THIS_DEVICE_ONLY', 'getItem', 'setItem'],
  'expo-crypto': ['crypto', 'randomUUID', 'CryptoDigestAlgorithm', 'digestStringAsync'],
  'react-native': ['native', 'Platform', 'AppState'],
  'expo-constants': ['constants', 'default'],
  'expo-localization': ['localization', 'getLocales'],
  'expo-document-picker': [null],
  'expo-file-system/legacy': [null],
  'expo-image-manipulator': ['images', 'ImageManipulator', 'SaveFormat'],
  'expo-image-picker': [null],
  'expo-notifications': ['notices', 'AndroidImportance', 'getPermissionsAsync', 'unregisterForNotificationsAsync'],
}
const stubs = {
  name: 'stubs',
  setup(b) {
    b.onResolve({ filter: /^expo(-|$)|^react-native$/ }, a => (a.path in STUBS ? { path: a.path, namespace: 'stub' } : null))
    b.onLoad({ filter: /.*/, namespace: 'stub' }, a => {
      const [name, ...keys] = STUBS[a.path]
      return { contents: keys.map(k => `export ${k === 'default' ? 'default' : `const ${k} =`} globalThis.__stubs.${name}.${k}`).join('\n') || 'export {}' }
    })
  },
}

const dir = mkdtempSync(join(tmpdir(), 'pinha-account-'))
/** Cada carga é uma abertura do app: a memória zera, o que está gravado fica. */
let opens = 0
async function openApp(webClientId = 'web.test') {
  const outfile = join(dir, `app-${++opens}.mjs`)
  await build({
    stdin: {
      contents: `export * as account from '@/data/account'
export * as telemetry from '@/data/telemetry'
export * as events from '@/data/telemetryEvents'
export * as paper from '@/data/paperBooks'
export { settings } from '@/data/settings'
export { getDb, localDay } from '@/data/db'
export { accountMessages } from '@/i18n/accountMessages'
export { messages } from '@/i18n/messages'`,
      resolveDir: process.cwd(),
      loader: 'ts',
    },
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    jsx: 'automatic',
    logLevel: 'error',
    plugins: [stubs],
    define: { __DEV__: 'true', 'process.env.EXPO_PUBLIC_API_URL': '"http://api.test"', 'process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID': JSON.stringify(webClientId) },
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  })
  return import(pathToFileURL(outfile).href)
}

// ---------- Servidor de mentira ----------
const server = { calls: [], events: [], refresh: null, down: false, rejectEvents: 0, rejectSignIn: false }
const person = { termsVersion: null, id: 'acc-1', email: 'leitora@example.com', providers: ['google'], createdAt: '2026-12-01T12:00:00.000Z', cloud: { mode: 'none' } }
globalThis.fetch = async (url, { method, body, headers }) => {
  if (server.down) throw new TypeError('sem rede')
  const route = `${method} ${new URL(url).pathname}`
  const json = body ? JSON.parse(body) : null
  server.calls.push({ route, body: json, token: headers.authorization })
  const send = (status, value) => new Response(value === undefined ? null : JSON.stringify(value), { status })
  const pair = () => ({ accessToken: 'access', refreshToken: (server.refresh = `refresh-${randomUUID()}`), expiresIn: 900 })
  if (route === 'POST /v1/auth/refresh') return json.refreshToken === server.refresh ? send(200, { data: pair() }) : send(401, { error: { code: 'SESSION_INVALID' } })
  if (route === 'POST /v1/auth/google') return server.rejectSignIn ? send(401, { error: { code: 'TOKEN_INVALID' } }) : send(200, { data: session(false) })
  if (route === 'GET /v1/me') return send(200, { data: person })
  if (route === 'GET /v1/me/export') return send(200, { data: { account: person } })
  if (route === 'POST /v1/events') {
    if (server.rejectEvents) return send(server.rejectEvents, { error: { code: 'VALIDATION' } })
    server.events.push(...json.events)
    return send(200, { data: { accepted: json.events.length } })
  }
  if (route === 'POST /v1/events/forget') server.events.length = 0
  if (route === 'POST /v1/me/terms') person.termsVersion = json.version
  return send(204)
}
const called = route => server.calls.filter(c => c.route === route)
const session = newAccount => ({ accessToken: 'access', refreshToken: (server.refresh = `refresh-${randomUUID()}`), expiresIn: 900, account: person, newAccount })
const settle = () => new Promise(r => setTimeout(r, 30))
const queue = () => db.prepare('SELECT name, sharing_group FROM event_queue').all()
const sent = name => server.events.filter(e => e.name === name)

try {
  // ---------- Lista fechada ----------
  let app = await openApp()
  const { cleanEvent, looksLikeBook, progressBucket } = app.events
  assert.equal(cleanEvent('evento_inventado', {}), null)
  assert.deepEqual(cleanEvent('word_saved', { kind: 'word', word: 'segredo' }), { kind: 'word' }, 'campo fora da lista não passa')
  assert.equal(cleanEvent('word_saved', { kind: 'segredo' }), null)
  assert.ok(looksLikeBook({ format: 'pdf', author: 'Machado de Assis', pageCount: 208 }))
  assert.ok(!looksLikeBook({ format: 'pdf', author: null, pageCount: 208 }), 'PDF sem autor é documento')
  assert.ok(!looksLikeBook({ format: 'pdf', author: 'Contador', pageCount: 48 }), 'PDF curto é documento')
  assert.ok(!looksLikeBook({ format: 'cbz', author: null, pageCount: null }), 'qualquer ZIP cai em CBZ')
  assert.ok(looksLikeBook({ format: 'epub', author: null, pageCount: null }))
  assert.deepEqual([0, 0.004, 0.2, 0.5, 0.75, 0.99, 1].map(progressBucket), ['0', '0', '1-25', '26-50', '51-75', '76-99', '100'])

  // ---------- Sem conta: nada na fila, nada enviado ----------
  app.getDb()
  const day = app.localDay()
  const addBook = (id, title, author, format, pages, progress) => {
    db.prepare('INSERT INTO books (id, fingerprint, title, author, format, file_uri, added_at, page_count) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(id, id, title, author, format, `file://${id}`, 1, pages)
    if (progress) db.prepare('INSERT INTO positions (book_id, progress, page, updated_at) VALUES (?, ?, ?, ?)').run(id, progress, 50, Date.now())
  }
  addBook('b1', 'Dom Casmurro', 'Machado de Assis', 'pdf', 200, 0.25)
  addBook('b2', 'Contrato de aluguel', null, 'pdf', 12, 0.5)
  db.prepare('INSERT INTO reading_days (day, book_id, seconds, pages) VALUES (?, ?, ?, ?)').run(day, 'b1', 1800, 20)
  app.paper.addPaperBook({ title: 'Torto Arado', author: 'Itamar Vieira Junior', pageCount: 264, status: 'done', coverColor: 'sage' })
  let stop = app.telemetry.initTelemetry()
  app.telemetry.track('word_saved', { kind: 'word' })
  await settle()
  assert.equal(queue().length, 0)
  assert.equal(server.calls.length, 0, 'sem conta, o servidor nunca é chamado')
  assert.deepEqual(app.account.signInProviders, ['google'], 'no Android, só o Google')
  assert.deepEqual(await app.account.signIn('apple'), { ok: false, reason: 'unavailable' })
  assert.deepEqual(await (await openApp('')).account.signIn('google'), { ok: false, reason: 'unavailable' }, 'sem credencial no pacote, a entrada não abre')
  assert.equal(google.calls.length, 0)

  // ---------- Entrou, ainda sem aceite ----------
  app.account.openSession(session(true), 'google')
  app.telemetry.track('word_saved', { kind: 'word' })
  await settle()
  assert.equal(app.account.accountState().termsAccepted, false)
  assert.equal(queue().length, 0)
  assert.equal(server.calls.length, 0, 'nada é enviado antes do aceite')
  assert.ok(!kv.get('anon_id'), 'o identificador não nasce antes do aceite')
  assert.ok(![...kv.values()].some(v => String(v).includes('refresh-')), 'o token só fica no cofre')

  // Fechar o app não pula o aceite.
  stop()
  app = await openApp()
  app.account.initAccount()
  stop = app.telemetry.initTelemetry()
  await settle()
  assert.equal(app.account.accountState().account.email, 'leitora@example.com')
  assert.equal(app.account.accountState().termsAccepted, false)
  assert.equal(called('POST /v1/events').length, 0)

  // ---------- Aceite: tudo ligado por padrão ----------
  assert.deepEqual(app.events.SHARING_GROUPS.map(app.settings.shares), [true, true, true])
  app.account.acceptTerms()
  await settle()
  assert.deepEqual(sent('book_reading_updated').map(e => e.props.title).sort(), ['Dom Casmurro', 'Torto Arado'], 'documento sem autor fica de fora')
  assert.deepEqual(sent('book_reading_updated').find(e => e.props.medium === 'digital').props, {
    title: 'Dom Casmurro', author: 'Machado de Assis', medium: 'digital', status: 'reading', pages: 200, progress: 25, minutes: 30,
  })
  const profile = sent('reading_profile_updated')[0].props
  assert.equal(profile.books_total, 2)
  assert.equal(profile.books_finished_year, 1)
  assert.equal(profile.avg_minutes_active_day, 30)
  assert.equal(called('POST /v1/me/analytics-consent').at(-1).body.granted, true)
  const order = server.calls.map(c => c.route).filter(r => /terms|consent|events/.test(r))
  assert.deepEqual(order.slice(0, 3), ['POST /v1/me/terms', 'POST /v1/me/analytics-consent', 'POST /v1/events'], 'aceite e consentimento chegam antes dos dados')
  assert.equal(called('POST /v1/me/terms')[0].body.version, app.events.TERMS_VERSION)
  const batch = called('POST /v1/events')[0]
  assert.equal(batch.body.platform, 'android')
  assert.match(batch.body.anonId, /^[0-9a-f-]{36}$/)
  assert.equal(batch.token, 'Bearer access')
  assert.equal(queue().length, 0)

  // ---------- Desligar um grupo ----------
  server.down = true
  app.telemetry.track('word_saved', { kind: 'word' })
  assert.equal(queue().length, 1)
  app.telemetry.setSharing('usage', false)
  assert.equal(queue().length, 0, 'o que foi desligado sai da fila na hora')
  app.telemetry.track('word_saved', { kind: 'word' })
  assert.equal(queue().length, 0)
  await settle()
  server.down = false
  app.telemetry.setSharing('habits', false)
  app.telemetry.setSharing('books', false)
  await settle()
  assert.equal(called('POST /v1/me/analytics-consent').at(-1).body.granted, false, 'tudo desligado: o servidor é avisado')

  // Lote recusado por formato: a fila não trava, e o livro volta no próximo retrato.
  server.rejectEvents = 422
  app.telemetry.setSharing('books', true)
  await settle()
  db.prepare("UPDATE books SET title = 'Dom Casmurro (edição nova)' WHERE id = 'b1'").run()
  app.telemetry.setSharing('books', true)
  await settle()
  assert.equal(queue().length, 0)
  server.rejectEvents = 0
  const before = sent('book_reading_updated').length
  app.telemetry.setSharing('books', true)
  await settle()
  assert.equal(sent('book_reading_updated').length, before + 2)

  // ---------- Baixar e apagar ----------
  assert.equal(JSON.parse(await app.account.exportAccountData()).account.id, 'acc-1')
  const anonId = kv.get('anon_id')
  await app.telemetry.forgetSentData()
  assert.equal(called('POST /v1/events/forget').at(-1).body.anonId, anonId)
  assert.equal(server.events.length, 0)

  // ---------- Sair e voltar ----------
  await app.account.signOut()
  assert.equal(app.account.accountState().account, null)
  assert.equal(vault.get('account_refresh'), '')
  assert.ok(!kv.get('anon_id') && !kv.get('telemetry_books_sent'))
  assert.equal(called('POST /v1/auth/logout').length, 1)
  app.telemetry.setSharing('usage', true)
  app.account.openSession(session(false), 'google')
  assert.equal(app.account.accountState().termsAccepted, true, 'na mesma conta, o aceite não se repete')
  await settle()
  assert.equal(sent('login_completed').length, 1)

  // Sem servidor, excluir falha e mantém a conta.
  server.down = true
  await assert.rejects(app.account.deleteAccount())
  assert.ok(app.account.accountState().account)
  server.down = false
  await app.account.deleteAccount()
  assert.equal(called('DELETE /v1/me').at(-1).body.confirm, 'DELETE_MY_ACCOUNT')
  assert.equal(app.account.accountState().account, null)

  // ---------- O aceite é da conta, não do aparelho ----------
  kv.delete('terms_acceptance')
  const accepts = called('POST /v1/me/terms').length
  app.account.openSession(session(false), 'google')
  assert.equal(app.account.accountState().termsAccepted, true, 'aceito em outro aparelho: não pergunta de novo')
  await settle()
  assert.equal(called('POST /v1/me/terms').length, accepts, 'nem registra de novo')
  await app.account.signOut()
  kv.delete('terms_acceptance')
  person.termsVersion = '2020-01-01'
  app.account.openSession(session(false), 'google')
  assert.equal(app.account.accountState().termsAccepted, false, 'versão antiga: pergunta de novo')
  // Sem internet no aceite: o registro fica para o próximo envio.
  server.down = true
  app.account.acceptTerms()
  await settle()
  assert.equal(app.account.accountState().termsAccepted, true)
  server.down = false
  app.telemetry.setSharing('habits', true)
  await settle()
  assert.equal(person.termsVersion, app.events.TERMS_VERSION)
  await app.account.signOut()

  // ---------- Entrar com o Google ----------
  google.error = 'CANCELLED'
  assert.deepEqual(await app.account.signIn('google'), { ok: false, reason: 'cancelled' })
  google.error = 'FAILED'
  assert.deepEqual(await app.account.signIn('google'), { ok: false, reason: 'failed' })
  assert.equal(called('POST /v1/auth/google').length, 0, 'sem token, o servidor não é chamado')
  google.error = null
  server.down = true
  assert.deepEqual(await app.account.signIn('google'), { ok: false, reason: 'network' })
  server.down = false
  server.rejectSignIn = true
  assert.deepEqual(await app.account.signIn('google'), { ok: false, reason: 'failed' })
  server.rejectSignIn = false
  assert.equal(app.account.accountState().account, null, 'entrada recusada não deixa conta')
  assert.deepEqual(await app.account.signIn('google'), { ok: true })
  const sheet = google.calls.at(-1)
  const entered = called('POST /v1/auth/google').at(-1).body
  assert.equal(sheet.webClientId, 'web.test')
  assert.equal(entered.nonce, sheet.nonce, 'o servidor confere o nonce que foi para o Google')
  assert.equal(entered.idToken, `token-${sheet.nonce}`)
  assert.equal(entered.device.platform, 'android')
  assert.equal(new Set(google.calls.map(c => c.nonce)).size, google.calls.length, 'cada pedido tem o próprio nonce')
  assert.equal(app.account.accountState().account.email, 'leitora@example.com')
  const forgotten = google.signOuts
  await app.account.signOut()
  assert.equal(google.signOuts, forgotten + 1, 'ao sair, o aparelho esquece a escolha da conta Google')

  // ---------- Recusar os termos ----------
  kv.delete('terms_acceptance')
  person.termsVersion = null
  const deletions = called('DELETE /v1/me').length
  app.account.openSession(session(false), 'apple')
  await app.account.declineTerms()
  assert.equal(app.account.accountState().account, null, 'recusar sai da conta')
  assert.equal(called('DELETE /v1/me').length, deletions, 'uma conta que já existia não é apagada')
  app.account.openSession(session(true), 'apple')
  await app.account.declineTerms()
  assert.equal(called('DELETE /v1/me').length, deletions + 1, 'a conta que nasceu agora é apagada')
  stop()

  // ---------- Quem respondeu "Agora não" na versão anterior ----------
  kv.clear()
  kv.set('analytics_consent', '0')
  person.termsVersion = null
  server.calls.length = server.events.length = 0
  app = await openApp()
  stop = app.telemetry.initTelemetry()
  assert.deepEqual(app.events.SHARING_GROUPS.map(app.settings.shares), [false, false, false])
  app.account.openSession(session(false), 'google')
  app.account.acceptTerms()
  await settle()
  assert.equal(called('POST /v1/events').length, 0, 'continua sem enviar nada')
  assert.equal(called('POST /v1/me/analytics-consent').at(-1).body.granted, false)
  app.telemetry.setSharing('habits', true)
  await settle()
  assert.deepEqual([...new Set(server.events.map(e => e.name))], ['reading_profile_updated'], 'só o que a pessoa ligou')
  stop()

  // ---------- Textos ----------
  assert.equal(readFileSync('src/legal/documents.ts', 'utf8').replace(/\r\n/g, '\n'), legalModule(), 'rode npm run build:legal')
  const PRIVACY = /privac|só neste aparelho|only on this device|solo en este dispositivo|compartilh|shar(e|ing)\b|compart(ir|es|imos)/i
  for (const [locale, texts] of Object.entries(app.messages))
    for (const [key, text] of Object.entries(texts)) {
      if (key.startsWith('add.share')) continue // "Compartilhar" do sistema, para trazer livros
      assert.ok(!PRIVACY.test(text), `${locale} ${key} fala de privacidade fora da área própria`)
    }
  for (const [locale, texts] of Object.entries(app.accountMessages))
    for (const [key, text] of Object.entries(texts))
      if (!/^(terms|legal|privacy)\.|^settings\.section\.privacy$/.test(key)) assert.ok(!PRIVACY.test(text), `${locale} ${key} fala de privacidade fora da área própria`)

  // Nada de bastidores nos Ajustes, na entrada e na conta: nem serviços, nem servidor.
  const BACKSTAGE = /\bAPI\b|MyMemory|Free Dictionary|Open Library|servidor|\bserver|banco de dados|database|identificador|identifier/i
  for (const [locale, texts] of Object.entries(app.messages))
    for (const [key, text] of Object.entries({ ...texts, ...app.accountMessages[locale] }))
      if (key in app.accountMessages[locale] || /^(settings|signin)\./.test(key)) assert.ok(!BACKSTAGE.test(text), `${locale} ${key} fala dos bastidores`)

  console.log('conta e dados: tudo certo')
} finally {
  rmSync(dir, { recursive: true, force: true })
}
process.exit(0)
