// Gera as páginas de leitura que rodam dentro da WebView do app:
//   assets/reader/pdf.html  → pdf.js (visualizador + worker embutidos)
//   assets/reader/book.html → foliate-js (EPUB, MOBI, AZW3, FB2, CBZ) e texto simples
// Cada página é um HTML único, sem arquivos externos: funciona offline e igual
// no Android e no iOS. Rode `npm run build:reader` depois de mexer em reader-web/.
import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const src = join(root, 'reader-web')
const out = join(root, 'assets', 'reader')
mkdirSync(out, { recursive: true })

const common = {
  bundle: true,
  write: false,
  minify: true,
  format: 'iife',
  platform: 'browser',
  target: ['chrome100', 'safari15'],
  legalComments: 'eof',
  logLevel: 'warning',
  // pdf.js tem caminhos só para Node (nunca executados no navegador)
  external: ['module', 'fs', 'path', 'url', 'canvas', 'path2d'],
}

async function bundle(entry, extra = {}) {
  const r = await build({ ...common, entryPoints: [join(src, entry)], ...extra })
  return r.outputFiles[0].text
}

// Sempre LF: o hash da CSP cobre o script byte a byte, e um CRLF trocado pelo
// git em outra máquina quebraria o leitor. O .gitattributes do mobile fixa LF.
const template = readFileSync(join(src, 'template.html'), 'utf8').replace(/\r\n/g, '\n')
function page({ js, css = '', body = '' }) {
  const safeJs = js.replace(/<\/script/gi, '<\\/script')
  const html = template
    .replace('/*__CSS__*/', () => css)
    .replace('<!--__BODY__-->', () => body)
    .replace('/*__JS__*/', () => safeJs)
  return withScriptHash(html)
}

// A CSP libera só o script desta página, pelo hash. Sem 'unsafe-inline', os
// <script> e onclick= de um EPUB (que abre em iframe blob: e herda a política)
// não executam. O hash cobre o conteúdo exato entre <script> e </script>.
function withScriptHash(html) {
  // O JS empacotado já tem `</script` escapado (ver `page`), então o único
  // fechamento é o da tag da página.
  const closings = html.split('</script>').length - 1
  if (closings !== 1) throw new Error(`a página deve ter exatamente um </script>, achei ${closings}`)
  const open = html.lastIndexOf('<script>', html.indexOf('</script>'))
  const body = html.slice(open + '<script>'.length, html.indexOf('</script>'))
  const markers = html.split('__SCRIPT_HASH__').length - 1
  if (markers !== 1) throw new Error(`template.html precisa de exatamente um __SCRIPT_HASH__ (na CSP), achei ${markers}`)
  const hash = createHash('sha256').update(body, 'utf8').digest('base64')
  return html.replace('__SCRIPT_HASH__', `'sha256-${hash}'`)
}

// PDF: o worker vira texto dentro da página e roda a partir de um Blob.
const worker = await bundle('../node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs')
const pdfJs = await bundle('pdf.js', { define: { __PDF_WORKER__: JSON.stringify(worker) } })
const viewerCss = readFileSync(join(root, 'node_modules/pdfjs-dist/legacy/web/pdf_viewer.css'), 'utf8')
  // ícones das anotações não vêm junto; sem eles o CSS continua válido
  .replace(/url\((?!["']?data:)[^)]*\)/g, 'none')
writeFileSync(
  join(out, 'pdf.html'),
  page({ js: pdfJs, css: viewerCss, body: '<div id="viewerContainer"><div id="viewer" class="pdfViewer"></div></div>' }),
)

// foliate-js não traz o aviso de licença nos arquivos: vai o LICENSE inteiro (MIT),
// mais os créditos das bibliotecas que ele embute (zip.js, BSD-3-Clause; fflate, MIT).
const foliateLicense = readFileSync(join(root, 'node_modules/foliate-js/LICENSE'), 'utf8').replace(/\*\//g, '* /')
const bookBanner = `/*! foliate-js — https://github.com/johnfactotum/foliate-js\n${foliateLicense}\nInclui zip.js (Gildas Lormeau, BSD-3-Clause) e fflate (Arjun Barrett, MIT). */`
const bookJs = await bundle('book.js', { banner: { js: bookBanner } })
writeFileSync(join(out, 'book.html'), page({ js: bookJs }))

for (const f of ['pdf.html', 'book.html']) {
  const kb = Math.round(readFileSync(join(out, f)).length / 1024)
  console.log(`assets/reader/${f}  ${kb} KB`)
}
