import { getDb, tx, uuidv7 } from '../db'
import { normalizeWord } from './dictionary'
import type { DictEntry, SaveWordInput, VocabItem, VocabOccurrence, VocabStatus } from '@shared/types'

interface VocabRow {
  id: string
  term: string
  ipa: string | null
  translation: string | null
  entry: string | null
  status: VocabStatus
  lookup_count: number
  other_lookups: number
  created_at: number
}

function occurrencesFor(ids: string[]): Map<string, VocabOccurrence[]> {
  const map = new Map<string, VocabOccurrence[]>()
  if (!ids.length) return map
  const rows = getDb()
    .prepare(
      `SELECT o.id, o.vocabulary_id AS vid, o.document_id AS documentId, d.title, o.page, o.sentence,
              o.created_at AS createdAt
       FROM vocabulary_occurrences o LEFT JOIN documents d ON d.id = o.document_id
       WHERE o.vocabulary_id IN (${ids.map(() => '?').join(',')})
       ORDER BY o.created_at DESC`
    )
    .all(...ids) as unknown as (VocabOccurrence & { vid: string })[]
  for (const { vid, ...o } of rows) {
    const list = map.get(vid) ?? []
    list.push(o)
    map.set(vid, list)
  }
  return map
}

function toItem(r: VocabRow, occ: VocabOccurrence[]): VocabItem {
  let entry: DictEntry | null = null
  try {
    entry = r.entry ? (JSON.parse(r.entry) as DictEntry) : null
  } catch {
    entry = null
  }
  return {
    id: r.id,
    term: r.term,
    ipa: r.ipa,
    translation: r.translation,
    entry,
    status: r.status,
    lookupCount: r.lookup_count + r.other_lookups,
    createdAt: r.created_at,
    occurrences: occ
  }
}

export function listVocab(): VocabItem[] {
  const rows = getDb().prepare('SELECT * FROM vocabulary ORDER BY created_at DESC').all() as unknown as VocabRow[]
  const occ = occurrencesFor(rows.map((r) => r.id))
  return rows.map((r) => toItem(r, occ.get(r.id) ?? []))
}

export function getVocab(term: string): VocabItem | null {
  const r = getDb().prepare('SELECT * FROM vocabulary WHERE term = ?').get(normalizeWord(term)) as
    | VocabRow
    | undefined
  if (!r) return null
  return toItem(r, occurrencesFor([r.id]).get(r.id) ?? [])
}

export function saveWord(input: SaveWordInput): VocabItem {
  const term = normalizeWord(input.term)
  if (!term) throw new Error('Palavra vazia')
  const db = getDb()
  const now = Date.now()
  const ipa = input.entry?.phonetic ?? null
  const translation = input.entry?.translations.slice(0, 3).join(', ') || null
  const entry = input.entry ? JSON.stringify(input.entry) : null
  tx(() => {
    const ex = db.prepare('SELECT id FROM vocabulary WHERE term = ?').get(term) as { id: string } | undefined
    const id = ex?.id ?? uuidv7()
    if (ex) {
      db.prepare(
        `UPDATE vocabulary SET ipa = COALESCE(?, ipa), translation = COALESCE(?, translation),
         entry = COALESCE(?, entry), updated_at = ? WHERE id = ?`
      ).run(ipa, translation, entry, now, id)
    } else {
      db.prepare(
        `INSERT INTO vocabulary (id, term, ipa, translation, entry, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(id, term, ipa, translation, entry, now, now)
    }
    if (input.documentId || input.sentence) {
      const dup = db
        .prepare(
          `SELECT 1 FROM vocabulary_occurrences WHERE vocabulary_id = ? AND document_id IS ? AND page IS ?`
        )
        .get(id, input.documentId, input.page)
      if (!dup) {
        db.prepare(
          `INSERT INTO vocabulary_occurrences (id, vocabulary_id, document_id, page, sentence, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).run(uuidv7(), id, input.documentId, input.page, input.sentence?.slice(0, 600) ?? null, now)
      }
    }
  })
  return getVocab(term)!
}

export function setVocabStatus(id: string, status: VocabStatus): void {
  if (!['new', 'learning', 'known'].includes(status)) return
  getDb().prepare('UPDATE vocabulary SET status = ?, updated_at = ? WHERE id = ?').run(status, Date.now(), id)
}

export function removeVocab(id: string): void {
  getDb().prepare('DELETE FROM vocabulary WHERE id = ?').run(id)
}
