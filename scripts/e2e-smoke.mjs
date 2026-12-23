// Teste de fumaça do fluxo principal, dirigindo o app Electron de verdade.
//   FOLIO_E2E_PDFS=<pasta com PDFs>  [FOLIO_E2E_SHOTS=<pasta p/ screenshots>]  npm run test:e2e
// Usa um perfil temporário (FOLIO_USER_DATA): não mexe na sua biblioteca real.
import { _electron as electron } from 'playwright-core'
import { existsSync, mkdirSync, mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const pdfDir = process.env.FOLIO_E2E_PDFS
if (!pdfDir || !existsSync(pdfDir)) {
  console.error('Defina FOLIO_E2E_PDFS com uma pasta que tenha PDFs.')
  process.exit(1)
}
const shots = process.env.FOLIO_E2E_SHOTS ?? join(root, 'out', 'e2e')
mkdirSync(shots, { recursive: true })
const userData = process.env.FOLIO_E2E_PROFILE ?? mkdtempSync(join(tmpdir(), 'folio-e2e-'))
const pdfs = readdirSync(pdfDir)
  .filter((f) => f.toLowerCase().endsWith('.pdf'))
  .filter((f) => !process.env.FOLIO_E2E_MATCH || f.includes(process.env.FOLIO_E2E_MATCH))
  .map((f) => join(pdfDir, f))

const results = {}
const check = (name, ok, info = '') => {
  results[name] = ok ? 'ok' : `FALHOU ${info}`
  console.log(`${ok ? '✓' : '✗'} ${name} ${info}`)
}

async function launch() {
  const app = await electron.launch({
    args: [join(root, 'out', 'main', 'index.js')],
    cwd: root,
    env: { ...process.env, FOLIO_USER_DATA: userData, ELECTRON_RENDERER_URL: '' }
  })
  const win = await app.firstWindow()
  await win.waitForSelector('.app-sidebar')
  win.on('console', (m) => m.type() === 'error' && console.log('  [renderer]', m.text()))
  win.on('pageerror', (e) => console.log('  [pageerror]', e.message))
  return { app, win }
}
const shot = (win, name) => win.screenshot({ path: join(shots, `${name}.png`) })
const nav = (win, label) => win.click(`.app-sidebar .nav-item:has-text("${label}")`)

// ---------- 1ª sessão: importar, processar, ler até a pág. 12 ----------
let { app, win } = await launch()
await shot(win, '01-vazio')

const imported = await win.evaluate((p) => window.folio.library.importFiles(p), pdfs)
check('importar PDFs', imported.length === pdfs.length, `${imported.length}/${pdfs.length}`)
await win.reload()
await win.waitForSelector('.app-sidebar')

const t0 = Date.now()
let docs = []
while (Date.now() - t0 < 8 * 60_000) {
  docs = await win.evaluate(() => window.folio.library.list())
  if (docs.every((d) => d.cover && d.pageCount && d.indexedAt)) break
  await win.waitForTimeout(2000)
}
check(
  'capas, metadados e índice',
  docs.every((d) => d.cover && d.pageCount && d.indexedAt),
  `${docs.filter((d) => d.indexedAt).length}/${docs.length} em ${Math.round((Date.now() - t0) / 1000)}s`
)
console.log('  títulos:', docs.map((d) => `${d.title} — ${d.author ?? '?'} (${d.pageCount}p)`).join(' | '))
await win.reload()
await win.waitForSelector('.hero, .empty')
await shot(win, '02-inicio')

await nav(win, 'Biblioteca')
await win.waitForSelector('.lib-grid')
await shot(win, '03-biblioteca')

const target = docs[0]
await win.click(`.lib-item:has(.name:text-is("${target.title.replace(/"/g, '\\"')}")) .cover`)
await win.waitForSelector('.textLayer span', { timeout: 30_000 })
await win.fill('.page-input input', '12')
await win.press('.page-input input', 'Enter')
await win.waitForTimeout(800)
await win.mouse.move(900, 500)
await win.mouse.wheel(0, 300)
await win.waitForTimeout(2500)
const cue = '.toast:has-text("Dê dois cliques numa palavra")'
check('primeira leitura: dica do duplo clique', await win.waitForSelector(cue, { timeout: 8000 }).then(() => true, () => false))
await shot(win, '04-leitor-pag12')
const savedPos = (await win.evaluate((id) => window.folio.library.get(id), target.id)).position
check('posição salva', savedPos?.page >= 12, JSON.stringify(savedPos))
await app.close()

// ---------- 2ª sessão: reabrir o app e continuar ----------
;({ app, win } = await launch())
await win.waitForSelector('.hero')
const heroText = await win.textContent('.hero')
check('Início oferece continuar', heroText.includes(`pág. ${savedPos.page}`), '')
await win.click('.hero .btn-primary')
await win.waitForSelector('.textLayer span', { timeout: 30_000 })
await win.waitForTimeout(1500)
const pageNow = await win.inputValue('.page-input input')
const toast = (await win.textContent('.toast-wrap')) ?? ''
check('retomou na mesma página após reiniciar', Number(pageNow) === savedPos.page, `página ${pageNow}`)
check('toast "Voltar ao início"', /Retomado na pág\. \d+/.test(toast) && toast.includes('Voltar ao início'))
await shot(win, '05-retomada')
// A dica esperaria o aviso de "Retomado" sair (9,5 s): passa desse tempo para ter certeza.
await win.waitForTimeout(9500)
check('a dica não volta', !(await win.isVisible(cue)))

// ---------- Dicionário: duplo clique numa palavra ----------
const rect = await win.evaluate(() => {
  const vh = window.innerHeight
  const spans = [...document.querySelectorAll('.page .textLayer span')].filter((s) => {
    const r = s.getBoundingClientRect()
    return r.top > 140 && r.bottom < vh - 200 && r.width > 0
  })
  const common = /^(because|between|different|important|something|through|without|another|example|however|people|products|product|design|designers)$/i
  for (const s of spans) {
    const node = s.firstChild
    if (!node || node.nodeType !== 3) continue
    const re = /\b([a-z]{8,13})\b/g
    let m
    while ((m = re.exec(node.textContent))) {
      if (common.test(m[1])) continue
      const range = document.createRange()
      range.setStart(node, m.index)
      range.setEnd(node, m.index + m[1].length)
      const r = range.getBoundingClientRect()
      if (r.width > 10) return { word: m[1], x: r.left + r.width / 2, y: r.top + r.height / 2 }
    }
  }
  return null
})
check('achou palavra na página', !!rect, rect?.word ?? '')
if (rect) {
  await win.mouse.dblclick(rect.x, rect.y)
  await win.waitForSelector('.popover', { timeout: 5000 })
  await win.waitForFunction(() => !document.querySelector('.popover .skeleton'), null, { timeout: 20_000 }).catch(() => {})
  await win.waitForTimeout(500)
  await shot(win, '06-popover')
  const popText = await win.textContent('.popover')
  check('popover com IPA/significado', /\/.+\//.test(popText) || popText.includes('Significado'), '')
  check('tradução PT', !/Sem tradução|Sem conexão/.test(popText), '')
  await win.click('.popover .btn-primary:has-text("Guardar palavra")')
  await win.waitForTimeout(600)
  const vocab = await win.evaluate(() => window.folio.vocab.list())
  check('palavra salva com página', vocab.length === 1 && vocab[0].occurrences[0]?.page > 0, vocab[0]?.term)
  await win.keyboard.press('Escape')
}

// ---------- Salvar página e trecho ----------
await win.click('.reader-toolbar [aria-label="Salvar esta página"]')
await win.waitForTimeout(400)

await nav(win, 'Salvos')
await win.waitForSelector('.saved-panes, .card.empty')
await win.waitForTimeout(800)
await shot(win, '07-salvos')
await win.click('.segmented button:has-text("Páginas")')
await win.waitForTimeout(300)
await shot(win, '08-salvos-paginas')

// Estatísticas saíram da barra (Clubes no lugar): abrem pela nota de dias seguidos.
await win.click('.app-sidebar .sidebar-note')
await win.waitForSelector('.kpis')
await shot(win, '09-estatisticas')

await nav(win, 'Início')
await win.waitForSelector('.hero')
await shot(win, '10-inicio-final')
await app.close()

console.log('\nperfil de teste:', userData)
console.log('screenshots:', shots)
const failed = Object.values(results).filter((r) => r !== 'ok').length
process.exit(failed ? 1 : 0)
