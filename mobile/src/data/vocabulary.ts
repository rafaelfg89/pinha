import { randomUUID } from 'expo-crypto'
import { getDb } from './db'
import type { DictEntry } from './dictionary'
import { notify } from './live'

// Palavras salvas ("pinhões") e onde o leitor as encontrou.

export function isSaved(term: string): boolean {
  return !!getDb().getFirstSync('SELECT 1 FROM vocabulary WHERE term = ?', term)
}

export function saveWord(entry: DictEntry, at: { bookId: string; page: number | null; sentence: string | null; locator?: string | null }): void {
  const db = getDb()
  db.withTransactionSync(() => {
    const ipa = entry.phonetic ?? null
    const translation = entry.translations.slice(0, 3).join(', ') || null
    // o verbete inteiro vai junto, como no desktop: a palavra salva abre completa mesmo offline
    const json = entry.status === 'ok' ? JSON.stringify(entry) : null
    db.runSync(
      `INSERT INTO vocabulary (id, term, ipa, translation, entry, created_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(term) DO UPDATE SET ipa = COALESCE(excluded.ipa, ipa), translation = COALESCE(excluded.translation, translation),
         entry = COALESCE(excluded.entry, entry)`,
      randomUUID(), entry.term, ipa, translation, json, Date.now(),
    )
    const v = db.getFirstSync<{ id: string }>('SELECT id FROM vocabulary WHERE term = ?', entry.term)
    if (!v) return
    const dup = db.getFirstSync(
      'SELECT 1 FROM occurrences WHERE vocab_id = ? AND book_id IS ? AND page IS ? AND sentence IS ?',
      v.id, at.bookId, at.page, at.sentence,
    )
    if (!dup) {
      db.runSync(
        'INSERT INTO occurrences (id, vocab_id, book_id, page, sentence, locator, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        randomUUID(), v.id, at.bookId, at.page, at.sentence, at.locator ?? null, Date.now(),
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

// ---------- Salvos: lista e detalhe (mesmos dados do desktop) ----------

export type WordStatus = 'new' | 'learning' | 'known'

export interface SavedWord {
  id: string
  term: string
  ipa: string | null
  translation: string | null
  status: WordStatus
  lookupCount: number
  createdAt: number
  /** Primeira definição guardada, para a lista quando não há tradução. */
  firstMeaning: string | null
  /** Origem mais recente. */
  bookTitle: string | null
  page: number | null
}

export interface WordDetail extends SavedWord {
  entry: DictEntry | null
  occurrences: { sentence: string | null; bookId: string | null; title: string | null; page: number | null; locator: string | null; createdAt: number }[]
}

interface WordRow {
  id: string
  term: string
  ipa: string | null
  translation: string | null
  status: string
  lookup_count: number
  other_lookups: number
  created_at: number
  entry: string | null
  title: string | null
  page: number | null
}

function parseEntry(json: string | null): DictEntry | null {
  if (!json) return null
  try {
    return JSON.parse(json) as DictEntry
  } catch {
    return null
  }
}

const toWord = (r: WordRow): SavedWord => ({
  id: r.id,
  term: r.term,
  ipa: r.ipa,
  translation: r.translation,
  status: r.status === 'learning' || r.status === 'known' ? r.status : 'new',
  lookupCount: r.lookup_count + r.other_lookups,
  createdAt: r.created_at,
  firstMeaning: parseEntry(r.entry)?.meanings[0]?.definitions[0]?.definition ?? null,
  bookTitle: r.title,
  page: r.page,
})

const WORD_SELECT = `SELECT v.id, v.term, v.ipa, v.translation, v.status, v.lookup_count, v.other_lookups, v.created_at, v.entry, b.title, o.page
  FROM vocabulary v
  LEFT JOIN occurrences o ON o.id = (SELECT id FROM occurrences WHERE vocab_id = v.id ORDER BY created_at DESC LIMIT 1)
  LEFT JOIN books b ON b.id = o.book_id`

export function listWords(): SavedWord[] {
  return getDb().getAllSync<WordRow>(`${WORD_SELECT} ORDER BY v.created_at DESC`).map(toWord)
}

export function getWord(term: string): WordDetail | null {
  const db = getDb()
  const r = db.getFirstSync<WordRow>(`${WORD_SELECT} WHERE v.term = ?`, term)
  if (!r) return null
  const occurrences = db.getAllSync<{ sentence: string | null; bookId: string | null; title: string | null; page: number | null; locator: string | null; createdAt: number }>(
    `SELECT o.sentence AS sentence, o.book_id AS bookId, b.title AS title, o.page AS page, o.locator AS locator, o.created_at AS createdAt
     FROM occurrences o LEFT JOIN books b ON b.id = o.book_id WHERE o.vocab_id = ? ORDER BY o.created_at DESC LIMIT 3`,
    r.id,
  )
  return { ...toWord(r), entry: parseEntry(r.entry), occurrences }
}

export function setWordStatus(term: string, status: WordStatus): void {
  getDb().runSync('UPDATE vocabulary SET status = ? WHERE term = ?', status, term)
  notify('vocab', 'stats')
}

/** Remove a palavra e devolve como estava, para o "Desfazer". */
export function removeWord(term: string): (() => void) | null {
  const db = getDb()
  const v = db.getFirstSync<Record<string, unknown>>('SELECT * FROM vocabulary WHERE term = ?', term)
  if (!v) return null
  const occ = db.getAllSync<Record<string, unknown>>('SELECT * FROM occurrences WHERE vocab_id = ?', v.id as string)
  db.runSync('DELETE FROM vocabulary WHERE term = ?', term)
  notify('vocab', 'stats')
  return () => {
    db.withTransactionSync(() => {
      const cols = Object.keys(v)
      db.runSync(`INSERT OR IGNORE INTO vocabulary (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, ...(cols.map(k => v[k]) as (string | number | null)[]))
      for (const o of occ) {
        const oc = Object.keys(o)
        db.runSync(`INSERT OR IGNORE INTO occurrences (${oc.join(', ')}) VALUES (${oc.map(() => '?').join(', ')})`, ...(oc.map(k => o[k]) as (string | number | null)[]))
      }
    })
    notify('vocab', 'stats')
  }
}
