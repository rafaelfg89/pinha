// Importa PDFs para a biblioteca real do Pinha Book (%APPDATA%\Pinha) e prepara capas + índice.
//   node scripts/import-pdfs.mjs <pasta ou arquivo.pdf> [trecho-do-nome-para-filtrar]
// Precisa do app compilado (npx electron-vite build).
import { _electron as electron } from 'playwright-core'
import { readdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const [target, match] = process.argv.slice(2)
if (!target) {
  console.error('Uso: node scripts/import-pdfs.mjs <pasta ou arquivo.pdf> [filtro]')
  process.exit(1)
}
const paths = statSync(target).isDirectory()
  ? readdirSync(target)
      .filter((f) => f.toLowerCase().endsWith('.pdf') && (!match || f.includes(match)))
      .map((f) => join(target, f))
  : [target]

const env = { ...process.env, ELECTRON_RENDERER_URL: '' }
delete env.FOLIO_USER_DATA
const app = await electron.launch({ args: [join(root, 'out', 'main', 'index.js')], cwd: root, env })
const win = await app.firstWindow()
await win.waitForSelector('.app-sidebar')
const added = await win.evaluate((p) => window.folio.library.importFiles(p), paths)
console.log(`Importados ${added.length} de ${paths.length}. Preparando capas e índice...`)
await win.reload()
await win.waitForSelector('.app-sidebar')
const t0 = Date.now()
let docs = []
while (Date.now() - t0 < 10 * 60_000) {
  docs = await win.evaluate(() => window.folio.library.list())
  if (docs.every((d) => d.missing || (d.cover && d.indexedAt))) break
  await win.waitForTimeout(2000)
}
console.log('Biblioteca em', await app.evaluate(({ app }) => app.getPath('userData')))
for (const d of docs) console.log(`  ${d.indexedAt ? 'ok' : '..'}  ${d.title}${d.author ? ' - ' + d.author : ''}`)
await app.close()
