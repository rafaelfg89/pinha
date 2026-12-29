// Conta, termos, dados compartilhados e Ajustes no app Electron de verdade.
//   npm run test:e2e:account        [FOLIO_E2E_SHOTS=<pasta p/ screenshots>]
// Perfil temporário. O servidor é de mentira e segue o contrato da API (api/src/auth, /v1/events, /v1/me);
// o navegador do sistema é trocado por uma visita direta ao endereço de volta. O login de verdade com
// Google e Apple precisa das credenciais dos provedores e continua sendo conferência manual.
import { _electron as electron } from 'playwright-core'
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const shots = process.env.FOLIO_E2E_SHOTS
if (shots) mkdirSync(shots, { recursive: true })
const userData = mkdtempSync(join(tmpdir(), 'pinha-account-e2e-'))

let failed = 0
const check = (name, ok, info = '') => {
  if (!ok) failed++
  console.log(`${ok ? '✓' : '✗'} ${name} ${info}`)
}

// ---------- Servidor de mentira ----------
const server = {
  calls: [],
  events: [],
  challenge: null,
  refresh: null,
  account: null,
  down: false,
  /** O que outro aparelho mandou, para a próxima busca da sincronização. */
  incoming: [],
  rev: 0,
  /** Recusa o próximo lote de eventos como malformado (422, como a API). */
  refuseBatch: false,
  /** A próxima entrada cria a conta? */
  nextIsNew: true
}
const api = createServer(async (req, res) => {
  let raw = ''
  for await (const chunk of req) raw += chunk
  const body = raw ? JSON.parse(raw) : {}
  const { pathname } = new URL(req.url, 'http://x')
  const route = `${req.method} ${pathname}`
  const send = (status, json) => res.writeHead(status, { 'content-type': 'application/json' }).end(json === undefined ? '' : JSON.stringify(json))
  if (server.down) return send(503, { error: { code: 'DOWN' } })
  server.calls.push({ route, body, token: req.headers.authorization ?? null })
  const pair = () => ({ accessToken: `access-${randomUUID()}`, refreshToken: (server.refresh = `refresh-${randomUUID()}`), expiresIn: 900 })

  if (route === 'POST /v1/auth/google/desktop') {
    const pkce = createHash('sha256').update(body.codeVerifier).digest('base64url')
    if (body.code !== 'good-code' || pkce !== server.challenge) return send(401, { error: { code: 'INVALID_TOKEN' } })
    server.account ??= { id: randomUUID(), email: 'leitora@example.com', providers: ['google'], createdAt: '2026-12-01T12:00:00.000Z', termsVersion: null, cloud: { mode: 'none' } }
    return send(200, { data: { ...pair(), account: server.account, newAccount: server.nextIsNew } })
  }
  if (route === 'POST /v1/auth/refresh') {
    if (body.refreshToken !== server.refresh) return send(401, { error: { code: 'SESSION_INVALID' } })
    return send(200, { data: pair() })
  }
  if (route === 'POST /v1/auth/logout') return res.writeHead(204).end()
  if (route === 'POST /v1/me/analytics-consent') return res.writeHead(204).end()
  if (route === 'POST /v1/me/terms') {
    server.account.termsVersion = body.version
    return res.writeHead(204).end()
  }
  if (route === 'GET /v1/me') return send(200, { data: server.account })
  if (route === 'GET /v1/me/export') return send(200, { data: { account: server.account, usageEvents: server.events } })
  if (route === 'DELETE /v1/me') {
    server.account = null
    return send(200, { data: { deleted: true, appleRevoked: false } })
  }
  if (route === 'POST /v1/sync/push') return send(200, { data: { rev: server.rev, applied: [], remapped: [], stale: [], rejected: [] } })
  if (route === 'GET /v1/sync/pull') {
    const changes = server.incoming.splice(0).map((c) => ({ rev: ++server.rev, updatedAt: Date.now(), deletedAt: null, ...c }))
    return send(200, { data: { changes, rev: server.rev, hasMore: false } })
  }
  if (route === 'POST /v1/events') {
    if (server.refuseBatch) {
      server.refuseBatch = false
      return send(422, { error: { code: 'VALIDATION_ERROR' } })
    }
    server.events.push(...body.events)
    return send(200, { data: { accepted: body.events.length, duplicates: 0, rejected: 0 } })
  }
  if (route === 'POST /v1/events/forget') {
    server.events = []
    return send(200, { data: { removed: 1 } })
  }
  send(404, { error: { code: 'NOT_FOUND' } })
})
await new Promise((r) => api.listen(0, '127.0.0.1', r))
const called = (route) => server.calls.filter((c) => c.route === route)

/** Um PDF simples, com texto em cada página. */
function pdfWithPages(count) {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Count ${count} /Kids [${Array.from({ length: count }, (_, i) => `${4 + i * 2} 0 R`).join(' ')}] >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
  for (let i = 1; i <= count; i++) {
    const text = `BT /F1 24 Tf 72 700 Td (Page ${i}) Tj ET`
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${3 + i * 2} 0 R >>`, `<< /Length ${text.length} >>\nstream\n${text}\nendstream`)
  }
  let out = '%PDF-1.4\n'
  const offsets = objects.map((body, i) => {
    const at = out.length
    out += `${i + 1} 0 obj\n${body}\nendobj\n`
    return at
  })
  const xref = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  return out + `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
}

// ---------- App ----------
let app, win
async function launch(env = {}) {
  app = await electron.launch({
    args: [join(root, 'out', 'main', 'index.js')],
    cwd: root,
    env: {
      ...process.env,
      FOLIO_USER_DATA: userData,
      ELECTRON_RENDERER_URL: '',
      PINHA_API_URL: `http://127.0.0.1:${api.address().port}`,
      PINHA_GOOGLE_CLIENT_ID: 'test-client',
      PINHA_GOOGLE_AUTH_URL: 'https://accounts.example/auth',
      ...env
    }
  })
  win = await app.firstWindow()
  win.on('pageerror', (e) => check('sem erro na página', false, e.message))
  await win.waitForSelector('.app-sidebar, .terms')
  await app.evaluate(({ shell }) => {
    globalThis.__opened = []
    shell.openExternal = async (url) => void globalThis.__opened.push(url)
  })
}
const shot = async (name) => {
  if (!shots) return
  await win.waitForTimeout(400)
  await win.screenshot({ path: join(shots, `${name}.png`) })
}
const until = async (test, ms = 8000) => {
  for (let t = 0; t < ms; t += 100) {
    if (await test()) return true
    await new Promise((r) => setTimeout(r, 100))
  }
  return false
}
const openSettings = async (label) => {
  await win.click('.app-sidebar .nav-item:has-text("Ajustes")')
  await win.click(`.settings-nav button:has-text("${label}")`)
}
/** Espera o app abrir o navegador e devolve o endereço, já conferido. */
async function authorizeUrl() {
  await until(async () => (await app.evaluate(() => globalThis.__opened.length)) > 0)
  const url = new URL(await app.evaluate(() => globalThis.__opened.pop()))
  server.challenge = url.searchParams.get('code_challenge')
  return url
}
async function signInWithGoogle() {
  await win.click('.social-btn.google')
  const url = await authorizeUrl()
  const back = `${url.searchParams.get('redirect_uri')}?code=good-code&state=${url.searchParams.get('state')}`
  return { url, page: await (await fetch(back)).text() }
}
const queue = () => {
  const db = new DatabaseSync(join(userData, 'pinha.db'), { readOnly: true })
  const rows = db.prepare('SELECT name, sharing_group FROM event_queue').all()
  db.close()
  return rows
}
const rawSetting = (key) => {
  const db = new DatabaseSync(join(userData, 'pinha.db'), { readOnly: true })
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key)
  db.close()
  return row?.value ?? null
}

await launch()
await win.evaluate(() => window.folio.settings.set({ language: 'pt-BR', theme: 'light', userName: 'Clara' }))
const book = await win.evaluate(() => window.folio.paper.add({ title: 'Dom Casmurro', author: 'Machado de Assis', pageCount: 256, status: 'reading', coverColor: 'sage' }))
await win.evaluate(async (id) => {
  await window.folio.session.start(id, { mode: 'free', readMinutes: 0, restMinutes: 0, blocks: 1 }, false)
  await window.folio.session.finish({ endPage: 64, note: 'nota que não pode sair daqui', finishedBook: false })
}, book.id)
await win.reload()
await win.waitForSelector('.app-sidebar')

// ---------- Sem conta ----------
await win.click('.app-sidebar .nav-item:has-text("Biblioteca")')
await openSettings('Privacidade')
const switches = await win.$$eval('.switch', (s) => s.map((x) => x.getAttribute('aria-checked')))
check('compartilhamento vem ligado nos três grupos', switches.join() === 'true,true,true')
await shot('settings-privacy-signed-out')
check('sem conta, nada entra na fila e nada é enviado', queue().length === 0 && server.calls.length === 0)

// ---------- Entrar ----------
await win.click('.sidebar-account')
await win.waitForSelector('.signin')
const signInText = await win.textContent('.signin')
check('a entrada não fala de privacidade nem de termos', !/privacidade|termos|dados/i.test(signInText))
await shot('sign-in')
await win.click('.social-btn.google')
await win.waitForSelector('.signin-panel[role="status"]')
await shot('sign-in-waiting')
const cancelledUrl = await authorizeUrl()
await win.click('.signin-panel .btn-secondary')
await win.waitForSelector('.social-btn.google')
check('cancelar volta para os botões', !(await win.evaluate(() => window.folio.account.get())).account)
const late = await fetch(`${cancelledUrl.searchParams.get('redirect_uri')}?code=good-code&state=${cancelledUrl.searchParams.get('state')}`).then(() => true, () => false)
check('depois de cancelar, a volta do navegador não entra', !late)

await win.click('.social-btn.google')
const url = await authorizeUrl()
const redirect = url.searchParams.get('redirect_uri')
check('Google com PKCE e retorno local', url.searchParams.get('code_challenge_method') === 'S256' && /^http:\/\/127\.0\.0\.1:\d+\/callback$/.test(redirect))
check('pede só o e-mail', url.searchParams.get('scope') === 'openid email')
const forged = await fetch(`${redirect}?code=good-code&state=outro`)
check('volta com state errado é recusada', forged.status === 404 && called('POST /v1/auth/google/desktop').length === 0)
const page = await (await fetch(`${redirect}?code=good-code&state=${url.searchParams.get('state')}`)).text()
check('o navegador mostra que pode voltar ao app', page.includes('voltar ao Pinha Book'))

// ---------- Termos ----------
await win.waitForSelector('.terms')
check('depois da entrada, só a tela dos termos aparece', !(await win.isVisible('.app-sidebar')))
await shot('terms')
check('antes do aceite, nenhum dado é enviado', called('POST /v1/events').length === 0 && queue().length === 0)
await win.click('.terms .link.inline >> nth=0')
await win.waitForSelector('.legal-card')
check('os termos abrem no app, no idioma da pessoa', (await win.textContent('.legal-text')).includes('Dados de leitura'))
await shot('terms-document')
await win.keyboard.press('Escape')
await win.waitForSelector('.legal-card', { state: 'detached' })

// Fechar o app não pula o aceite.
await app.close()
await launch()
check('reabrir o app volta para os termos', await win.isVisible('.terms'))
check('a sessão fica cifrada no disco', !!rawSetting('account_refresh') && !rawSetting('account_refresh').includes('refresh-'))
check('ainda nada enviado', called('POST /v1/events').length === 0)
await win.click('.terms .btn-primary')
await win.waitForSelector('.app-sidebar')

// ---------- O que é enviado ----------
await until(() => server.events.some((e) => e.name === 'reading_profile_updated'))
const sentBook = server.events.find((e) => e.name === 'book_reading_updated')
check('envia o livro que a pessoa lê', sentBook?.props.title === 'Dom Casmurro' && sentBook.props.author === 'Machado de Assis' && sentBook.props.progress === 25, JSON.stringify(sentBook?.props))
const profile = server.events.find((e) => e.name === 'reading_profile_updated')
check('envia média e quantidade de livros', profile?.props.books_total === 1 && 'avg_minutes_active_day' in profile.props, JSON.stringify(profile?.props))
check('a sequência vai como número', Number.isInteger(profile?.props.streak), JSON.stringify(profile?.props.streak))
const consent = called('POST /v1/me/analytics-consent').at(-1)
check('o aceite fica registrado na conta', consent?.body.granted === true)
check('o aceite dos termos chega ao servidor, com a versão', called('POST /v1/me/terms').length === 1 && server.account.termsVersion === '2026-12-23')
const batch = called('POST /v1/events').at(-1)
check('lote no formato da API', batch.body.platform === 'windows' && /^[0-9a-f-]{36}$/.test(batch.body.anonId) && !!batch.token)
check('só eventos da lista fechada', server.events.every((e) => ['book_reading_updated', 'reading_profile_updated', 'app_opened', 'screen_viewed', 'login_completed', 'signup_completed'].includes(e.name)), [...new Set(server.events.map((e) => e.name))].join(', '))

// ---------- Ajustes ----------
await win.click('.sidebar-account')
await win.waitForSelector('.profile-card')
const profileText = await win.textContent('.profile-card')
check('perfil com nome, e-mail e plano', profileText.includes('Clara') && profileText.includes('leitora@example.com') && profileText.includes('Conta gratuita'))
await shot('settings-account')
const categories = await win.$$eval('.settings-nav button', (b) => b.map((x) => x.textContent))
check('ajustes separados por categoria, com a Pinha Cloud e os avisos dos clubes para quem tem conta', categories.length === 9 && categories.includes('Pinha Cloud') && categories.includes('Clubes e avisos'), categories.join(' | '))
for (const label of categories) {
  await win.click(`.settings-nav button:has-text("${label}")`)
  const text = await win.textContent('.settings-panel')
  if (label !== 'Privacidade') check(`"${label}" não fala de privacidade`, !/privacidade|só neste computador|compartilh/i.test(text))
}
await win.click('.settings-nav button:has-text("Metas")')
await win.fill('.set-row input[type="number"] >> nth=0', '45')
await win.keyboard.press('Enter')
check('meta salva pela nova página', await until(async () => (await win.evaluate(() => window.folio.settings.get())).dailyGoalMinutes === 45))

// ---------- Lote recusado ----------
await win.evaluate(() => window.folio.sharing.screenViewed('stats'))
server.refuseBatch = true
await win.evaluate(() => window.folio.settings.set({ shareUsage: false }))
await win.evaluate(() => window.folio.settings.set({ shareUsage: true, shareHabits: false }))
await win.evaluate(() => window.folio.settings.set({ shareHabits: true }))
check('lote malformado sai da fila em vez de travar os próximos', await until(() => !server.refuseBatch && queue().length === 0))

// ---------- Leitura em todos os aparelhos ----------
const pushed = () => called('POST /v1/sync/push').flatMap((c) => c.body.changes)
check('a nota vai para a conta, para os outros aparelhos', await until(() => pushed().some((c) => c.collection === 'paper_note' && c.data.text === 'nota que não pode sair daqui')))
check('envio no formato da API', called('POST /v1/sync/push').every((c) => c.token && c.body.platform === 'windows' && c.body.deviceId))
await win.click('.app-sidebar .nav-item:has-text("Biblioteca")')
server.incoming.push({ collection: 'paper_book', id: randomUUID(), data: { title: 'Lido no celular', author: 'Autora', pageCount: 200, currentPage: 40, status: 'reading', coverColor: 'ember', addedAt: Date.now() } })
await win.evaluate(() => window.folio.settings.set({ syncReading: false }))
await win.evaluate(() => window.folio.settings.set({ syncReading: true })) // religar busca na hora
await win.waitForSelector('text=Lido no celular', { timeout: 8000 }).catch(() => {})
check('o livro que veio do celular aparece sem reabrir o app', await win.isVisible('text=Lido no celular'))
await shot('library-synced')
// O livro ficou aberto aqui e a leitura seguiu no celular: o leitor oferece ir para a página nova.
const pdfPath = join(userData, 'Iracema.pdf')
writeFileSync(pdfPath, pdfWithPages(12))
const [pdfDoc] = await win.evaluate((p) => window.folio.library.importFiles([p]), pdfPath)
await until(() => pushed().some((c) => c.collection === 'book' && c.data.title === 'Iracema'), 20_000) // um ciclo do relógio
const sentPdf = pushed().find((c) => c.collection === 'book' && c.data.title === 'Iracema')
check('o livro vai com o MD5 do arquivo', sentPdf?.data.md5 === createHash('md5').update(readFileSync(pdfPath)).digest('hex'))
await win.reload()
await win.click('.app-sidebar .nav-item:has-text("Biblioteca")')
await win.click('button[title="Iracema"]')
await win.waitForSelector('.pdfViewer .page')
await win.waitForTimeout(800)
server.incoming.push({ collection: 'position', id: pdfDoc.id, data: { bookId: pdfDoc.id, page: 9, locator: '9', progress: 0.72, platform: 'android' } })
await win.evaluate(() => window.folio.settings.set({ syncReading: false }))
await win.evaluate(() => window.folio.settings.set({ syncReading: true }))
await win.waitForSelector('.toast:has-text("Você parou na pág. 9")', { timeout: 8000 }).catch(() => {})
check('o leitor aberto avisa da página nova', await win.isVisible('.toast:has-text("Você parou na pág. 9 em outro aparelho")'))
await shot('reader-elsewhere')
await win.click('.toast .action:has-text("Ir para lá")')
check('e vai para ela', await until(async () => (await win.evaluate((id) => window.folio.library.get(id), pdfDoc.id)).position?.page === 9))
await win.evaluate((id) => window.folio.library.remove(id), pdfDoc.id)
await win.keyboard.press('Escape')
await win.reload()
await win.waitForSelector('.app-sidebar')
await openSettings('Conta')
await shot('settings-account')
await win.click('.switch >> nth=0')
check('dá para desligar em Ajustes › Conta', await until(async () => (await win.evaluate(() => window.folio.settings.get())).syncReading === false))
const syncs = called('POST /v1/sync/push').length
await win.evaluate((id) => window.folio.paper.update(id, { rating: 4 }), book.id)
await new Promise((r) => setTimeout(r, 17_000)) // mais que um ciclo do relógio
check('desligada, nada é enviado', called('POST /v1/sync/push').length === syncs)
await win.click('.switch >> nth=0')

// ---------- Desligar ----------
await win.click('.settings-nav button:has-text("Privacidade")')
await shot('settings-privacy')
await win.click('.switch >> nth=0')
await until(async () => (await win.evaluate(() => window.folio.settings.get())).shareBooks === false)
const before = server.events.filter((e) => e.name === 'book_reading_updated').length
await win.evaluate((id) => window.folio.paper.update(id, { title: 'Título mudado com livros desligado' }), book.id)
await win.click('.switch >> nth=1')
await win.click('.switch >> nth=1') // desliga e liga hábitos: força um retrato novo
await until(() => server.events.filter((e) => e.name === 'reading_profile_updated').length >= 2)
check('notas nunca entram nos dados compartilhados', !JSON.stringify([...server.events, ...called('POST /v1/events')]).includes('nota que não pode'))
check('livros desligado: nenhum livro novo é enviado', server.events.filter((e) => e.name === 'book_reading_updated').length === before)
await win.click('.switch >> nth=1')
await win.click('.switch >> nth=2')
check('tudo desligado: o servidor é avisado', await until(() => called('POST /v1/me/analytics-consent').at(-1)?.body.granted === false))
const quiet = server.events.length
await win.click('.app-sidebar .sidebar-note')
await win.waitForTimeout(500)
check('tudo desligado: a fila fica vazia', queue().length === 0 && server.events.length === quiet)

// ---------- Apagar e baixar ----------
await openSettings('Privacidade')
await win.click('.set-row:has-text("Apagar o que já foi enviado") button')
await win.waitForSelector('[role="alertdialog"]')
await shot('forget-dialog')
await win.click('[role="alertdialog"] .btn-danger')
await win.waitForSelector('.toast:has-text("apagados")')
check('apagar os dados enviados chega ao servidor', server.events.length === 0 && called('POST /v1/events/forget').length === 1)
const exportFile = join(userData, 'dados.json')
await app.evaluate(({ dialog }, filePath) => void (dialog.showSaveDialog = async () => ({ canceled: false, filePath })), exportFile)
await win.click('.set-row:has-text("Baixar meus dados") button')
await win.waitForSelector('.toast:has-text("salvos")')
check('baixar meus dados grava o arquivo', JSON.parse(readFileSync(exportFile, 'utf8')).account.email === 'leitora@example.com')

// ---------- Sessão ----------
await app.close()
await launch()
check('a conta continua depois de reabrir', await until(async () => (await win.evaluate(() => window.folio.account.get())).account?.email === 'leitora@example.com'))
check('termos aceitos não voltam a aparecer', await win.isVisible('.app-sidebar'))
await openSettings('Conta')
server.down = true
await win.click('.set-row:has-text("Excluir conta") button')
await win.click('[role="alertdialog"] .btn-danger')
await win.waitForSelector('[role="alertdialog"]:has-text("Não deu certo agora")')
check('sem servidor, excluir avisa e mantém a conta', !!(await win.evaluate(() => window.folio.account.get())).account)
await win.click('[role="alertdialog"] button')
server.down = false
await win.click('.set-row:has-text("Sair da conta") button')
await win.waitForSelector('[role="alertdialog"]')
await win.click('[role="alertdialog"] .btn-primary')
await win.waitForSelector('.profile-card .btn-primary')
check('sair apaga a sessão do computador', !rawSetting('account_refresh') && !rawSetting('anon_id'))
await shot('settings-signed-out')

// Já aceitou nesta conta (o servidor sabe): entrar de novo não pergunta outra vez, nem num perfil sem registro local.
await app.close()
const forget = new DatabaseSync(join(userData, 'pinha.db'))
forget.prepare("DELETE FROM settings WHERE key = 'terms_acceptance'").run()
forget.close()
await launch()
await openSettings('Conta')
// Recusar numa conta nova apaga a conta.
server.nextIsNew = false
await win.click('.profile-card .btn-primary')
await signInWithGoogle()
await win.waitForSelector('.profile-card .plan-tag')
check('entrar de novo na mesma conta não repete os termos', !(await win.isVisible('.terms')))
await win.click('.set-row:has-text("Excluir conta") button')
await win.click('[role="alertdialog"] .btn-danger')
await win.waitForSelector('.profile-card .btn-primary')
check('excluir a conta chega ao servidor', called('DELETE /v1/me').at(-1)?.body.confirm === 'DELETE_MY_ACCOUNT' && server.account === null)
server.nextIsNew = true
await win.click('.profile-card .btn-primary')
await signInWithGoogle()
await win.waitForSelector('.terms')
check('termos: quem já desligou tudo não lê "já ligado"', (await win.textContent('.terms')).includes('hoje desligado') && !(await win.textContent('.terms')).includes('já ligado'))
await win.click('.terms-actions .btn-secondary')
await win.waitForSelector('[role="alertdialog"]')
await shot('terms-decline')
await win.click('[role="alertdialog"] .btn-primary')
await win.waitForSelector('.app-sidebar')
check('não aceitar numa conta nova apaga a conta', called('DELETE /v1/me').length === 2 && server.account === null)
check('e o app segue sem conta', !(await win.evaluate(() => window.folio.account.get())).account)

// ---------- Tema escuro ----------
if (shots) {
  await win.evaluate(() => window.folio.settings.set({ theme: 'dark' }))
  await win.emulateMedia({ colorScheme: 'dark' })
  await openSettings('Conta')
  await win.click('.profile-card .btn-primary')
  await shot('dark-sign-in')
  await signInWithGoogle()
  await win.waitForSelector('.terms')
  await shot('dark-terms')
  await win.click('.terms .btn-primary')
  await win.waitForSelector('.app-sidebar')
  for (const [label, name] of [['Conta', 'account'], ['Aparência', 'appearance'], ['Privacidade', 'privacy']]) {
    await openSettings(label)
    await shot(`dark-settings-${name}`)
  }
  await win.evaluate(() => window.folio.settings.set({ theme: 'light' }))
  await win.emulateMedia({ colorScheme: 'light' })
  for (const [label, name] of [['Aparência', 'appearance'], ['Metas', 'goals'], ['Dicionário', 'dictionary'], ['Biblioteca', 'library'], ['Sobre', 'about']]) {
    await openSettings(label)
    await shot(`settings-${name}`)
  }
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1024, 680))
  await openSettings('Privacidade')
  await shot('settings-privacy-1024')
}
await app.close()

// ---------- Sem servidor configurado (o app de hoje) ----------
await launch({ PINHA_API_URL: '' })
check('sem servidor, a barra não convida a entrar', !(await win.isVisible('.sidebar-account:has-text("Entrar")')))
await app.close()
api.close()

console.log(failed ? `\n${failed} verificação(ões) falharam` : '\nconta e dados: tudo certo')
process.exit(failed ? 1 : 0)
