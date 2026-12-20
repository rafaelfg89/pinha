import { randomUUID } from 'expo-crypto'
import { getDb } from './db'
import type { DictEntry } from './dictionary'
import { notify } from './live'

// Palavras salvas ("pinhões") e onde o leitor as encontrou.

export function isSaved(term: string): boolean {
  return !!getDb().getFirstSync('SELECT 1 FROM vocabulary WHERE term = ?', term)
}

export function saveWord(entry: DictEntry, at: { bookId: string; page: number | null; sentence: string | null }): void {
  const db = getDb()
  db.withTransactionSync(() => {
    const ipa = entry.phonetic ?? null
    const translation = entry.translations.slice(0, 3).join(', ') || null
    db.runSync(
      `INSERT INTO vocabulary (id, term, ipa, translation, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(term) DO UPDATE SET ipa = COALESCE(excluded.ipa, ipa), translation = COALESCE(excluded.translation, translation)`,
      randomUUID(), entry.term, ipa, translation, Date.now(),
    )
    const v = db.getFirstSync<{ id: string }>('SELECT id FROM vocabulary WHERE term = ?', entry.term)
    if (!v) return
    const dup = db.getFirstSync(
      'SELECT 1 FROM occurrences WHERE vocab_id = ? AND book_id IS ? AND page IS ? AND sentence IS ?',
      v.id, at.bookId, at.page, at.sentence,
    )
    if (!dup) {
      db.runSync(
        'INSERT INTO occurrences (id, vocab_id, book_id, page, sentence, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        randomUUID(), v.id, at.bookId, at.page, at.sentence, Date.now(),
      )
    }
  })
  notify('vocab')
}

export function unsaveWord(term: string): void {
  getDb().runSync('DELETE FROM vocabulary WHERE term = ?', term)
  notify('vocab')
}

export interface Occurrence {
  sentence: string
  title: string | null
  page: number | null
}

/** Onde a palavra já apareceu para o leitor (frases guardadas ao salvar). */
export function occurrencesOf(term: string, limit = 3): Occurrence[] {
  return getDb().getAllSync<Occurrence>(
    `SELECT o.sentence AS sentence, b.title AS title, o.page AS page
     FROM occurrences o JOIN vocabulary v ON v.id = o.vocab_id LEFT JOIN books b ON b.id = o.book_id
     WHERE v.term = ? AND o.sentence IS NOT NULL
     ORDER BY o.created_at DESC LIMIT ?`,
    term, limit,
  )
}
