import type { ReaderEvent, TocItem } from './ReaderWeb'

// O que a página do leitor (WebView) pode dizer ao app.
//
// A página roda o livro, e o livro não é confiável. A CSP já impede que um
// EPUB execute script (ver mobile/reader-web/template.html), mas o app não
// aposta só nisso: toda mensagem passa por aqui, com lista fechada de tipos,
// tipos de campo conferidos e tetos de tamanho. O que não confere é descartado.

const MAX_SHORT = 500 // título, autor, capítulo, rótulo do sumário
const MAX_LOCATOR = 2000 // CFI, "section:N", "txt:0.4", página
const MAX_WORD = 100
const MAX_SENTENCE = 1000
const MAX_QUOTE = 5000 // o teto da conta
const MAX_ID = 100
const MAX_ERROR = 2000
const MAX_TOC = 5000
const MAX_TEXT_CHUNKS = 50
// Uma seção de EPUB inteira cabe aqui (há livros com o texto todo num arquivo só).
const MAX_CHUNK_TEXT = 8_000_000
/** Teto da mensagem crua, antes do JSON.parse. */
export const MAX_MESSAGE_CHARS = 16_000_000
const MAX_PAGE = 1_000_000
const MAX_URL = 2048

type Raw = Record<string, unknown>

const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v)
const isText = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max
const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max

/** Texto opcional: ausente vira null; presente precisa caber no teto. */
function optionalText(v: unknown, max: number): string | null | undefined {
  if (v === undefined || v === null) return null
  return isText(v, max) ? v : undefined
}

function optionalInt(v: unknown, min: number, max: number): number | null | undefined {
  if (v === undefined || v === null) return null
  return isInt(v, min, max) ? v : undefined
}

function parseToc(v: unknown): TocItem[] | null {
  if (!Array.isArray(v) || v.length > MAX_TOC) return null
  const out: TocItem[] = []
  for (const item of v) {
    if (!isObject(item) || !isText(item.id, MAX_LOCATOR) || !isText(item.label, MAX_SHORT) || !isInt(item.depth, 0, 50)) return null
    out.push({ id: item.id, label: item.label, depth: item.depth })
  }
  return out
}

function parseChunks(v: unknown) {
  if (!Array.isArray(v) || v.length > MAX_TEXT_CHUNKS) return null
  const out: { page: number; locator: string; label: string | null; text: string }[] = []
  for (const c of v) {
    if (!isObject(c) || !isInt(c.page, 0, MAX_PAGE) || !isText(c.locator, MAX_LOCATOR) || !isText(c.text, MAX_CHUNK_TEXT)) return null
    const label = optionalText(c.label, MAX_SHORT)
    if (label === undefined) return null
    out.push({ page: c.page, locator: c.locator, label, text: c.text })
  }
  return out
}

/** Converte a mensagem crua da WebView num evento conhecido, ou null se não confere. */
export function parseReaderEvent(msg: unknown): ReaderEvent | null {
  if (!isObject(msg) || typeof msg.type !== 'string') return null
  switch (msg.type) {
    case 'opened': {
      const toc = parseToc(msg.toc)
      const pageCount = optionalInt(msg.pageCount, 0, MAX_PAGE)
      const title = optionalText(msg.title, MAX_SHORT)
      const author = optionalText(msg.author, MAX_SHORT)
      if (!toc || typeof msg.reflowable !== 'boolean' || pageCount === undefined || title === undefined || author === undefined) return null
      return { type: 'opened', toc, reflowable: msg.reflowable, pageCount: pageCount ?? undefined, title, author }
    }
    case 'relocate': {
      const locator = optionalText(msg.locator, MAX_LOCATOR)
      const page = optionalInt(msg.page, 0, MAX_PAGE)
      const pageCount = optionalInt(msg.pageCount, 0, MAX_PAGE)
      const chapter = optionalText(msg.chapter, MAX_SHORT)
      const { progress } = msg
      if (locator === undefined || page === undefined || pageCount === undefined || chapter === undefined) return null
      if (typeof progress !== 'number' || !(progress >= 0 && progress <= 1)) return null
      return { type: 'relocate', locator, progress, page, pageCount, chapter }
    }
    case 'word': {
      const sentence = optionalText(msg.sentence, MAX_SENTENCE)
      const page = optionalInt(msg.page, 0, MAX_PAGE)
      const locator = optionalText(msg.locator, MAX_LOCATOR)
      if (!isText(msg.word, MAX_WORD) || !msg.word.trim() || sentence === undefined || page === undefined || locator === undefined) return null
      return { type: 'word', word: msg.word, sentence, page, locator }
    }
    case 'selection': {
      const page = optionalInt(msg.page, 0, MAX_PAGE)
      if (!isText(msg.text, MAX_QUOTE) || !msg.text.trim() || !isText(msg.locator, MAX_LOCATOR) || page === undefined) return null
      return { type: 'selection', text: msg.text, page, locator: msg.locator }
    }
    case 'deselect':
      return { type: 'deselect' }
    case 'mark': {
      const word = optionalText(msg.word, MAX_WORD)
      const sentence = optionalText(msg.sentence, MAX_SENTENCE)
      if (!isText(msg.id, MAX_ID) || word === undefined || sentence === undefined) return null
      return { type: 'mark', id: msg.id, word, sentence }
    }
    case 'scale':
      return isInt(msg.percent, 1, 10_000) ? { type: 'scale', percent: msg.percent } : null
    case 'text': {
      const chunks = parseChunks(msg.chunks)
      return chunks ? { type: 'text', chunks } : null
    }
    case 'tap':
      return { type: 'tap' }
    case 'textDone':
      return { type: 'textDone' }
    case 'link': {
      // Só endereço web completo. O app ainda pergunta antes de abrir.
      if (!isText(msg.href, MAX_URL)) return null
      let url: URL
      try {
        url = new URL(msg.href)
      } catch {
        return null
      }
      if ((url.protocol !== 'https:' && url.protocol !== 'http:') || !url.hostname) return null
      return { type: 'link', href: url.href }
    }
    case 'error': {
      if (typeof msg.message !== 'string') return null
      return { type: 'error', message: msg.message.slice(0, MAX_ERROR), fatal: msg.fatal === true }
    }
    default:
      return null
  }
}
