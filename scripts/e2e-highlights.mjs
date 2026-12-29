// Marcação de texto e sequência de leitura no app Electron de verdade.
//   FOLIO_E2E_PDFS=<pasta com um PDF de texto>  [FOLIO_E2E_SHOTS=<pasta>]  npm run test:e2e:highlights
// Usa um perfil temporário (FOLIO_USER_DATA): não mexe na sua biblioteca real.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, renameSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const pdfDir = process.env.FOLIO_E2E_PDFS
const pdf = pdfDir && readdirSync(pdfDir).find((f) => f.toLowerCase().endsWith('.pdf'))
if (!pdf) {
  console.error('Defina FOLIO_E2E_PDFS com uma pasta que tenha um PDF.')
  process.exit(1)
}
const shots = process.env.FOLIO_E2E_SHOTS ?? join(root, 'out', 'e2e')
mkdirSync(shots, { recursive: true })
const userData = mkdtempSync(join(tmpdir(), 'folio-marks-'))

async function launch() {
  const app = await electron.launch({
    args: [join(root, 'out', 'main', 'index.js')],
    cwd: root,
    env: { ...process.env, FOLIO_USER_DATA: userData, ELECTRON_RENDERER_URL: '' }
  })
  const win = await app.firstWindow()
  await win.waitForSelector('.app-sidebar')
  win.setDefaultTimeout(8000)
  win.on('pageerror', (e) => console.log('  [pageerror]', e.message))
  return { app, win }
}
const shot = async (win, name) => {
  await win.waitForTimeout(400) // fim das animações
  await win.screenshot({ path: join(shots, `${name}.png`) })
}
const step = (name) => console.log(`✓ ${name}`)
const marksOf = (win) => win.evaluate(() => window.folio.highlights.list())

/** Linhas de texto da página 1, com as medidas na janela. */
const lines = (win) =>
  win.evaluate(() =>
    [...document.querySelectorAll('.page[data-page-number="1"] .textLayer span')]
      .filter((s) => s.textContent.trim().length > 12)
      .map((s) => ({ text: s.textContent, ...s.getBoundingClientRect().toJSON() }))
  )
async function drag(win, from, to) {
  await win.mouse.move(from.x, from.y)
  await win.mouse.down()
  await win.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 5 })
  await win.mouse.move(to.x, to.y, { steps: 5 })
  await win.waitForTimeout(100) // a seleção alcança o ponteiro
  await win.mouse.up()
}

let { app, win } = await launch()
const [doc] = await win.evaluate((p) => window.folio.library.importFiles(p), [join(pdfDir, pdf)])
// capa, metadados e índice prontos: nada mais muda a tela durante o teste
await win.waitForFunction(async (id) => (await window.folio.library.list()).find((d) => d.id === id)?.indexedAt, doc.id, { timeout: 30_000, polling: 300 })
await win.reload()
const openBook = async () => {
  await win.waitForSelector('.app-sidebar')
  await win.click('.app-sidebar .nav-item:nth-of-type(1)')
  await win.click('.hero .btn-primary, .hero button')
  await win.waitForSelector('.page[data-page-number="1"] .textLayer span')
  await win.waitForTimeout(2000) // a página assenta no zoom salvo
}
await openBook()

// Marcar três linhas
let [a, , c] = await lines(win)
await drag(win, { x: a.left + 2, y: a.top + a.height / 2 }, { x: c.left + c.width / 2, y: c.top + c.height / 2 })
await win.waitForSelector('.popover .swatches').catch(async (e) => {
  await shot(win, 'erro')
  throw e
})
await shot(win, 'marca-1-escolher-cor')
await win.click('.popover .swatch[data-color="green"]')
await win.waitForSelector('.text-marks [data-color="green"]')
let [mark] = await marksOf(win)
assert.equal(mark.color, 'green')
assert.match(mark.locator, /^1#\d+$/)
assert.ok(mark.text.startsWith(a.text.trim().slice(0, 15)), mark.text)
assert.equal(await win.locator('.text-marks > div').count(), 3, 'um retângulo por linha')
const over = await win.evaluate(() => document.querySelector('.text-marks > div').getBoundingClientRect().toJSON())
assert.ok(Math.abs(over.top - a.top) < 6 && Math.abs(over.left - a.left) < 6, 'a marca cobre a linha')
await shot(win, 'marca-2-pintada')
step('marcar um trecho pinta as linhas e guarda cor e ponto')

// Clicar na marca: trocar a cor
const inside = { x: a.left + 60, y: a.top + a.height / 2 }
await win.mouse.click(inside.x, inside.y)
await win.waitForSelector('.popover .swatch[data-color="green"][aria-pressed="true"]')
await shot(win, 'marca-3-editar')
await win.click('.popover .swatch[data-color="pink"]')
await win.waitForSelector('.text-marks [data-color="pink"]')
assert.equal((await marksOf(win))[0].color, 'pink')
step('clicar na marca troca a cor')

// Dois cliques numa palavra marcada: dicionário
await win.mouse.dblclick(inside.x, inside.y)
await win.waitForSelector('.popover')
await win.waitForTimeout(500)
assert.equal(await win.locator('.popover .swatches').count(), 0, 'dois cliques abrem o dicionário')
await shot(win, 'marca-3b-dicionario')
await win.keyboard.press('Escape')
step('dois cliques na palavra marcada ainda abrem o dicionário')

// Zoom: a marca acompanha
await win.keyboard.press('Control+Equal')
await win.waitForTimeout(1200)
;[a] = await lines(win)
const zoomed = await win.evaluate(() => document.querySelector('.text-marks > div').getBoundingClientRect().toJSON())
assert.ok(Math.abs(zoomed.top - a.top) < 8 && Math.abs(zoomed.left - a.left) < 8, 'a marca acompanha o zoom')
step('a marca acompanha o zoom')

// Remover e desfazer
await win.mouse.click(a.left + 60, a.top + a.height / 2)
await win.click('.popover button[aria-label="Remover marca"]')
await win.waitForFunction(() => !document.querySelector('.text-marks'))
assert.equal((await marksOf(win)).length, 0)
await win.click('.toast button:has-text("Desfazer")')
await win.waitForSelector('.text-marks [data-color="pink"]')
step('remover e desfazer')

// Salvos
await win.evaluate(() => document.querySelector('.reader-top button, .reader-bar button')?.click())
await win.waitForSelector('.app-sidebar')
await win.click('.app-sidebar .nav-item:has-text("Salvos")')
await win.click('.segmented button:has-text("Trechos")')
await win.waitForSelector('.quote-card[data-color="pink"]')
assert.equal(await win.evaluate(() => getComputedStyle(document.querySelector('.quote-card')).borderLeftWidth), '6px', 'o cartão mostra a cor')
await shot(win, 'marca-4-salvos')
step('o trecho aparece em Salvos com a cor')
await app.close()

// ---------- Sequência ----------
const db = new DatabaseSync(join(userData, 'pinha.db'))
const localDay = (ago) => {
  const d = new Date()
  d.setHours(12, 0, 0, 0)
  d.setDate(d.getDate() - ago)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
for (const ago of [1, 2, 3, 4, 5, 6, 9, 10, 14]) db.prepare(`INSERT OR REPLACE INTO reading_days (day, document_id, seconds, pages, updated_at) VALUES (?, ?, 900, 8, 1)`).run(localDay(ago), doc.id)
db.close()
;({ app, win } = await launch())
await win.waitForSelector('.week-card .streak-days .read')
assert.match(await win.innerText('.week-card'), /6 dias seguidos[\s\S]*chegue a 7 dias/)
await shot(win, 'sequencia-1-em-aberto')
await win.evaluate((id) => window.folio.stats.addReading(id, 120, 3), doc.id)
await win.reload()
await win.waitForSelector('.week-card')
await win.waitForTimeout(500)
assert.match(await win.innerText('.week-card'), /Uma semana inteira de leitura!/)
await shot(win, 'sequencia-2-conquista')
await win.click('.week-card')
await win.waitForSelector('.streak-card')
assert.equal(await win.locator('.streak-card .day').count(), 35)
await shot(win, 'sequencia-3-estatisticas')
step('sequência em aberto, conquista e calendário')

// ---------- Livro não encontrado ----------
if (process.env.FOLIO_E2E_MISSING) {
  renameSync(join(pdfDir, pdf), join(pdfDir, `${pdf}.fora`))
  try {
    await win.click('.app-sidebar .nav-item:nth-of-type(1)')
    await win.click('.hero .btn-primary, .hero button')
    await win.waitForSelector('.state-card')
    await win.waitForTimeout(500)
    await shot(win, 'livro-nao-encontrado')
    step('livro não encontrado')
  } finally {
    renameSync(join(pdfDir, `${pdf}.fora`), join(pdfDir, pdf))
  }
}
await app.close()
console.log('marcação e sequência conferidas')
