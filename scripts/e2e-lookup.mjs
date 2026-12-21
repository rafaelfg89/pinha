// Busca do livro de papel no Open Library, no app Electron de verdade.
//   npm run test:e2e:lookup                 rede trocada por respostas fixas
//   npm run test:e2e:lookup -- --live       mais uma busca no serviço real
//   FOLIO_E2E_SHOTS=<pasta>                 guarda screenshots
// Perfil temporário. Só o `fetch` do processo principal é trocado; o resto é o app como ele é.
import { _electron as electron } from 'playwright-core'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const shots = process.env.FOLIO_E2E_SHOTS
if (shots) mkdirSync(shots, { recursive: true })
const userData = mkdtempSync(join(tmpdir(), 'pinha-lookup-e2e-'))
const art = join(root, 'src/renderer/src/assets/illustrations')

let failed = 0
const check = (name, ok, info = '') => {
  if (!ok) failed++
  console.log(`${ok ? '✓' : '✗'} ${name} ${info}`)
}

const work = (n, title, extra = {}) => ({
  key: `/works/OL${n}W`,
  title,
  author_name: ['Machado de Assis'],
  cover_i: n,
  number_of_pages_median: 200 + n,
  subject: ['Fiction', 'Brazilian fiction'],
  editions: { docs: [{ key: `/books/OL${n}M`, title, cover_i: n, language: ['por'], publisher: [`Editora ${n}`], isbn: ['9788535914849'] }] },
  ...extra
})

let app, win
async function launch() {
  app = await electron.launch({
    args: [join(root, 'out', 'main', 'index.js')],
    cwd: root,
    env: { ...process.env, FOLIO_USER_DATA: userData, ELECTRON_RENDERER_URL: '', PINHA_API_URL: '' }
  })
  win = await app.firstWindow()
  win.on('pageerror', (e) => check('sem erro na página', false, e.message))
  await win.waitForSelector('.app-sidebar')
}

/** Respostas fixas no lugar da rede. `net` muda durante o teste. */
async function stubNetwork() {
  const covers = ['person-shelf.webp', 'person-lantern.webp', 'person-napping.webp'].map((f) => readFileSync(join(art, f)).toString('base64'))
  await app.evaluate((_electron, covers) => {
    const net = (globalThis.__net = { calls: [], docs: {}, mode: 'ok', slow: {}, coverDelay: 0, coverFails: false, pages: 288 })
    globalThis.__realFetch = globalThis.fetch
    const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
    const wait = (ms, signal) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, ms)
        signal?.addEventListener('abort', () => (clearTimeout(timer), net.calls.push('aborted'), reject(new DOMException('x', 'AbortError'))))
      })
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input))
      net.calls.push(url.href)
      if (url.hostname === 'covers.openlibrary.org') {
        await wait(net.coverDelay)
        if (net.coverFails) return new Response('', { status: 404 })
        const n = Number(/id\/(\d+)/.exec(url.pathname)[1])
        return new Response(Buffer.from(covers[n % covers.length], 'base64'), { headers: { 'content-type': 'image/webp' } })
      }
      if (url.hostname !== 'openlibrary.org') throw new TypeError('host inesperado: ' + url.hostname)
      if (net.mode === 'offline') throw new TypeError('fetch failed')
      if (net.mode === 'busy') return json({}, 429)
      if (url.pathname !== '/search.json') return json({ number_of_pages: net.pages })
      const q = url.searchParams.get('q')
      if (net.slow[q]) await wait(net.slow[q], init?.signal)
      return json({ docs: net.docs[q] ?? [] })
    }
  }, covers)
}
const net = (patch) => app.evaluate((_e, p) => void Object.assign(globalThis.__net, p), patch)
const calls = () => app.evaluate(() => globalThis.__net.calls)
const searches = async () => (await calls()).filter((c) => c.includes('/search.json'))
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
const search = () => win.locator('.book-search input')
const field = (label) => win.getByLabel(label, { exact: true })
const status = () => win.textContent('.lookup-status')
const openForm = async () => {
  await win.click('.app-sidebar .nav-item:has-text("Biblioteca")')
  await win.click('button:has-text("Livro de papel")')
  await win.waitForSelector('.paper-form')
}
const pickFirst = () => win.click('.lookup-results button >> nth=0')
const books = () => win.evaluate(() => window.folio.paper.list())

await launch()
await win.evaluate(() => window.folio.settings.set({ language: 'pt-BR', theme: 'light', userName: 'Clara' }))
await win.reload()
await win.waitForSelector('.app-sidebar')
await stubNetwork()
await net({
  docs: {
    'dom casmurro': [work(1, 'Dom Casmurro'), work(2, 'Dom Casmurro ilustrado'), work(3, 'Capitu e Dom Casmurro'), work(4, 'Dom'), work(5, 'Casmurro'), work(6, 'Dom, o sexto resultado')],
    'sem dados': [{ key: '/works/OL9W', title: 'Livro sem dados' }],
    'segunda busca': [work(7, 'Segunda busca')],
    'primeira busca': [work(8, 'Primeira busca')],
    'capa lenta': [work(10, 'Capa lenta')]
  }
})

// ---------- Buscar ----------
await openForm()
check('o cursor começa na busca', await search().evaluate((e) => e === document.activeElement))
await shot('form')
await search().pressSequentially('dom casmurro', { delay: 40 })
check('mostra que está procurando', (await status()).includes('Procurando'))
await win.waitForSelector('.lookup-results')
check('uma consulta só, depois que a digitação para', (await searches()).length === 1)
check('no máximo 5 resultados', (await win.locator('.lookup-results li').count()) === 5)
const first = await win.textContent('.lookup-results li >> nth=0')
check('resultado com título, autor e editora', ['Dom Casmurro', 'Machado de Assis', 'Editora 1'].every((x) => first.includes(x)))
check('capas nos resultados', await until(async () => (await win.locator('.lookup-thumb img').count()) === 5))
check('a tela não diz de onde vêm os dados', !/open library|archive/i.test(await win.textContent('.paper-form')))
await shot('results')

// ---------- Teclado ----------
await win.keyboard.press('ArrowDown')
await win.keyboard.press('ArrowDown')
check('setas andam pelos resultados', (await win.evaluate(() => document.activeElement.textContent)).includes('ilustrado'))
await win.keyboard.press('Escape')
check('Esc fecha a lista e mantém o formulário', !(await win.isVisible('.lookup-results')) && (await win.isVisible('.paper-form')))
await search().press('Enter')
await win.waitForSelector('.lookup-results')
await win.keyboard.press('ArrowDown')
await win.keyboard.press('Enter')

// ---------- Preencher ----------
check('preenche título e autor', (await field('Título').inputValue()) === 'Dom Casmurro' && (await field('Autor').inputValue()) === 'Machado de Assis')
check('páginas da edição escolhida', await until(async () => (await field('Número de páginas').inputValue()) === '288'))
check('preenche o gênero', (await win.textContent('.picker')).includes('Ficção'))
check('traz a capa', await until(() => win.isVisible('.paper-form-cover .cover img')))
check('só preenche: a lista some e nenhum aviso fica', (await status()) === '' && !(await win.isVisible('.lookup-results')))
await shot('filled')
await win.click('.picker')
await win.waitForSelector('[role="menuitemradio"]')
check('lista de gêneros da marca, com o atual marcado', (await win.locator('[role="menuitemradio"]').count()) === 20 && (await win.textContent('[aria-checked="true"].option-item')).includes('Ficção'))
await shot('genres')
await win.click('.option-item:has-text("Romance de amor")')
await field('Autor').fill('Joaquim Maria')
await win.click('.paper-form .dialog-actions .btn-primary')
await win.waitForSelector('.paper-page')
let [book] = await books()
check('salva com as correções da pessoa', book.author === 'Joaquim Maria' && book.genre === 'romance' && book.isbn === '9788535914849' && book.pageCount === 288)
check('gênero na página do livro', (await win.textContent('.paper-hero')).includes('Romance de amor'))
check('capa guardada na pasta do app, em JPEG', book.coverImage?.startsWith('data:image/jpeg') && readdirSync(join(userData, 'paper-covers')).length === 1)
const large = (await calls()).filter((c) => c.includes('-L.jpg'))
check('capa grande baixada uma vez só', large.length === 1)
await shot('book-page')

// ---------- A capa da pessoa vence ----------
await openForm()
await app.evaluate(({ dialog }, p) => void (dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] })), join(art, 'person-ribbon.webp'))
await win.click('.paper-form button:has-text("Escolher foto")')
await win.waitForSelector('.paper-form-cover .cover img')
const mine = await win.getAttribute('.paper-form-cover .cover img', 'src')
await search().fill('dom casmurro')
await pickFirst()
await win.waitForTimeout(1500)
check('a busca não troca a foto que a pessoa escolheu', (await win.getAttribute('.paper-form-cover .cover img', 'src')) === mine)
check('nem baixa outra capa grande', (await calls()).filter((c) => c.includes('-L.jpg')).length === 1)

// ---------- Buscar de novo ----------
await field('Autor').fill('Escrito à mão')
await search().fill('sem dados')
await pickFirst()
check('sem autor na busca, fica o que a pessoa digitou; as páginas da busca anterior saem', (await field('Autor').inputValue()) === 'Escrito à mão' && (await field('Número de páginas').inputValue()) === '')

// ---------- Busca nova cancela a anterior ----------
await net({ slow: { 'primeira busca': 6000 } })
await search().fill('primeira busca')
await until(async () => (await searches()).some((c) => c.includes('primeira')))
await search().fill('segunda busca')
await win.waitForSelector('.lookup-results')
check('vale a última busca, e a anterior é cancelada', (await win.textContent('.lookup-results')).includes('Segunda busca') && (await calls()).includes('aborted'))

// ---------- Estados ----------
await search().fill('nada disso existe')
check('nada encontrado', await until(async () => (await status()).includes('Não achamos esse livro')))
await shot('empty')
await net({ mode: 'offline' })
await search().fill('sem internet agora')
check('sem internet', await until(async () => (await status()).includes('Sem internet agora')))
await shot('offline')
await net({ mode: 'busy' })
await search().press('Enter')
check('serviço ocupado', await until(async () => (await status()).includes('Tente de novo em instantes')))
await field('Título').fill('Digitado à mão')
await win.click('.paper-form .dialog-actions .btn-primary')
await win.waitForSelector('.paper-page')
check('sem rede, dá para cadastrar à mão', (await books()).some((b) => b.title === 'Digitado à mão'))

// ---------- Salvar antes de a capa chegar ----------
await net({ mode: 'ok', slow: {}, coverDelay: 2500 })
await openForm()
await search().fill('capa lenta')
await pickFirst()
await win.click('.paper-form .dialog-actions .btn-primary')
await win.waitForSelector('.paper-page')
const slow = (await books()).find((b) => b.title === 'Capa lenta')
check('salvar não espera a capa', slow && slow.coverImage === null)
check('a capa entra no livro quando chega', await until(async () => !!(await win.evaluate((id) => window.folio.paper.get(id), slow.id)).coverImage))
check('e aparece na tela sem recarregar', await until(() => win.isVisible('.paper-hero .cover img')))

// ---------- Capa que falha ----------
await net({ coverDelay: 0, coverFails: true })
await openForm()
await search().fill('segunda busca')
await pickFirst()
await win.waitForTimeout(800)
check('sem capa, fica a cor de papel, sem aviso', !(await win.isVisible('.paper-form-cover .cover img')) && !(await win.isVisible('[role="alertdialog"]')))

// ---------- O renderer não fala com a rede ----------
const blocked = await win.evaluate(() => fetch('https://openlibrary.org/').then(() => false, () => true))
check('a tela não acessa o Open Library direto', blocked)
check('só openlibrary.org recebe pedidos, sem dado da conta', (await calls()).every((c) => c === 'aborted' || /^https:\/\/(covers\.)?openlibrary\.org\//.test(c)))

// ---------- Janela baixa e tema escuro ----------
if (shots) {
  await net({ coverFails: false })
  await win.evaluate(() => window.folio.settings.set({ theme: 'dark' }))
  await win.emulateMedia({ colorScheme: 'dark' })
  await search().fill('dom casmurro')
  await win.waitForSelector('.lookup-thumb img')
  await win.waitForTimeout(500)
  await shot('dark-results')
  await pickFirst()
  await win.waitForTimeout(1500)
  await shot('dark-filled')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1024, 680))
  await shot('dark-filled-680')
  await win.click('.picker')
  await shot('dark-genres-680')
}
await app.close()

// ---------- Offline depois de fechar ----------
await launch()
;[book] = (await books()).filter((b) => b.title === 'Dom Casmurro')
check('a capa continua depois de reabrir, sem rede', !!book.coverImage)
await win.click('.app-sidebar .nav-item:has-text("Ajustes")')
await win.click('.settings-nav button:has-text("Sobre")')
check('o crédito mora em Sobre', (await win.textContent('.settings-panel')).includes('Open Library'))

if (process.argv.includes('--live')) {
  await openForm()
  await search().fill('torto arado')
  await win.waitForSelector('.lookup-results', { timeout: 20_000 })
  const text = await win.textContent('.book-search')
  check('serviço real: acha "Torto arado"', /Torto arado/i.test(text) && /Itamar/i.test(text), text.slice(0, 160))
  await until(async () => (await win.locator('.lookup-thumb img').count()) > 0, 15_000)
  await shot('live-results')
  await pickFirst()
  check('serviço real: capa grande chega', await until(() => win.isVisible('.paper-form-cover .cover img'), 25_000))
  await shot('live-filled')
}
await app.close()

console.log(failed ? `\n${failed} verificação(ões) falharam` : '\nbusca de livros: tudo certo')
process.exit(failed ? 1 : 0)
