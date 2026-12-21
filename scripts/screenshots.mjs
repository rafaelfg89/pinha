// Gera as capturas de tela do README com uma biblioteca de demonstração (perfil temporário).
//   npx electron-vite build
//   $env:DEMO_PDFS = "<pasta com PDFs em domínio público>"; node scripts/screenshots.mjs
// Espera encontrar livros com títulos começando por Frankenstein, Pride, Moby e Alice.
import { _electron as electron } from 'playwright-core'
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = process.cwd()
const pdfDir = process.env.DEMO_PDFS
if (!pdfDir) throw new Error('Defina DEMO_PDFS')
const out = join(root, 'docs', 'screenshots')
mkdirSync(out, { recursive: true })
const profile = mkdtempSync(join(tmpdir(), 'pinha-shots-'))
const pdfs = readdirSync(pdfDir).filter((f) => f.toLowerCase().endsWith('.pdf')).map((f) => join(pdfDir, f))

const app = await electron.launch({
  args: [join(root, 'out', 'main', 'index.js')],
  cwd: root,
  env: { ...process.env, FOLIO_USER_DATA: profile, ELECTRON_RENDERER_URL: '' }
})
const win = await app.firstWindow()
win.on('pageerror', (e) => console.log('[pageerror]', e.message))
await win.waitForSelector('.app-sidebar')
const shot = async (name) => {
  await win.waitForTimeout(700)
  await win.screenshot({ path: join(out, `${name}.png`) })
  console.log('shot', name)
}
const nav = (label) => win.click(`.app-sidebar .nav-item:has-text("${label}")`)
const openFromLibrary = async (title) => {
  await nav('Biblioteca')
  await win.waitForSelector('.lib-grid')
  await win.click(`.lib-item:has(.name:text-is("${title}")) .cover`)
  await win.waitForSelector('.textLayer span', { timeout: 30000 })
}

await win.evaluate((p) => window.folio.library.importFiles(p), pdfs)
await win.reload()
await win.waitForSelector('.app-sidebar')
for (let i = 0; i < 120; i++) {
  const docs = await win.evaluate(() => window.folio.library.list())
  if (docs.every((d) => d.cover && d.indexedAt)) break
  await win.waitForTimeout(1500)
}
const docs = await win.evaluate(() => window.folio.library.list())
const byTitle = (t) => docs.find((d) => d.title.startsWith(t))

// Progresso e tempo de leitura de demonstração
for (const [t, page] of [['Moby', 22], ['Alice', 31], ['Pride', 41]]) {
  await win.evaluate(([id, p]) => window.folio.progress.save(id, { page: p, top: null, left: null, scale: 'auto' }), [byTitle(t).id, page])
  await win.evaluate((id) => window.folio.library.markOpened(id), byTitle(t).id)
  await win.waitForTimeout(30)
}
await win.evaluate((id) => window.folio.stats.addReading(id, 2280, 23), byTitle('Pride').id)

// Palavras salvas a partir de consultas reais
for (const w of ['countenance', 'melancholy', 'wretch', 'curious']) {
  const entry = await win.evaluate((x) => window.folio.dictionary.lookup(x), w)
  const hit = (await win.evaluate((x) => window.folio.dictionary.contexts(x), w)).hits[0]
  await win.evaluate((i) => window.folio.vocab.save(i), {
    term: w,
    entry,
    documentId: hit?.documentId ?? null,
    page: hit?.page ?? null,
    sentence: hit ? hit.snippet.replace(/[«»]/g, '').replace(/^…|…$/g, '').trim() : null
  })
}

// Frankenstein, capítulo 5: duplo clique em "dreary"
const frank = byTitle('Frankenstein')
const dreary = (await win.evaluate(() => window.folio.dictionary.contexts('dreary'))).hits.find(
  (h) => h.documentId === frank.id && /November/.test(h.snippet)
)
await win.reload()
await win.waitForSelector('.app-sidebar')
await openFromLibrary('Frankenstein')
await win.fill('.page-input input', String(dreary.page))
await win.press('.page-input input', 'Enter')
await win.waitForTimeout(1500)
const findWord = () =>
  win.evaluate(() => {
    for (const s of document.querySelectorAll('.page .textLayer span')) {
      const n = s.firstChild
      if (!n || n.nodeType !== 3) continue
      const i = n.textContent.indexOf('dreary')
      if (i < 0) continue
      s.scrollIntoView({ block: 'center' })
      const r = document.createRange()
      r.setStart(n, i)
      r.setEnd(n, i + 6)
      const b = r.getBoundingClientRect()
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 }
    }
    return null
  })
await findWord()
await win.waitForTimeout(800)
const pos = await findWord()
await win.mouse.dblclick(pos.x, pos.y)
await win.waitForSelector('.popover')
await win.waitForFunction(() => !document.querySelector('.popover .skeleton'), null, { timeout: 20000 }).catch(() => {})
await win.mouse.move(20, 600)
await shot('03-dicionario')
await win.click('.popover .btn-primary:has-text("Guardar palavra")')
await win.keyboard.press('Escape')
await win.waitForTimeout(1800)

// Retomada
await nav('Início')
await win.waitForSelector('.hero')
await openFromLibrary('Pride and Prejudice')
await win.waitForTimeout(1200)
await shot('02-retomada')

await nav('Início'); await win.waitForSelector('.hero'); await win.mouse.move(20, 880); await shot('01-inicio')
await nav('Biblioteca'); await win.waitForSelector('.lib-grid'); await win.mouse.move(20, 880); await shot('04-biblioteca')
await nav('Salvos'); await win.waitForSelector('.saved-panes')
await win.click('.word-card:has(.term:text-is("dreary"))'); await win.mouse.move(20, 880); await shot('05-salvos')
await nav('Estatísticas'); await win.waitForSelector('.kpis'); await win.mouse.move(20, 880); await shot('06-estatisticas')

// Tema escuro (o Playwright emula o tema claro por padrão)
await win.evaluate(() => window.folio.settings.set({ theme: 'dark' }))
await win.emulateMedia({ colorScheme: 'dark' })
// O leitor não tem item na barra lateral: reabre o último livro pela Biblioteca.
await openFromLibrary('Pride and Prejudice')
await win.waitForTimeout(1500)
await win.click('.toast .close').catch(() => {})
await win.mouse.move(20, 880)
await shot('07-leitor-escuro')

await app.close()
rmSync(profile, { recursive: true, force: true })
