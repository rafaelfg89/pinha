// Testes da busca de livros (src/shared/bookLookup.ts), sem framework. Os casos são os mesmos do celular
// (mobile/scripts/test-book-lookup.mjs); só muda como o TypeScript é lido.
//   npm run test:lookup             casos fixos, sem internet
//   npm run test:lookup -- --live   também consulta o Open Library
import assert from 'node:assert/strict'
import { transformWithOxc } from 'vite'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const dir = mkdtempSync(join(tmpdir(), 'pinha-lookup-'))
const out = join(dir, 'lookup.mjs')
const source = 'src/shared/bookLookup.ts'
writeFileSync(out, (await transformWithOxc(readFileSync(source, 'utf8'), source)).code)
const L = await import(pathToFileURL(out).href)
rmSync(dir, { recursive: true, force: true })

// ISBN
assert.equal(L.parseIsbn('978-65-5587-178-4'), '9786555871784')
assert.equal(L.parseIsbn('0-7352-1129-9'), '9780735211292')
assert.equal(L.parseIsbn('9786555871785'), null) // dígito verificador errado
assert.equal(L.parseIsbn('7891234567895'), null) // código de barras de outro produto
assert.equal(L.parseIsbn('torto arado'), null)

// Edição no idioma da pessoa x título digitado
const work = {
  key: '/works/OL1W',
  title: 'Atomic Habits',
  author_name: ['James Clear', 'james clear'],
  cover_i: 1,
  number_of_pages_median: 323,
  subject: ['Habit', 'Behavior modification', 'Business'],
  editions: { docs: [{ key: '/books/OL2M', title: 'Hábitos Atômicos', cover_i: 2, language: ['por'], publisher: ['Alta Books'], isbn: ['9788550807560'] }] },
}
let m = L.toMatch(work, 'habitos atomicos', 'pt', null)
assert.deepEqual([m.title, m.coverId, m.editionKey, m.author, m.genre], ['Hábitos Atômicos', 2, '/books/OL2M', 'James Clear', 'selfhelp'])
m = L.toMatch(work, 'james clear', 'pt', null)
assert.equal(m.title, 'Hábitos Atômicos')
m = L.toMatch(work, 'atomic habits', 'pt', null)
assert.deepEqual([m.title, m.coverId, m.editionKey, m.pages], ['Atomic Habits', 1, null, 323])
m = L.toMatch(work, '9788550807560', 'en', '9788550807560') // pelo ISBN vale sempre a edição lida
assert.deepEqual([m.title, m.isbn], ['Hábitos Atômicos', '9788550807560'])
assert.equal(L.toMatch({ key: '/works/OL3W' }, 'x', 'pt', null), null)

// Gênero
assert.equal(L.genreFrom(['Fiction', 'Fiction, science fiction, general', 'Science fiction', 'Dune (Imaginary place)']), 'scifi')
assert.equal(L.genreFrom(['Romance brasileiro', 'Fiction']), 'fiction')
assert.equal(L.genreFrom(['Fiction', 'Fiction, general', 'History', 'History', 'History']), 'fiction') // tema, não gênero
assert.equal(L.genreFrom(['World War, 1939-1945', 'History']), 'history')
assert.equal(L.genreFrom(['Magic realism (Literature)', 'Fiction', 'Romance fiction']), 'fiction')
assert.equal(L.genreFrom(['Non-Fiction', 'Science', 'History', 'World history', 'Civilization', 'Evolution', ...Array(12).fill('Humans'), 'Comics & graphic novels, adaptations']), 'history')
assert.equal(L.genreFrom(['Historical', 'Biography']), 'biography')
assert.equal(L.genreFrom(['Accessible book']), null)
assert.equal(L.genreFrom([]), null)

// Busca: cache, sem resultado, limite e falta de internet
const realFetch = globalThis.fetch
let calls = 0
globalThis.fetch = async () => (calls++, { ok: true, status: 200, json: async () => ({ docs: [work, work] }) })
assert.equal((await L.searchBooks('Atomic  Habits', 'pt-BR')).length, 1)
await L.searchBooks('atomic habits', 'pt-BR')
assert.equal(calls, 1)
assert.deepEqual(await L.searchBooks('ab', 'pt-BR'), [])
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ docs: [{ key: 'a', title: 'Dune', author_name: ['Frank Herbert'] }, { key: 'b', title: 'Born a Crime', author_name: ['Trevor Noah'] }] }) })
assert.deepEqual((await L.searchBooks('dune', 'en')).map(b => b.title), ['Dune'])
globalThis.fetch = async () => ({ ok: false, status: 429 })
await assert.rejects(L.searchBooks('limite', 'pt-BR'), e => e.code === 'busy')
globalThis.fetch = async () => {
  throw new TypeError('Network request failed')
}
await assert.rejects(L.searchBooks('sem internet', 'pt-BR'), e => e.code === 'offline')
const gone = new AbortController()
gone.abort()
await assert.rejects(L.searchBooks('cancelada', 'pt-BR', gone.signal), e => e.code === 'aborted')
globalThis.fetch = realFetch
console.log('busca de livros: todos os testes passaram')

if (process.argv.includes('--live')) {
  const cases = [
    ['torto arado', 'pt-BR'], ['duna', 'pt-BR'], ['memórias póstumas', 'pt-BR'], ['harry potter pedra filosofal', 'pt-BR'], ['9788535914849', 'pt-BR'], ['9786555871784', 'pt-BR'],
    ['atomic habits', 'en'], ['project hail mary', 'en'], ['sapiens harari', 'en'], ['cien años de soledad', 'es'], ['la sombra del viento', 'es'], ['ノルウェイの森', 'en'], ['l étranger camus', 'pt-BR'], ['pride and prejudice', 'en'], ['it stephen king', 'en'], ['the hobbit', 'en'], ['a menina que roubava livros', 'pt-BR'],
  ]
  for (const [q, locale] of cases) {
    const r = await L.searchBooks(q, locale)
    const b = r[0]
    console.log(q.padEnd(30), locale.padEnd(6), r.length, b ? [b.title, b.author, b.publisher, await L.editionPages(b), b.genre, b.coverId ? 'capa' : 'sem capa'].join(' | ') : '-')
  }
}
