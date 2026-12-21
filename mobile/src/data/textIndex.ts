import { getDb, hasTextIndex } from './db'
import { normalizeWord } from './dictionary'

// Texto dos livros para "Em outros contextos · Seus livros" (mesma busca do
// desktop, src/main/services/dictionary.ts › contexts). O leitor manda o texto
// em lotes na primeira vez que o livro é aberto; depois a busca é local.

export interface TextChunk {
  /** Página do PDF ou "página" aproximada do e-book/TXT. */
  page: number
  /** Para onde ir ao tocar no resultado (número da página, "section:3" ou "txt:0.42"). */
  locator: string
  /** Capítulo, quando o livro tem (e-books). */
  label: string | null
  text: string
}

export interface ContextHit {
  bookId: string
  title: string
  page: number
  locator: string
  label: string | null
  snippet: string
}

export interface ContextResult {
  total: number
  hits: ContextHit[]
}

export function isIndexed(bookId: string): boolean {
  if (!hasTextIndex()) return true // sem FTS5: não há o que indexar
  const r = getDb().getFirstSync<{ indexed_at: number | null }>('SELECT indexed_at FROM books WHERE id = ?', bookId)
  return !!r?.indexed_at
}

/** Começo de uma nova indexação: limpa o que tiver ficado pela metade. */
export function resetText(bookId: string): void {
  if (!hasTextIndex()) return
  getDb().runSync('DELETE FROM doc_text WHERE book_id = ?', bookId)
}

export function addText(bookId: string, chunks: TextChunk[]): void {
  if (!hasTextIndex() || !chunks.length) return
  const db = getDb()
  db.withTransactionSync(() => {
    for (const c of chunks) {
      const text = c.text.replace(/\s+/g, ' ').trim()
      if (!text) continue
      db.runSync(
        'INSERT INTO doc_text (book_id, page, locator, label, text) VALUES (?, ?, ?, ?, ?)',
        bookId, c.page, c.locator, c.label, text,
      )
    }
  })
}

export function markIndexed(bookId: string): void {
  getDb().runSync('UPDATE books SET indexed_at = ? WHERE id = ?', Date.now(), bookId)
}

export function removeText(bookId: string): void {
  if (!hasTextIndex()) return
  getDb().runSync('DELETE FROM doc_text WHERE book_id = ?', bookId)
}

/** A palavra nos livros do próprio leitor (busca com radical, como no desktop). */
export function contexts(raw: string, limit = 12): ContextResult {
  if (!hasTextIndex()) return { total: 0, hits: [] }
  const term = normalizeWord(raw).replace(/[^\p{L}'-]/gu, '')
  if (term.length < 2) return { total: 0, hits: [] }
  const q = `"${term.replace(/"/g, '')}"`
  const db = getDb()
  try {
    const total =
      db.getFirstSync<{ n: number }>(
        'SELECT COUNT(*) AS n FROM doc_text JOIN books b ON b.id = doc_text.book_id WHERE doc_text MATCH ?',
        q,
      )?.n ?? 0
    const hits = db.getAllSync<ContextHit>(
      `SELECT doc_text.book_id AS bookId, b.title AS title, CAST(doc_text.page AS INTEGER) AS page,
              doc_text.locator AS locator, doc_text.label AS label,
              snippet(doc_text, 4, '«', '»', '…', 22) AS snippet
       FROM doc_text JOIN books b ON b.id = doc_text.book_id
       WHERE doc_text MATCH ? ORDER BY rank LIMIT ?`,
      q, limit,
    )
    return { total: Number(total), hits }
  } catch {
    return { total: 0, hits: [] }
  }
}
