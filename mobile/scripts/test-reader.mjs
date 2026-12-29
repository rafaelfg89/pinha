// Testes das barreiras do leitor (achados A1, B5 e B13 da auditoria de segurança):
//   node scripts/test-reader.mjs
// Compila os módulos com o esbuild (já é dependência de desenvolvimento) e
// confere também as páginas geradas por `npm run build:reader`.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { DOMParser as XmlDomParser, XMLSerializer } from '@xmldom/xmldom'
import { build } from 'esbuild'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const dir = mkdtempSync(join(tmpdir(), 'pinha-reader-'))
async function load(entry) {
  const out = join(dir, `${entry.replace(/\W/g, '_')}.mjs`)
  await build({ entryPoints: [entry], outfile: out, bundle: true, format: 'esm', logLevel: 'error' })
  return import(pathToFileURL(out).href)
}
const { parseReaderEvent } = await load('src/reader/readerEvents.ts')
const { allowReaderNavigation, BASE_URL } = await load('src/reader/readerNavigation.ts')
const { isDangerousUrl, sanitizeBook, sanitizeMarkup } = await load('reader-web/sanitize.js')
rmSync(dir, { recursive: true, force: true })

// A origem não pode ser um domínio que alguém consiga registrar.
assert.match(new URL(BASE_URL).hostname, /\.invalid$/)

// Quadro principal: só a própria página.
assert.equal(allowReaderNavigation(BASE_URL, true), true)
assert.equal(allowReaderNavigation(`${BASE_URL}#pagina`, true), true)
assert.equal(allowReaderNavigation(BASE_URL, undefined), true)
for (const url of [
  `${BASE_URL}outra`,
  'https://reader.pinhabook.app/',
  'https://exemplo.com/capitulo-extra',
  'data:text/html,<script>parent.postMessage(1)</script>',
  'javascript:alert(1)',
]) {
  assert.equal(allowReaderNavigation(url, true), false, url)
  assert.equal(allowReaderNavigation(url, undefined), false, url)
}
// O livro em si: blobs e quadros internos.
assert.equal(allowReaderNavigation('blob:https://reader.invalid/1234', true), true)
assert.equal(allowReaderNavigation('about:blank', true), true)
assert.equal(allowReaderNavigation('data:image/png;base64,AAAA', false), true)
assert.equal(allowReaderNavigation('https://exemplo.com/', false), false)

// Mensagem de link: só endereço web completo, com teto de tamanho.
assert.deepEqual(parseReaderEvent({ type: 'link', href: 'https://exemplo.com/a?b=1' }), { type: 'link', href: 'https://exemplo.com/a?b=1' })
assert.deepEqual(parseReaderEvent({ type: 'link', href: 'http://exemplo.com' }), { type: 'link', href: 'http://exemplo.com/' })
for (const href of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'pinhabook://session/x?action=stop', 'nada', 42, null, `https://exemplo.com/${'a'.repeat(3000)}`]) {
  assert.equal(parseReaderEvent({ type: 'link', href }), null, String(href).slice(0, 40))
}

// Marcação de texto: seleção e toque numa marca, com tetos de tamanho.
const selection = { type: 'selection', text: 'Verdes mares bravios', page: 3, locator: '3#120' }
assert.deepEqual(parseReaderEvent({ ...selection, extra: 1 }), selection)
assert.deepEqual(parseReaderEvent({ ...selection, page: undefined }), { ...selection, page: null })
for (const bad of [{ text: ' ' }, { text: 'x'.repeat(5001) }, { text: 1 }, { locator: null }, { locator: 'x'.repeat(2001) }, { page: 1.5 }]) {
  assert.equal(parseReaderEvent({ ...selection, ...bad }), null, JSON.stringify(bad).slice(0, 40))
}
assert.deepEqual(parseReaderEvent({ type: 'deselect' }), { type: 'deselect' })
assert.deepEqual(parseReaderEvent({ type: 'mark', id: 'a', word: 'mares', sentence: 'Verdes mares.' }), { type: 'mark', id: 'a', word: 'mares', sentence: 'Verdes mares.' })
assert.deepEqual(parseReaderEvent({ type: 'mark', id: 'a' }), { type: 'mark', id: 'a', word: null, sentence: null })
assert.equal(parseReaderEvent({ type: 'mark', id: 7 }), null)

// As páginas geradas: CSP por hash do próprio script e os links desviados para o app.
for (const page of ['book', 'pdf']) {
  const html = readFileSync(`assets/reader/${page}.html`, 'utf8')
  const csp = /Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1] ?? ''
  const scriptSrc = /script-src ([^;]+)/.exec(csp)?.[1] ?? ''
  assert.ok(!scriptSrc.includes('unsafe-inline'), `${page}: script-src sem 'unsafe-inline'`)
  const script = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1] ?? ''
  const hash = `'sha256-${createHash('sha256').update(script).digest('base64')}'`
  assert.ok(scriptSrc.includes(hash), `${page}: o hash da CSP bate com o script`)
  assert.ok(!html.includes('pinhabook.app'), `${page}: nada aponta para o domínio antigo`)
}
assert.ok(readFileSync('assets/reader/book.html', 'utf8').includes('external-link'), 'book: links externos viram evento')

// ---------- Limpeza das seções (B13) ----------
// O DOMParser do navegador marca erro com <parsererror>; o do xmldom avisa por callback.
globalThis.XMLSerializer = XMLSerializer
globalThis.DOMParser = class {
  parseFromString(source, type) {
    let failed = false
    const fail = () => (failed = true)
    const doc = new XmlDomParser({ errorHandler: { warning: () => {}, error: fail, fatalError: fail } }).parseFromString(source, type)
    return failed ? new XmlDomParser().parseFromString('<parsererror/>', 'application/xml') : doc
  }
}
const XHTML = 'application/xhtml+xml'
const chapter = body => `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>c</title></head><body>${body}</body></html>`
const hostile = chapter(
  '<p onclick="steal()" class="ok">Texto</p><script>steal()</script><iframe src="x.html"/><object data="x.swf"/>' +
    '<a href="java&#10;script:steal()">a</a><a href=" JAVASCRIPT:steal()">b</a><a href="data:text/html,&lt;script&gt;">c</a>' +
    '<a href="https://exemplo.com/">d</a><img src="blob:x/1" onerror="steal()"/><base href="https://exemplo.com/"/>',
)
for (const type of [XHTML, 'text/html']) {
  const clean = sanitizeMarkup(hostile, type)
  for (const bad of ['<script', 'steal()', '<iframe', '<object', '<base', 'onclick', 'onerror', 'javascript', 'data:text/html']) {
    assert.ok(!clean.toLowerCase().includes(bad.toLowerCase()), `${type}: ${bad} saiu`)
  }
  for (const good of ['Texto', 'class="ok"', 'href="https://exemplo.com/"', 'src="blob:x/1"']) assert.ok(clean.includes(good), `${type}: ${good} ficou`)
}
for (const url of ['javascript:x', 'java\nscript:x', ' \tjavascript:x', 'JaVaScRiPt:x', 'vbscript:x', 'data:text/html,x', 'data:application/xhtml+xml,x', 'java\u0000script:x']) {
  assert.equal(isDangerousUrl(url), true, JSON.stringify(url))
}
for (const url of ['https://exemplo.com/javascript:', 'capitulo2.xhtml#javascript', 'data:image/png;base64,AAAA', 'blob:x/1']) assert.equal(isDangerousUrl(url), false, url)
// Markup quebrado nunca volta como veio: vira um documento vazio.
assert.equal(sanitizeMarkup('<svg xmlns="http://www.w3.org/2000/svg"><script>steal()</script', 'image/svg+xml'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
const broken = sanitizeMarkup('<html><body><p onclick="steal()">a<script>steal()</script>', XHTML)
assert.ok(!broken.includes('steal()'), 'XHTML quebrado não volta como veio')
// O que não é markup passa direto.
assert.equal(sanitizeMarkup('body { color: red }', 'text/css'), 'body { color: red }')

// MOBI, AZW3, FB2 e CBZ: sem o gancho do EPUB, cada seção é limpa ao carregar.
const blobOf = (text, type) => URL.createObjectURL(new Blob([text], { type }))
let unloaded = 0
const sections = [
  { id: 0, load: async () => blobOf(hostile, XHTML), createDocument: () => null, unload: () => unloaded++ }, // FB2 e AZW3
  { id: 1, load: () => blobOf('<html><body><p onmouseover="steal()">x</p><script>steal()</script></body></html>', 'text/html') }, // MOBI
  { id: 2, load: async () => blobOf('<html><body><p>sem tipo</p><script>steal()</script></body></html>', '') },
  { id: 3, load: async () => blobOf('PNG', 'image/png') },
  { linear: 'no' },
]
const mobi = { sections }
sanitizeBook(mobi)
for (const [i, type] of [[0, XHTML], [1, 'text/html'], [2, 'text/html']]) {
  const url = await mobi.sections[i].load()
  assert.match(url, /^blob:/)
  const blob = await (await fetch(url)).blob()
  assert.equal(blob.type, type, `seção ${i}: o tipo continua`)
  assert.ok(!(await blob.text()).includes('steal()'), `seção ${i}: limpa`)
  assert.equal(await mobi.sections[i].load(), url, `seção ${i}: limpa uma vez só`)
}
const image = await mobi.sections[3].load()
assert.equal(await (await (await fetch(image)).blob()).text(), 'PNG', 'o que não é markup não muda')
mobi.sections[0].unload()
assert.equal(unloaded, 1, 'o descarregar do foliate continua sendo chamado')
assert.notEqual(await mobi.sections[0].load(), undefined)
// EPUB: o gancho do foliate continua sendo o caminho, e as seções não são embrulhadas.
const epubLoad = () => 'blob:epub'
const target = new EventTarget()
const epub = { transformTarget: target, sections: [{ load: epubLoad }] }
sanitizeBook(epub)
assert.equal(epub.sections[0].load, epubLoad)
const event = new CustomEvent('data', { detail: { type: XHTML, data: hostile } })
target.dispatchEvent(event)
assert.ok(!(await event.detail.data).includes('steal()'), 'EPUB: limpa pelo gancho')

console.log('leitor: origem, navegação, links, CSP e limpeza das seções conferidos')
