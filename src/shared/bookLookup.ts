// Busca de livros para preencher o cadastro do livro de papel (Open Library,
// catálogo aberto do Internet Archive). Só TypeScript puro e fetch: o mesmo
// arquivo serve no app de Windows. Trocar de fonte, ou passar a consulta pelo
// nosso servidor, mexe só aqui.
//
// Regras do serviço (openlibrary.org/developers/api): 1 consulta por segundo,
// guardar respostas em cache e não varrer o catálogo. Capas pelo número da
// capa não têm o limite que existe na busca de capa por ISBN.

export const GENRES = [
  'fiction',
  'romance',
  'fantasy',
  'scifi',
  'mystery',
  'horror',
  'adventure',
  'poetry',
  'comics',
  'children',
  'biography',
  'history',
  'philosophy',
  'religion',
  'psychology',
  'selfhelp',
  'business',
  'science',
  'arts',
] as const
export type Genre = (typeof GENRES)[number]

export interface BookMatch {
  id: string
  title: string
  author: string | null
  /** Número da capa no Open Library (null = sem capa). */
  coverId: number | null
  /** Edição escolhida, para buscar o número de páginas dela. */
  editionKey: string | null
  publisher: string | null
  isbn: string | null
  /** Páginas mais comuns entre as edições; a da edição certa vem de editionPages. */
  pages: number | null
  genre: Genre | null
}

export type LookupErrorCode = 'offline' | 'busy' | 'aborted'
export class LookupError extends Error {
  constructor(readonly code: LookupErrorCode) {
    super(code)
  }
}

const BASE = 'https://openlibrary.org'
const TIMEOUT = 12_000
const MIN_INTERVAL = 1_000
const FIELDS =
  'key,title,author_name,cover_i,number_of_pages_median,subject,editions,editions.key,editions.title,editions.cover_i,editions.language,editions.publisher,editions.isbn'

// ---------- ISBN ----------

/** ISBN-10 ou 13 com dígito verificador certo, sempre como ISBN-13; senão null. */
export function parseIsbn(text: string): string | null {
  const s = text.replace(/[\s-]/g, '').toUpperCase()
  if (/^97[89]\d{10}$/.test(s)) return checkDigit13(s.slice(0, 12)) === s[12] ? s : null
  if (/^\d{9}[\dX]$/.test(s)) {
    const sum = [...s].reduce((a, ch, i) => a + (ch === 'X' ? 10 : Number(ch)) * (10 - i), 0)
    if (sum % 11 !== 0) return null
    const core = `978${s.slice(0, 9)}`
    return core + checkDigit13(core)
  }
  return null
}

function checkDigit13(first12: string): string {
  const sum = [...first12].reduce((a, ch, i) => a + Number(ch) * (i % 2 ? 3 : 1), 0)
  return String((10 - (sum % 10)) % 10)
}

// ---------- Gênero ----------

// O catálogo traz etiquetas livres, quase sempre em inglês, e mistura gênero com
// tema ("Murder", "Ghosts"). Só votam as que nomeiam um gênero, e um voto
// isolado no meio de muitas etiquetas não decide: *Sapiens* tem uma edição em
// quadrinhos, mas não é quadrinhos. Na dúvida fica "ficção" ou nada, e a pessoa corrige.
const GENRE_RULES: [Genre, RegExp][] = [
  ['comics', /comics|comic (books?|strips?)|graphic novels?|\bmanga\b|quadrinhos|bandes dessin|historietas/i],
  ['scifi', /science[- ]fiction|dystopi|space opera|cyberpunk|ficção científica|ciencia ficción/i],
  ['fantasy', /\bfantasy\b|fantástic|fantasía/i],
  ['horror', /\bhorror\b/i],
  ['mystery', /mystery|detective|crime fiction|\bthrillers?\b|\bsuspense\b|policial|policiaca/i],
  ['romance', /romance fiction|fiction,? romance|love stories|histórias de amor|novela romántica|cuentos de amor/i],
  ['adventure', /adventure (stories|fiction)|aventuras/i],
  ['poetry', /\bpoetry\b|\bpoems\b|poesia|poesía/i],
  ['children', /juvenile (fiction|literature)|children'?s (stories|literature|fiction)|picture books|literatura infantil/i],
  ['selfhelp', /self-help|self-actualization|self-improvement|personal growth|\bhabits?\b|behavior modification|autoajuda|autoayuda|desenvolvimento pessoal/i],
  ['biography', /biograph(y|ies)|memoirs?\b|biografias?|biografía|\bdiaries\b/i],
  ['business', /\bbusiness\b|\beconomics\b|management|\bfinance\b|leadership|entrepreneurship|marketing|negócios|negocios/i],
  ['philosophy', /philosoph|\bethics\b|filosofia|filosofía/i],
  ['religion', /\breligio|christianity|\bbible\b|spirituality|espiritualidade|buddhism|\bislam\b/i],
  ['psychology', /psycholog|psicolog|mental health/i],
  ['history', /\bhistory\b|\bhistoria\b|\bhistória\b|\bcivilization\b|world war/i],
  ['science', /\bsciences?\b|\bphysics\b|\bbiology\b|mathematics|astronomy|\bevolution\b|programming|\bmedicine\b/i],
  ['arts', /\bart\b|\bmusic\b|\bdesign\b|photography|architecture|\bcinema\b|cooking|cookery|culinária/i],
]
const FICTION = /\bfiction\b|\bnovels?\b|ficção|ficción|\bnovela|romance (brasileiro|português)|\bcontos\b|short stories/i
/** Num romance, "history" ou "psychology" é o tema; esses só valem para não ficção. */
const NON_FICTION = new Set<Genre>(['selfhelp', 'business', 'psychology', 'philosophy', 'religion', 'biography', 'science', 'arts', 'history'])
/** Etiquetas que aparecem à toa e pedem mais votos. "Romance", em português, é só "novel". */
const MIN_VOTES: Partial<Record<Genre, number>> = { romance: 2, adventure: 5 }

export function genreFrom(subjects: string[] | undefined): Genre | null {
  const tags = (subjects ?? []).slice(0, 80).filter(s => !/^nyt:/i.test(s))
  if (!tags.length) return null
  const votes = new Map<Genre, number>()
  let fiction = 0
  for (const s of tags) {
    if (/non-?fiction/i.test(s)) continue
    if (FICTION.test(s)) fiction++
    const hit = GENRE_RULES.find(([, re]) => re.test(s))
    if (hit) votes.set(hit[0], (votes.get(hit[0]) ?? 0) + 1)
  }
  const least = tags.length >= 15 ? 2 : 1
  let best: Genre | null = null
  for (const [g] of GENRE_RULES) {
    const n = votes.get(g) ?? 0
    if (n < (MIN_VOTES[g] ?? least) || (fiction >= least && NON_FICTION.has(g))) continue
    if (n > (best ? (votes.get(best) ?? 0) : 0)) best = g
  }
  return best ?? (fiction ? 'fiction' : null)
}

// ---------- Busca ----------

interface EditionDoc {
  key?: string
  title?: string
  cover_i?: number
  language?: string[]
  publisher?: string[]
  isbn?: string[]
}
interface WorkDoc {
  key: string
  title?: string
  author_name?: string[]
  cover_i?: number
  number_of_pages_median?: number
  subject?: string[]
  editions?: { docs?: EditionDoc[] }
}

const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
// Separa por espaço e pontuação (sem \p{L}, que nem todo motor JavaScript de celular aceita).
const words = (s: string) => plain(s).split(/[\s!-/:-@[-`{-~\u2010-\u2027\u00ab\u00bb\u00a1\u00bf]+/).filter(w => w.length > 1)
const overlap = (query: string[], title: string) => {
  const t = new Set(words(title))
  return query.filter(w => t.has(w)).length
}

const LANG3: Record<string, string> = { pt: 'por', en: 'eng', es: 'spa' }

/**
 * A resposta traz a obra e a edição que melhor combina com o idioma da pessoa.
 * Vale a edição ("Duna", capa brasileira), a não ser que o texto digitado se
 * pareça mais com o título da obra (digitou "atomic habits": tem o livro em inglês).
 */
export function toMatch(doc: WorkDoc, query: string, lang: string, isbn: string | null): BookMatch | null {
  const ed = doc.editions?.docs?.[0]
  const q = words(query)
  const inLanguage = !!ed?.language?.includes(LANG3[lang] ?? '')
  const useEdition = !!ed?.title && (!!isbn || (inLanguage && overlap(q, ed.title) >= overlap(q, doc.title ?? '')))
  const title = (useEdition ? ed?.title : doc.title)?.trim()
  if (!title) return null
  const authors: string[] = []
  for (const a of doc.author_name ?? []) if (!authors.some(b => plain(b) === plain(a))) authors.push(a)
  return {
    id: (useEdition && ed?.key) || doc.key,
    title,
    author: authors.slice(0, 2).join(', ') || null,
    coverId: (useEdition ? ed?.cover_i : undefined) ?? doc.cover_i ?? null,
    editionKey: useEdition ? (ed?.key ?? null) : null,
    publisher: useEdition ? (ed?.publisher?.[0] ?? null) : null,
    isbn: isbn ?? (useEdition ? (ed?.isbn?.find(x => x.length === 13) ?? null) : null),
    pages: doc.number_of_pages_median ?? null,
    genre: genreFrom(doc.subject),
  }
}

const cache = new Map<string, BookMatch[]>()
let nextSlot = 0

/** Espera a vez: no máximo uma consulta por segundo, contando todas as telas. */
async function takeTurn(signal?: AbortSignal): Promise<void> {
  const now = Date.now()
  const at = Math.max(now, nextSlot)
  nextSlot = at + MIN_INTERVAL
  if (at > now) await new Promise(resolve => setTimeout(resolve, at - now))
  if (signal?.aborted) throw new LookupError('aborted')
}

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T | null> {
  await takeTurn(signal)
  const ctl = new AbortController()
  const stop = () => ctl.abort()
  signal?.addEventListener('abort', stop)
  const timer = setTimeout(stop, TIMEOUT)
  try {
    const res = await fetch(BASE + path, { signal: ctl.signal, headers: { Accept: 'application/json' } })
    if (res.status === 404) return null
    if (!res.ok) throw new LookupError('busy')
    return (await res.json()) as T
  } catch (e) {
    if (signal?.aborted) throw new LookupError('aborted')
    if (e instanceof LookupError) throw e
    throw new LookupError('offline')
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', stop)
  }
}

export const MIN_QUERY = 3

/** Busca por título, autor ou ISBN. `locale`: idioma do app ("pt-BR", "en", "es"). */
export async function searchBooks(query: string, locale: string, signal?: AbortSignal): Promise<BookMatch[]> {
  const text = query.trim().replace(/\s+/g, ' ').slice(0, 120)
  const isbn = parseIsbn(text)
  if (!isbn && text.length < MIN_QUERY) return []
  const lang = locale.slice(0, 2)
  const key = `${lang}|${isbn ?? plain(text)}`
  const hit = cache.get(key)
  if (hit) return hit
  const params = [
    `q=${encodeURIComponent(isbn ? `isbn:${isbn}` : text)}`,
    `lang=${lang}`,
    `limit=${isbn ? 1 : 8}`,
    `fields=${encodeURIComponent(FIELDS)}`,
  ].join('&')
  const data = await getJson<{ docs?: WorkDoc[] }>(`/search.json?${params}`, signal)
  // O serviço também acha a palavra solta no meio do livro. Se algum resultado tem o
  // que a pessoa digitou no título ou no autor, os que não têm saem da lista.
  const q = words(text)
  const relevant = (d: WorkDoc) => overlap(q, [d.title, d.editions?.docs?.[0]?.title, ...(d.author_name ?? [])].join(' ')) > 0
  const docs = data?.docs ?? []
  const kept = !isbn && docs.some(relevant) ? docs.filter(relevant) : docs
  const seen = new Set<string>()
  const out: BookMatch[] = []
  for (const doc of kept) {
    const m = toMatch(doc, text, lang, isbn)
    if (!m) continue
    const id = `${plain(m.title)}|${plain(m.author ?? '')}`
    if (seen.has(id)) continue
    seen.add(id)
    out.push(m)
  }
  // Título igual ao digitado vem primeiro ("duna" → Duna, e não A Irmandade de Duna).
  const exact = plain(text)
  out.sort((x, y) => Number(plain(y.title) === exact) - Number(plain(x.title) === exact))
  if (cache.size > 60) cache.delete(cache.keys().next().value as string)
  cache.set(key, out)
  return out
}

/** Páginas da edição escolhida; se ela não disser, vale a estimativa da busca. */
export async function editionPages(match: BookMatch): Promise<number | null> {
  if (!match.editionKey) return match.pages
  try {
    const ed = await getJson<{ number_of_pages?: number }>(`${match.editionKey}.json`)
    return ed?.number_of_pages && ed.number_of_pages > 0 ? ed.number_of_pages : match.pages
  } catch {
    return match.pages
  }
}

export function coverUrl(coverId: number, size: 'M' | 'L'): string {
  return `https://covers.openlibrary.org/b/id/${coverId}-${size}.jpg?default=false`
}

/** Página do livro no Open Library (crédito da fonte). */
export const SOURCE_URL = BASE
