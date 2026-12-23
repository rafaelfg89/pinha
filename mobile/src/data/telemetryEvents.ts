import type { BookFormat } from '@/lib/formats'

// CÓPIA de ../../../src/shared/telemetry.ts (desktop), com duas diferenças do celular:
// os formatos de e-book entram na lista e em `looksLikeBook`. Mantenha os dois iguais no resto.

/**
 * A lista fechada do que o app pode enviar. Evento ou campo fora daqui não sai do aparelho:
 * `cleanEvent` recusa antes de entrar na fila. Os nomes que já existem no servidor
 * (`api/src/analytics/events.ts`) mantêm os mesmos campos; a versão 2 soma os livros e os hábitos.
 *
 * Cada evento pertence a um grupo que a pessoa pode desligar em Ajustes › Privacidade.
 */
export const EVENT_SCHEMA_VERSION = 2

/** Versão dos termos em vigor. Mudou o texto do TERMOS.md? Mude aqui e o app pede o aceite de novo. */
export const TERMS_VERSION = '2026-12-23'

export const SHARING_GROUPS = ['books', 'habits', 'usage'] as const
export type SharingGroup = (typeof SHARING_GROUPS)[number]

export type PropSpec =
  | { type: 'enum'; values: readonly string[] }
  | { type: 'int'; min: number; max: number }
  | { type: 'bool' }
  | { type: 'text'; max: number; optional?: boolean }

export interface EventSpec {
  group: SharingGroup
  props: Record<string, PropSpec>
}

const e = (...values: string[]): PropSpec => ({ type: 'enum', values })
const int = (min: number, max: number): PropSpec => ({ type: 'int', min, max })
const bool: PropSpec = { type: 'bool' }
const method = e('google', 'apple')
const kind = e('word', 'phrase')
const FORMATS: readonly BookFormat[] = ['pdf', 'epub', 'mobi', 'azw3', 'fb2', 'cbz', 'txt']

export const SCREENS = [
  'home',
  'library',
  'reader',
  'saved_words',
  'stats',
  'settings',
  'login',
  'paper_book',
  'paper_notes',
  'reading_session',
  'finished'
] as const
export type ScreenName = (typeof SCREENS)[number]

export const EVENTS: Record<string, EventSpec> = {
  // Livros que a pessoa lê
  book_reading_updated: {
    group: 'books',
    props: {
      title: { type: 'text', max: 200 },
      author: { type: 'text', max: 120, optional: true },
      medium: e('digital', 'paper'),
      status: e('want', 'reading', 'finished'),
      pages: int(0, 100_000),
      progress: int(0, 100),
      minutes: int(0, 1_000_000)
    }
  },

  // Hábitos: quanto e com que frequência
  reading_profile_updated: {
    group: 'habits',
    props: {
      books_total: int(0, 100_000),
      books_reading: int(0, 100_000),
      books_finished: int(0, 100_000),
      books_finished_year: int(0, 100_000),
      active_days_30: int(0, 30),
      minutes_30: int(0, 43_200),
      avg_minutes_active_day: int(0, 1_440),
      streak: int(0, 100_000),
      daily_goal_minutes: int(0, 1_440)
    }
  },
  reading_session_ended: {
    group: 'habits',
    props: { format: e(...FORMATS, 'paper'), minutes: int(0, 600), pages_read: int(0, 5000) }
  },

  // Uso do app
  app_opened: { group: 'usage', props: { theme: e('light', 'dark', 'system') } },
  screen_viewed: { group: 'usage', props: { screen: e(...SCREENS) } },
  book_opened: {
    group: 'usage',
    props: { format: e(...FORMATS), source: e('library'), resumed: bool, progress_bucket: e('0', '1-25', '26-50', '51-75', '76-99', '100') }
  },
  word_looked_up: { group: 'usage', props: { kind, result: e('found', 'not_found', 'error'), from_cache: bool } },
  word_saved: { group: 'usage', props: { kind } },
  signup_completed: { group: 'usage', props: { method } },
  login_completed: { group: 'usage', props: { method } }
}

export type EventProps = Record<string, string | number | boolean>

/** Confere um evento contra a lista. Devolve só os campos permitidos, ou null se algo não bate. */
export function cleanEvent(name: string, props: Record<string, unknown>): EventProps | null {
  const spec = Object.hasOwn(EVENTS, name) ? EVENTS[name] : undefined
  if (!spec) return null
  const out: EventProps = {}
  for (const [key, p] of Object.entries(spec.props)) {
    const v = props[key]
    if (p.type === 'text') {
      const text = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, p.max) : ''
      if (text) out[key] = text
      else if (!p.optional) return null
    } else if (p.type === 'enum') {
      if (typeof v !== 'string' || !p.values.includes(v)) return null
      out[key] = v
    } else if (p.type === 'bool') {
      if (typeof v !== 'boolean') return null
      out[key] = v
    } else {
      if (typeof v !== 'number' || !Number.isFinite(v)) return null
      out[key] = Math.min(p.max, Math.max(p.min, Math.round(v)))
    }
  }
  return out
}

/** Abaixo disto um PDF costuma ser documento, não livro (a Unesco conta livro a partir de 49 páginas). */
export const MIN_BOOK_PAGES = 49

/** Formatos que só existem para livros. PDF, texto e CBZ (qualquer ZIP cai nele) também guardam documentos. */
const EBOOK_FORMATS: readonly BookFormat[] = ['epub', 'mobi', 'azw3', 'fb2']

/**
 * Um arquivo só entra em "livros" quando parece livro: é um e-book, ou tem autor e tamanho de livro.
 * Contrato, boleto e exame também são PDF, e o nome deles não interessa a ninguém.
 */
export function looksLikeBook(book: { format: BookFormat; author: string | null; pageCount: number | null }): boolean {
  if (EBOOK_FORMATS.includes(book.format)) return true
  return !!book.author?.trim() && (book.pageCount ?? 0) >= MIN_BOOK_PAGES
}

export function progressBucket(progress: number): string {
  const p = Math.round(progress * 100)
  if (p <= 0) return '0'
  if (p >= 100) return '100'
  return p <= 25 ? '1-25' : p <= 50 ? '26-50' : p <= 75 ? '51-75' : '76-99'
}
