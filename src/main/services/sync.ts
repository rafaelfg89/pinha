import { app, type BrowserWindow } from 'electron'
import { existsSync } from 'node:fs'
import {
  applyQuietly,
  bindAccount,
  markChanged,
  num,
  remoteId,
  runSync,
  setLink,
  text,
  type IncomingChange,
  type LocalCollection,
  type LocalCollections,
  type PullResponse,
  type PushResponse,
  type SyncCollection,
  type SyncData,
  type SyncDb
} from '@shared/syncEngine'
import { COVER_COLORS, highlightColor, type Settings } from '@shared/types'
import { getDb, tx, uuidv7 } from '../db'
import { accessToken, accountState, syncTerms } from './account'
import { ApiError, request } from './api'
import { hashFile } from './library'
import { deviceId, getSettings, setSettings } from './settings'

/**
 * Leva os dados de leitura para a conta e traz os dos outros aparelhos (motor em @shared/syncEngine).
 * Vale com conta, termos aceitos e a opção ligada em Ajustes › Conta. O arquivo do livro não vai: um
 * livro que só existe em outro aparelho fica guardado sem arquivo (`file_path` vazio), para as
 * palavras e estatísticas dele fazerem sentido, e ganha vida quando a pessoa importar o mesmo arquivo.
 */

const TICK = 15_000
const PULL_EVERY = 60_000
const TIMEOUT = 45_000
const CLOSING_LIMIT = 2500

type Param = string | number | null
type Row = Record<string, Param>

export const syncDb: SyncDb = {
  all: <T>(sql: string, ...params: Param[]) => getDb().prepare(sql).all(...params) as T[],
  run: (sql, ...params) => void getDb().prepare(sql).run(...params),
  transaction: tx
}
const { all, run } = syncDb
const first = <T = Row>(sql: string, ...params: Param[]): T | undefined => all<T>(sql, ...params)[0]
const exists = (table: string, id: string): boolean => !!first(`SELECT 1 FROM ${table} WHERE id = ?`, id)
const seedFrom = (sql: string) => () => all<{ localId: string; changedAt: number }>(sql)

// ---------- Registros deste app ----------

/** Página → andamento, como no celular: a primeira é 0 e a última é 1. */
function progressOf(page: number, pages: number | null): number {
  if (!pages) return 0
  return pages === 1 ? 1 : Math.min(1, Math.max(0, (page - 1) / (pages - 1)))
}

// ---------- O que chega do servidor (auditoria B14) ----------
// A API já valida tudo o que recebe; aqui é a segunda barreira, para um registro malformado não
// derrubar a sincronização nem gravar lixo no banco local. Os tetos são os mesmos da API.

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const MD5 = /^[0-9a-f]{32}$/i
const DAY = /^\d{4}-\d{2}-\d{2}$/
const LANG = /^[a-z]{2}(-[A-Z]{2})?$/
const MAX_TIME = 8_640_000_000_000
const MAX_PAGE = 1_000_000
const MAX_RECORD = 64 * 1024
/** Páginas de busca por ciclo: o resto vem no próximo (o cursor avança mesmo assim). */
const MAX_PULL_PAGES = 100

const COLLECTIONS = new Set<string>([
  'book', 'paper_book', 'word', 'position', 'bookmark', 'highlight', 'word_occurrence',
  'reading_session', 'paper_note', 'reading_day', 'setting'
] satisfies SyncCollection[])

/** Texto com teto de tamanho (vazio ou de outro tipo vira null). */
const clip = (v: unknown, max: number): string | null => text(v)?.slice(0, max) ?? null
/** Inteiro dentro da faixa (fora dela, encosta no limite). */
const int = (v: unknown, min: number, max: number): number | null => {
  const n = num(v)
  return n === null ? null : Math.min(max, Math.max(min, Math.round(n)))
}
/** Data em milissegundos que o JavaScript consegue representar. */
const time = (v: unknown): number | null => {
  const n = num(v)
  return n !== null && n >= 0 && n <= MAX_TIME ? Math.round(n) : null
}
const isTime = (v: unknown): v is number => time(v) !== null
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

function cleanChange(c: unknown): IncomingChange | null {
  if (!isObject(c)) return null
  if (typeof c.collection !== 'string' || !COLLECTIONS.has(c.collection)) return null
  if (typeof c.id !== 'string' || !UUID.test(c.id)) return null
  if (!Number.isSafeInteger(c.rev) || !isTime(c.updatedAt)) return null
  const deletedAt = c.deletedAt ?? null
  if (deletedAt !== null && !isTime(deletedAt)) return null
  const data: SyncData = isObject(c.data) ? { ...c.data } : {}
  if (deletedAt === null && JSON.stringify(data).length > MAX_RECORD) return null
  // Os únicos campos que apontam para outro registro: id que não é UUID não aponta para nada.
  for (const ref of ['bookId', 'wordId']) {
    if (ref in data && !(typeof data[ref] === 'string' && UUID.test(data[ref] as string))) data[ref] = null
  }
  return { collection: c.collection as SyncCollection, id: c.id, rev: c.rev as number, updatedAt: c.updatedAt, deletedAt, data }
}

/** Uma página da busca, só com as mudanças bem formadas. */
export function cleanPull(res: unknown): PullResponse {
  if (!isObject(res) || !Array.isArray(res.changes) || !Number.isSafeInteger(res.rev) || (res.rev as number) < 0) {
    throw new Error('resposta da busca malformada')
  }
  const changes = res.changes.map(cleanChange).filter((c): c is IncomingChange => c !== null)
  return { changes, rev: res.rev as number, hasMore: res.hasMore === true }
}

/** A resposta do envio, só com as trocas de id bem formadas. */
export function cleanPush(res: unknown): PushResponse {
  const list = isObject(res) && Array.isArray(res.remapped) ? res.remapped : []
  const remapped = list.filter(
    (r): r is PushResponse['remapped'][number] =>
      isObject(r) &&
      typeof r.collection === 'string' &&
      COLLECTIONS.has(r.collection) &&
      typeof r.from === 'string' &&
      typeof r.to === 'string' &&
      UUID.test(r.from) &&
      UUID.test(r.to)
  )
  return { rev: isObject(res) && Number.isSafeInteger(res.rev) ? (res.rev as number) : 0, remapped }
}

/**
 * Cada registro é gravado sozinho: um que o banco recuse fica de fora, em vez de desfazer a página
 * inteira e travar a sincronização sempre no mesmo ponto.
 */
function guarded(all: LocalCollections): LocalCollections {
  // Sem protótipo: uma coleção chamada "constructor" ou "toString" não existe aqui.
  const out: LocalCollections = Object.create(null)
  for (const [name, c] of Object.entries(all) as [SyncCollection, LocalCollection][]) {
    out[name] = {
      ...c,
      apply(id, data, updatedAt) {
        try {
          c.apply(id, data, updatedAt)
        } catch (err) {
          console.error(`[sincronização] registro recusado (${name})`, err instanceof Error ? err.message : err)
        }
      },
      remove(id) {
        try {
          c.remove(id)
        } catch (err) {
          console.error(`[sincronização] remoção recusada (${name})`, err instanceof Error ? err.message : err)
        }
      }
    }
  }
  return out
}

const SETTINGS = { daily_goal: 'dailyGoalMinutes', yearly_goal: 'yearlyGoal' } as const
type SettingKey = keyof typeof SETTINGS
const isSetting = (key: string): key is SettingKey => Object.hasOwn(SETTINGS, key)

// Quem aponta para um livro ainda sem MD5 espera ('later'): os outros aparelhos não saberiam qual é.
const collections: LocalCollections = guarded({
  book: {
    seed: seedFrom('SELECT id AS localId, added_at AS changedAt FROM documents WHERE deleted_at IS NULL'),
    read(id) {
      const d = first('SELECT * FROM documents WHERE id = ?', id)
      if (!d || d.deleted_at) return null
      // Tirar da biblioteca vale só para este computador: nos outros aparelhos o livro continua. O livro
      // sem arquivo é de outro aparelho e só volta para lá quando a pessoa o tira da nuvem daqui (e este
      // app só oferece isso para PDF, então o formato é sabido).
      if (!d.file_path && !d.keep_off_cloud) return null
      if (!d.md5) return 'later'
      return {
        md5: d.md5,
        title: d.title,
        author: d.author,
        format: 'pdf',
        sizeBytes: d.size ?? 0,
        pageCount: d.page_count,
        addedAt: d.added_at,
        keepOffCloud: !!d.keep_off_cloud
      }
    },
    match: (data) => first<{ id: string }>('SELECT id FROM documents WHERE md5 = ?', text(data.md5)?.toLowerCase() ?? null)?.id ?? null,
    apply(id, data, updatedAt) {
      const title = clip(data.title, 500) ?? 'Sem título'
      const author = clip(data.author, 300)
      const pages = int(data.pageCount, 1, MAX_PAGE)
      // Só muda quando o outro aparelho diz: versões antigas não mandam o campo.
      const keepOff = typeof data.keepOffCloud === 'boolean' ? (data.keepOffCloud ? 1 : 0) : null
      if (exists('documents', id)) {
        run(
          'UPDATE documents SET title = ?, author = COALESCE(?, author), page_count = COALESCE(page_count, ?), keep_off_cloud = COALESCE(?, keep_off_cloud) WHERE id = ?',
          title, author, pages, keepOff, id
        )
        return
      }
      // Sem MD5 não há como saber qual arquivo é este livro.
      const md5 = typeof data.md5 === 'string' && MD5.test(data.md5) ? data.md5.toLowerCase() : null
      if (!md5) return
      run(
        `INSERT INTO documents (id, fingerprint, md5, size, title, author, file_path, page_count, added_at, updated_at, keep_off_cloud)
         VALUES (?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?)`,
        id, `md5:${md5}`, md5, int(data.sizeBytes, 0, 2 ** 40), title, author, pages, time(data.addedAt) ?? updatedAt, updatedAt, keepOff ?? 0
      )
    },
    remove: () => {}
  },

  position: {
    seed: seedFrom('SELECT document_id AS localId, updated_at AS changedAt FROM reading_positions'),
    localId: (data) => String(data.bookId),
    read(id) {
      const p = first<{ page: number; page_count: number | null; md5: string | null; file_path: string; deleted_at: number | null }>(
        `SELECT p.page, d.page_count, d.md5, d.file_path, d.deleted_at FROM reading_positions p
         JOIN documents d ON d.id = p.document_id WHERE d.id = ?`,
        id
      )
      if (!p || p.deleted_at || !p.file_path) return null
      if (!p.md5) return 'later'
      return { bookId: id, page: p.page, locator: null, progress: progressOf(p.page, p.page_count), platform: 'windows' }
    },
    apply(id, data, updatedAt) {
      const doc = first<{ page_count: number | null }>('SELECT page_count FROM documents WHERE id = ?', id)
      if (!doc) return
      const progress = Math.min(1, Math.max(0, num(data.progress) ?? 0))
      const last = doc.page_count ?? MAX_PAGE
      const page = Math.min(last, Math.max(1, int(data.page, 1, MAX_PAGE) ?? Math.round(progress * (doc.page_count ?? 1))))
      const reached = progress >= 0.995 ? Math.max(page, doc.page_count ?? page) : page
      run(
        `INSERT INTO reading_positions (document_id, page, max_page, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(document_id) DO UPDATE SET page = excluded.page, top = NULL, left = NULL,
           max_page = MAX(reading_positions.max_page, excluded.max_page), updated_at = excluded.updated_at`,
        id, page, reached, updatedAt
      )
      // "Continue lendo" abre no livro lido por último, em qualquer aparelho.
      run('UPDATE documents SET last_opened_at = MAX(COALESCE(last_opened_at, 0), ?) WHERE id = ?', updatedAt, id)
    },
    remove: () => {}
  },

  bookmark: {
    seed: seedFrom('SELECT id AS localId, updated_at AS changedAt FROM bookmarks'),
    read(id) {
      const b = first('SELECT b.*, d.md5 FROM bookmarks b JOIN documents d ON d.id = b.document_id WHERE b.id = ?', id)
      if (!b) return null
      return b.md5 ? { bookId: b.document_id, page: b.page, label: b.label, createdAt: b.created_at } : 'later'
    },
    match: (data) =>
      first<{ id: string }>('SELECT id FROM bookmarks WHERE document_id = ? AND page = ?', text(data.bookId), num(data.page))?.id ?? null,
    apply(id, data, updatedAt) {
      const page = int(data.page, 0, MAX_PAGE)
      if (page === null || !exists('documents', String(data.bookId))) return
      run(
        `INSERT INTO bookmarks (id, document_id, page, label, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET label = excluded.label, updated_at = excluded.updated_at`,
        id, String(data.bookId), page, clip(data.label, 200), time(data.createdAt) ?? updatedAt, updatedAt
      )
    },
    remove: (id) => run('DELETE FROM bookmarks WHERE id = ?', id)
  },

  highlight: {
    seed: seedFrom('SELECT id AS localId, updated_at AS changedAt FROM highlights'),
    read(id) {
      const h = first('SELECT h.*, d.md5 FROM highlights h JOIN documents d ON d.id = h.document_id WHERE h.id = ?', id)
      if (!h) return null
      return h.md5 ? { bookId: h.document_id, page: h.page, locator: h.locator, text: h.text, note: h.note, color: h.color, createdAt: h.created_at } : 'later'
    },
    apply(id, data, updatedAt) {
      const quote = clip(data.text, 5000)
      if (!quote || !exists('documents', String(data.bookId))) return
      run(
        `INSERT INTO highlights (id, document_id, page, text, note, locator, color, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET text = excluded.text, note = excluded.note, locator = COALESCE(excluded.locator, locator),
           color = excluded.color, updated_at = excluded.updated_at`,
        id, String(data.bookId), int(data.page, 0, MAX_PAGE) ?? 1, quote, clip(data.note, 5000), clip(data.locator, 2000), highlightColor(data.color),
        time(data.createdAt) ?? updatedAt, updatedAt
      )
    },
    remove: (id) => run('DELETE FROM highlights WHERE id = ?', id)
  },

  word: {
    seed: seedFrom('SELECT id AS localId, updated_at AS changedAt FROM vocabulary'),
    read(id) {
      const w = first('SELECT * FROM vocabulary WHERE id = ?', id)
      return w
        ? { term: w.term, lang: w.lang, ipa: w.ipa, translation: w.translation, status: w.status, lookupCount: w.lookup_count, createdAt: w.created_at }
        : null
    },
    match: (data) => first<{ id: string }>('SELECT id FROM vocabulary WHERE term = ?', text(data.term))?.id ?? null,
    apply(id, data, updatedAt) {
      const status = data.status === 'learning' || data.status === 'known' ? data.status : 'new'
      const total = int(data.lookupCount, 0, 1_000_000) ?? 0
      const ipa = clip(data.ipa, 200)
      const translation = clip(data.translation, 1000)
      if (exists('vocabulary', id)) {
        run(
          `UPDATE vocabulary SET ipa = COALESCE(?, ipa), translation = COALESCE(?, translation), status = ?,
             other_lookups = MAX(0, ? - lookup_count), updated_at = ? WHERE id = ?`,
          ipa, translation, status, total, updatedAt, id
        )
        return
      }
      const term = text(data.term)?.trim().slice(0, 200)
      if (!term) return
      const lang = typeof data.lang === 'string' && LANG.test(data.lang) ? data.lang : 'en'
      run(
        `INSERT INTO vocabulary (id, term, lang, ipa, translation, status, lookup_count, other_lookups, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
        id, term, lang, ipa, translation, status, total, time(data.createdAt) ?? updatedAt, updatedAt
      )
    },
    remove: (id) => run('DELETE FROM vocabulary WHERE id = ?', id)
  },

  word_occurrence: {
    seed: seedFrom('SELECT id AS localId, created_at AS changedAt FROM vocabulary_occurrences'),
    read(id) {
      const o = first('SELECT o.*, d.md5 FROM vocabulary_occurrences o LEFT JOIN documents d ON d.id = o.document_id WHERE o.id = ?', id)
      if (!o) return null
      if (o.document_id && !o.md5) return 'later'
      return { wordId: o.vocabulary_id, bookId: o.document_id, page: o.page, sentence: o.sentence, createdAt: o.created_at }
    },
    apply(id, data, updatedAt) {
      if (exists('vocabulary_occurrences', id) || !exists('vocabulary', String(data.wordId))) return
      const book = text(data.bookId)
      run(
        'INSERT INTO vocabulary_occurrences (id, vocabulary_id, document_id, page, sentence, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        id, String(data.wordId), book && exists('documents', book) ? book : null, int(data.page, 0, MAX_PAGE), clip(data.sentence, 1000),
        time(data.createdAt) ?? updatedAt
      )
    },
    remove: (id) => run('DELETE FROM vocabulary_occurrences WHERE id = ?', id)
  },

  reading_day: {
    seed: seedFrom(
      `SELECT day || '|' || document_id AS localId, updated_at AS changedAt FROM reading_days
       UNION ALL SELECT day || '|' || book_id, updated_at FROM paper_reading_days`
    ),
    read(key) {
      const [day, book] = key.split('|')
      const digital = first<{ seconds: number; pages: number; md5: string | null }>(
        'SELECT r.seconds, r.pages, d.md5 FROM reading_days r JOIN documents d ON d.id = r.document_id WHERE r.day = ? AND r.document_id = ?',
        day, book
      )
      if (digital && !digital.md5) return 'later'
      const row = digital ?? first<{ seconds: number; pages: number }>('SELECT seconds, pages FROM paper_reading_days WHERE day = ? AND book_id = ?', day, book)
      return row ? { day, bookId: book, seconds: Math.min(86_400, row.seconds), pages: Math.min(100_000, row.pages) } : null
    },
    apply(id, data) {
      const book = clip(data.bookId, 64)
      if (!book || typeof data.day !== 'string' || !DAY.test(data.day)) return
      run(
        `INSERT INTO remote_reading_days (id, book_id, day, seconds, pages) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET book_id = excluded.book_id, seconds = excluded.seconds, pages = excluded.pages`,
        id, book, data.day, int(data.seconds, 0, 86_400) ?? 0, int(data.pages, 0, 100_000) ?? 0
      )
    },
    remove: (id) => run('DELETE FROM remote_reading_days WHERE id = ?', id)
  },

  paper_book: {
    seed: seedFrom('SELECT id AS localId, updated_at AS changedAt FROM paper_books WHERE deleted_at IS NULL'),
    read(id) {
      const b = first('SELECT * FROM paper_books WHERE id = ? AND deleted_at IS NULL', id)
      if (!b) return null
      return {
        title: b.title,
        author: b.author,
        pageCount: b.page_count,
        currentPage: b.current_page,
        status: b.status,
        coverColor: b.cover_color,
        genre: b.genre,
        isbn: b.isbn,
        rating: b.rating,
        addedAt: b.added_at,
        startedAt: b.started_at,
        finishedAt: b.finished_at
      }
    },
    apply(id, data, updatedAt) {
      const status = data.status === 'want' || data.status === 'done' ? data.status : 'reading'
      const color = COVER_COLORS.find((c) => c === data.coverColor) ?? 'sage'
      // A foto da capa é de cada aparelho: não vem e não é trocada.
      run(
        `INSERT INTO paper_books (id, title, author, page_count, current_page, status, cover_color, genre, isbn, rating,
           added_at, started_at, finished_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET title = excluded.title, author = excluded.author, page_count = excluded.page_count,
           current_page = excluded.current_page, status = excluded.status, cover_color = excluded.cover_color,
           genre = excluded.genre, isbn = excluded.isbn, rating = excluded.rating, started_at = excluded.started_at,
           finished_at = excluded.finished_at, updated_at = excluded.updated_at, deleted_at = NULL`,
        id, clip(data.title, 500) ?? 'Sem título', clip(data.author, 300), int(data.pageCount, 0, MAX_PAGE), int(data.currentPage, 0, MAX_PAGE),
        status, color, clip(data.genre, 40), clip(data.isbn, 20), int(data.rating, 1, 5), time(data.addedAt) ?? updatedAt,
        time(data.startedAt), time(data.finishedAt), updatedAt
      )
    },
    remove: (id) => run('UPDATE paper_books SET deleted_at = ? WHERE id = ?', Date.now(), id)
  },

  reading_session: {
    seed: seedFrom('SELECT id AS localId, ended_at AS changedAt FROM reading_sessions'),
    read(id) {
      const s = first('SELECT * FROM reading_sessions WHERE id = ?', id)
      if (!s) return null
      return {
        bookId: s.book_id,
        mode: s.mode,
        startedAt: s.started_at,
        endedAt: s.ended_at,
        readSeconds: s.read_seconds,
        restSeconds: s.rest_seconds,
        blocksDone: s.blocks_done,
        startPage: s.start_page,
        endPage: s.end_page
      }
    },
    apply(id, data, updatedAt) {
      if (exists('reading_sessions', id) || !exists('paper_books', String(data.bookId))) return
      run(
        `INSERT INTO reading_sessions (id, book_id, mode, started_at, ended_at, read_seconds, rest_seconds, blocks_done,
           start_page, end_page, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id, String(data.bookId), data.mode === 'pomodoro' ? 'pomodoro' : 'free', time(data.startedAt) ?? updatedAt, time(data.endedAt) ?? updatedAt,
        int(data.readSeconds, 0, 864_000) ?? 0, int(data.restSeconds, 0, 864_000) ?? 0, int(data.blocksDone, 0, 10_000) ?? 0,
        int(data.startPage, 0, MAX_PAGE), int(data.endPage, 0, MAX_PAGE), updatedAt
      )
    },
    remove: (id) => run('DELETE FROM reading_sessions WHERE id = ?', id)
  },

  paper_note: {
    seed: seedFrom('SELECT id AS localId, updated_at AS changedAt FROM book_notes'),
    read(id) {
      const n = first('SELECT * FROM book_notes WHERE id = ?', id)
      return n ? { bookId: n.book_id, page: n.page, text: n.text, createdAt: n.created_at } : null
    },
    apply(id, data, updatedAt) {
      const body = clip(data.text, 5000)
      if (!body || !exists('paper_books', String(data.bookId))) return
      run(
        `INSERT INTO book_notes (id, book_id, page, text, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET page = excluded.page, text = excluded.text, updated_at = excluded.updated_at`,
        id, String(data.bookId), int(data.page, 0, MAX_PAGE), body, time(data.createdAt) ?? updatedAt, updatedAt
      )
    },
    remove: (id) => run('DELETE FROM book_notes WHERE id = ?', id)
  },

  setting: {
    // Data antiga de propósito: a meta que já está na conta vence a deste computador.
    seed: () => {
      const saved = JSON.parse(first<{ value: string }>("SELECT value FROM settings WHERE key = 'app'")?.value ?? '{}') as Partial<Settings>
      return Object.entries(SETTINGS).flatMap(([localId, name]) => (saved[name] === undefined ? [] : [{ localId, changedAt: 1 }]))
    },
    localId: (data) => String(data.key),
    read: (key) => (isSetting(key) ? { key, value: getSettings()[SETTINGS[key]] } : null),
    apply(key, data) {
      const value = num(data.value)
      if (isSetting(key) && value !== null) setSettings({ [SETTINGS[key]]: value })
    },
    remove: () => {}
  }
})

// ---------- MD5: a identidade do livro entre aparelhos ----------

/** Livros importados antes da sincronização só tinham SHA-256. Calcula o que falta, um por vez. */
async function hashOldBooks(active: () => boolean): Promise<void> {
  const missing = all<{ id: string; file_path: string; fingerprint: string }>(
    "SELECT id, file_path, fingerprint FROM documents WHERE md5 IS NULL AND file_path <> '' AND deleted_at IS NULL"
  )
  for (const d of missing) {
    if (!active()) return
    if (!existsSync(d.file_path)) continue
    try {
      const { sha256, md5, size } = await hashFile(d.file_path)
      // O arquivo pode ter sido trocado por outro com o mesmo nome.
      if (sha256 === d.fingerprint) setBookHash(d.id, md5, size)
    } catch {
      /* arquivo em uso ou sem permissão: tenta no próximo ciclo */
    }
  }
}

/** Guarda o MD5. Se o mesmo livro já tinha chegado de outro aparelho, junta os dois num só. */
export function setBookHash(id: string, md5: string, size: number): void {
  const twin = first<{ id: string }>("SELECT id FROM documents WHERE md5 = ? AND id <> ? AND file_path = ''", md5, id)?.id
  if (twin) {
    applyQuietly(syncDb, () => {
      const readAt = (doc: string): number => first<{ t: number }>('SELECT updated_at AS t FROM reading_positions WHERE document_id = ?', doc)?.t ?? 0
      if (readAt(twin) > readAt(id)) {
        run('DELETE FROM reading_positions WHERE document_id = ?', id)
        run('UPDATE reading_positions SET document_id = ? WHERE document_id = ?', id, twin)
      }
      run('UPDATE OR IGNORE bookmarks SET document_id = ? WHERE document_id = ?', id, twin)
      run('UPDATE highlights SET document_id = ? WHERE document_id = ?', id, twin)
      run('UPDATE vocabulary_occurrences SET document_id = ? WHERE document_id = ?', id, twin)
      run('UPDATE remote_reading_days SET book_id = ? WHERE book_id = ?', id, twin)
      const remote = remoteId(syncDb, 'book', twin)
      run('DELETE FROM documents WHERE id = ?', twin)
      setLink(syncDb, 'book', id, remote)
    })
  }
  run('UPDATE documents SET md5 = ?, size = ? WHERE id = ?', md5, size, id)
}

// ---------- Ciclo ----------

let notify: (changed: SyncCollection[]) => void = () => {}
let timer: ReturnType<typeof setInterval> | null = null
let running: Promise<void> | null = null
let lastRun = 0
let lastSeq = 0
let failures = 0

function currentAccount(): string | null {
  const s = accountState()
  return s.account && s.termsAccepted && getSettings().syncReading ? s.account.id : null
}

/** O número da última mudança anotada: o que espera pelo MD5 fica na fila e não conta como novidade. */
const newestSeq = (): number => first<{ seq: number | null }>('SELECT MAX(seq) AS seq FROM sync_outbox')?.seq ?? 0

export function syncNow(): Promise<void> {
  running ??= cycle().finally(() => (running = null))
  return running
}

async function cycle(): Promise<void> {
  try {
    const accountId = currentAccount()
    if (!accountId) return
    lastRun = Date.now()
    const active = (): boolean => currentAccount() === accountId
    const token = await accessToken()
    if (!token || !active()) return
    await syncTerms(token)
    bindAccount({ db: syncDb, collections }, accountId)
    await hashOldBooks(active)
    lastSeq = newestSeq()
    let pages = 0
    const changed = await runSync({
      db: syncDb,
      collections,
      uuid: uuidv7,
      active,
      push: async (changes) =>
        cleanPush(
          await request<unknown>('POST', '/v1/sync/push', {
            token: await freshToken(),
            timeout: TIMEOUT,
            body: { deviceId: deviceId(), platform: 'windows', appVersion: app.getVersion(), changes }
          })
        ),
      pull: async (since) => {
        const page = cleanPull(await request<unknown>('GET', `/v1/sync/pull?since=${since}`, { token: await freshToken(), timeout: TIMEOUT }))
        // Uma página que não anda, ou páginas demais num ciclo: para aqui e continua no próximo.
        if (++pages >= MAX_PULL_PAGES || page.rev <= since) page.hasMore = false
        return page
      },
      needsReset: (e) => e instanceof ApiError && e.status === 410
    })
    failures = 0
    if (changed.size) notify([...changed])
  } catch (err) {
    failures++
    if (!(err instanceof ApiError)) console.error('[sincronização] falhou', err)
    else if (err.status !== 0) console.error(`[sincronização] recusada: ${err.status} ${err.code}`)
  }
}

async function freshToken(): Promise<string> {
  const token = await accessToken()
  if (!token) throw new ApiError(0, 'NETWORK')
  return token
}

function tick(): void {
  const waited = Date.now() - lastRun
  // Sem internet ou com o servidor fora, espera cada vez mais, até meia hora.
  if (failures && waited < Math.min(30 * 60_000, PULL_EVERY * 2 ** failures)) return
  if (waited >= PULL_EVERY || newestSeq() > lastSeq) void syncNow()
}

/** As metas não passam pelos gatilhos do banco: quem muda avisa aqui. */
export function settingsChanged(before: Settings, after: Settings): void {
  for (const [key, name] of Object.entries(SETTINGS)) if (before[name] !== after[name]) markChanged(syncDb, 'setting', key)
  if (!before.syncReading && after.syncReading) void syncNow()
}

export function initSync(getWindow: () => BrowserWindow | null): void {
  notify = (changed) => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.webContents.send('sync:changed', changed)
  }
  void syncNow()
  timer = setInterval(tick, TICK)
  // Voltou ao computador depois de ler no celular: busca já.
  app.on('browser-window-focus', () => {
    if (Date.now() - lastRun > 5000) void syncNow()
  })
}

/** Ao fechar: leva a última página lida, sem prender o app se a internet estiver ruim. */
export async function finishSync(): Promise<void> {
  if (timer) clearInterval(timer)
  timer = null
  if (!currentAccount()) return
  const last = Promise.resolve(running).then(() => (newestSeq() > lastSeq ? syncNow() : undefined))
  await Promise.race([last, new Promise((r) => setTimeout(r, CLOSING_LIMIT))])
}
