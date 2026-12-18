// Copia cmaps, fontes padrão e wasm do pdf.js para a pasta pública do renderer.
// Sem isso, PDFs com fontes não embutidas ou CJK podem renderizar errado.
import { cpSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const src = join(root, 'node_modules', 'pdfjs-dist')
const dest = join(root, 'src', 'renderer', 'public', 'pdfjs')

if (!existsSync(src)) {
  console.log('[pdfjs-assets] pdfjs-dist ainda não instalado, pulando.')
  process.exit(0)
}

mkdirSync(dest, { recursive: true })
for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  const from = join(src, dir)
  if (existsSync(from)) cpSync(from, join(dest, dir), { recursive: true })
}
console.log('[pdfjs-assets] copiado para src/renderer/public/pdfjs')
