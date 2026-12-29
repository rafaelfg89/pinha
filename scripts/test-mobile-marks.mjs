// Marcação de texto nas páginas do leitor do celular (mobile/assets/reader), num Chrome com toque.
//   FOLIO_E2E_BOOKS=<pasta com .pdf, .epub e .txt>  [FOLIO_E2E_SHOTS=<pasta>]  npm run test:mobile-marks
import assert from 'node:assert/strict'
import { mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const folder = process.env.FOLIO_E2E_BOOKS
if (!folder) {
  console.error('Defina FOLIO_E2E_BOOKS com uma pasta que tenha .pdf, .epub e .txt.')
  process.exit(1)
}
const shots = process.env.FOLIO_E2E_SHOTS
if (shots) mkdirSync(shots, { recursive: true })
// o Chrome da máquina, invisível e com perfil temporário: nada para baixar
const browser = await chromium.launch({ channel: 'chrome' })
const SETTINGS = { theme: 'light', size: 100, font: 'original', lineHeight: 'normal', justify: false }

async function open(format, marks = [], settings = SETTINGS, locator = null) {
  const context = await browser.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  const page = await context.newPage()
  page.on('pageerror', (e) => console.log('  [pageerror]', e.message))
  await page.addInitScript(() => {
    if (window !== window.top) return
    window.events = []
    // o foliate esconde a página dele num shadow DOM fechado; aberto, dá para contar as marcas
    const attach = Element.prototype.attachShadow
    Element.prototype.attachShadow = function () {
      return attach.call(this, { mode: 'open' })
    }
    window.ReactNativeWebView = { postMessage: (m) => window.events.push(JSON.parse(m)) }
  })
  const html = readFileSync(join(root, 'mobile/assets/reader', format === 'pdf' ? 'pdf.html' : 'book.html'), 'utf8')
  await page.route('https://reader.invalid/', (r) => r.fulfill({ contentType: 'text/html', body: html }))
  await page.goto('https://reader.invalid/')
  const b64 = readFileSync(join(folder, readdirSync(folder).find((f) => f.endsWith(`.${format}`)))).toString('base64')
  const send = (msg) => page.evaluate((m) => window.__pinha.receive(m), msg)
  await send({ type: 'begin', name: `livro.${format}`, format, chunks: 1 })
  await send({ type: 'chunk', i: 0, b64 })
  await send({ type: 'end', locator, settings, marks })
  await page.waitForFunction(() => window.events.some((e) => e.type === 'opened'))
  await page.waitForTimeout(900)
  const events = (type) => page.evaluate((t) => window.events.filter((e) => e.type === t), type)
  const last = async (type) => (await events(type)).at(-1)
  return { page, send, events, last, context }
}

/** Onde está o texto do livro: a página ou o quadro do capítulo. */
const bookFrame = (page, format) => (format === 'epub' ? page.frames().find((f) => f !== page.mainFrame() && f.url().startsWith('blob:')) : page.mainFrame())

/** Meio da palavra na janela, com o deslocamento do quadro. */
async function wordPoint(page, format, word) {
  const frame = bookFrame(page, format)
  const at = await frame.evaluate((w) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const i = n.data.indexOf(w)
      if (i < 0 || n.parentElement.closest('script, style')) continue
      const r = document.createRange()
      r.setStart(n, i)
      r.setEnd(n, i + w.length)
      const box = r.getBoundingClientRect()
      if (box.width) return { x: box.left + box.width / 2, y: box.top + box.height / 2 }
    }
    return null
  }, word)
  assert.ok(at, `${format}: achou “${word}”`)
  if (frame === page.mainFrame()) return at
  const box = await (await frame.frameElement()).boundingBox()
  return { x: at.x + box.x, y: at.y + box.y }
}

/** O Chrome de computador não seleciona com toque longo: a palavra entra na seleção pelo código. */
const selectWord = (page, format, word) =>
  bookFrame(page, format).evaluate((w) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const i = n.data.indexOf(w)
      if (i >= 0 && !n.parentElement.closest('script, style')) return document.getSelection().setBaseAndExtent(n, i, n, i + w.length)
    }
  }, word)

/** Estende a seleção até o fim da palavra, como quem arrasta a alça. */
const extendTo = (page, format, word) =>
  bookFrame(page, format).evaluate((w) => {
    const sel = document.getSelection()
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    let past = false
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      past ||= n === sel.anchorNode
      const i = past ? n.data.indexOf(w) : -1
      if (i >= 0) return sel.extend(n, i + w.length)
    }
  }, word)

const countMarks = (page, format) =>
  format === 'epub'
    ? page.evaluate(() => {
        const roots = [document]
        let n = 0
        while (roots.length) {
          const r = roots.pop()
          n += r.querySelectorAll('svg g[fill^="var(--mark-"]').length
          for (const el of r.querySelectorAll('*')) if (el.shadowRoot) roots.push(el.shadowRoot)
        }
        return n
      })
    : page.locator('.text-marks > div').evaluateAll((els) => els.filter((el) => getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)').length)

async function check(format) {
  const { page, send, events, last, context } = await open(format)

  // Toque simples continua sendo dicionário
  await page.touchscreen.tap(...Object.values(await wordPoint(page, format, 'jandaia')))
  await page.waitForTimeout(500)
  assert.equal((await last('word'))?.word, 'jandaia', `${format}: toque abre o dicionário`)
  assert.equal((await events('selection')).length, 0)
  await send({ type: 'clearMark' })

  // Selecionar uma palavra e estender a seleção
  await selectWord(page, format, 'bravios')
  await page.waitForTimeout(500)
  assert.equal((await last('selection'))?.text, 'bravios', `${format}: a seleção chega ao app`)
  await extendTo(page, format, 'esmeralda')
  await page.waitForTimeout(500)
  const quote = await last('selection')
  assert.match(quote.text, /^bravios de minha terra natal.*líquida esmeralda$/, `${format}: trecho estendido`)
  assert.ok(quote.locator && quote.page >= 1, `${format}: ponto e página`)
  const words = (await events('word')).length

  // Marcar: o app manda a marca e desfaz a seleção
  const mark = { id: 'm1', page: quote.page, locator: quote.locator, text: quote.text, color: 'green' }
  await send({ type: 'marks', marks: [mark] })
  await send({ type: 'clearSelection' })
  await page.waitForTimeout(500)
  assert.equal((await events('deselect')).length, 1, `${format}: a seleção sai`)
  assert.ok((await countMarks(page, format)) >= 1, `${format}: a marca aparece`)
  if (shots) await page.screenshot({ path: join(shots, `celular-${format}.png`) })

  // Tocar na marca avisa o app, com a palavra tocada
  await page.touchscreen.tap(...Object.values(await wordPoint(page, format, 'terra')))
  await page.waitForTimeout(400)
  assert.deepEqual(
    await last('mark').then((m) => [m?.id, m?.word]),
    ['m1', 'terra'],
    `${format}: toque na marca`
  )
  assert.equal((await events('word')).length, words, `${format}: e não abre o dicionário direto`)

  // Com um trecho selecionado, o toque fora só desfaz a seleção
  await selectWord(page, format, 'Serenai')
  await page.waitForTimeout(500)
  await page.touchscreen.tap(...Object.values(await wordPoint(page, format, 'docemente')))
  await page.waitForTimeout(500)
  assert.equal((await events('deselect')).length, 2, `${format}: toque fora desfaz`)
  assert.equal((await events('word')).length, words, `${format}: sem abrir o dicionário`)

  // Tirar a marca
  await send({ type: 'marks', marks: [] })
  await page.waitForTimeout(300)
  assert.equal(await countMarks(page, format), 0, `${format}: a marca sai`)
  assert.deepEqual(await events('error'), [], `${format}: sem erros`)
  await context.close()

  // Reabrir com a marca salva, em letra maior e no tema escuro
  // o tema vem do app antes de o livro abrir: a cor já tem de estar lá
  const again = await open(format, [mark], { ...SETTINGS, theme: 'dark', size: 130 }, quote.locator)
  assert.ok((await countMarks(again.page, format)) >= 1, `${format}: a marca volta ao reabrir`)
  if (shots) await again.page.screenshot({ path: join(shots, `celular-${format}-escuro.png`) })
  assert.deepEqual(await again.events('error'), [], `${format}: reabre sem erros`)
  await again.context.close()
  console.log(`✓ ${format}`)
}

const results = await Promise.allSettled(['pdf', 'epub', 'txt'].map(check))
await browser.close()
for (const r of results) if (r.status === 'rejected') console.error(r.reason?.message ?? r.reason)
if (results.some((r) => r.status === 'rejected')) process.exit(1)
console.log('marcação no leitor do celular conferida')
