// Testes das barreiras do leitor (achados A1 e B5 da auditoria de segurança):
//   node scripts/test-reader.mjs
// Compila os módulos com o esbuild (já é dependência de desenvolvimento) e
// confere também as páginas geradas por `npm run build:reader`.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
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

console.log('leitor: origem, navegação, links e CSP conferidos')
