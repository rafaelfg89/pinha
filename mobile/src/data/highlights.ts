import { randomUUID } from 'expo-crypto'
import { getDb } from './db'
import { notify } from './live'

// Trechos marcados no leitor. Acompanham a conta (sync.ts), como no desktop.

/** Cores da marcação: os papéis da paleta v2 (manteiga, sálvia e rosa), como no desktop. */
export const HIGHLIGHT_COLORS = ['yellow', 'green', 'pink'] as const
export type HighlightColor = (typeof HIGHLIGHT_COLORS)[number]
export const highlightColor = (v: unknown): HighlightColor => HIGHLIGHT_COLORS.find(c => c === v) ?? 'yellow'

export interface Highlight {
  id: string
  bookId: string
  title: string
  page: number | null
  /** Ponto exato no livro: "12#345" no PDF, "txt:0.4#345" no texto, CFI nos e-books. */
  locator: string | null
  text: string
  color: HighlightColor
  createdAt: number
}

const SELECT = `SELECT h.id, h.book_id AS bookId, b.title, h.page, h.locator, h.text, h.color, h.created_at AS createdAt
  FROM highlights h JOIN books b ON b.id = h.book_id WHERE b.deleted_at IS NULL`

export function listHighlights(): Highlight[] {
  return getDb().getAllSync<Highlight>(`${SELECT} ORDER BY h.created_at DESC`)
}

export function bookHighlights(bookId: string): Highlight[] {
  return getDb().getAllSync<Highlight>(`${SELECT} AND h.book_id = ? ORDER BY h.created_at`, bookId)
}

export function addHighlight(h: Pick<Highlight, 'bookId' | 'page' | 'locator' | 'text' | 'color'>): string {
  const id = randomUUID()
  const now = Date.now()
  getDb().runSync(
    'INSERT INTO highlights (id, book_id, page, locator, text, color, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    id, h.bookId, h.page, h.locator, h.text, h.color, now, now,
  )
  notify('highlights')
  return id
}

export function setHighlightColor(id: string, color: HighlightColor): void {
  getDb().runSync('UPDATE highlights SET color = ?, updated_at = ? WHERE id = ?', color, Date.now(), id)
  notify('highlights')
}

export function removeHighlight(id: string): void {
  getDb().runSync('DELETE FROM highlights WHERE id = ?', id)
  notify('highlights')
}
