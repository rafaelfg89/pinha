import { randomUUID } from 'expo-crypto'
import { GENRES, type Genre } from '@/lib/bookLookup'
import { resolveCover } from './coverImage'
import { getDb, localDay } from './db'
import { notify } from './live'

// Livros de papel: ficam na mesma estante dos digitais, com o selo "papel".
// Não têm arquivo; o progresso vem da página que o leitor informa ao fim de
// cada sessão. O tempo das sessões entra em reading_days (metas e estatísticas).

export type PaperStatus = 'reading' | 'want' | 'done'
/** Cores de capa da paleta v2 (as mesmas das capas geradas). */
export type CoverColor = 'sage' | 'blush' | 'butter' | 'ember' | 'forest' | 'ink'
export const COVER_COLORS: CoverColor[] = ['sage', 'blush', 'butter', 'ember', 'forest', 'ink']

export interface PaperBook {
  id: string
  title: string
  author: string | null
  pageCount: number | null
  currentPage: number | null
  status: PaperStatus
  coverColor: CoverColor
  coverUri: string | null
  genre: Genre | null
  isbn: string | null
  rating: number | null
  addedAt: number
  startedAt: number | null
  finishedAt: number | null
  updatedAt: number
  /** Soma de todas as sessões (segundos de leitura). */
  readSeconds: number
  sessions: number
}

interface Row {
  id: string
  title: string
  author: string | null
  page_count: number | null
  current_page: number | null
  status: PaperStatus
  cover_color: CoverColor
  cover_uri: string | null
  genre: string | null
  isbn: string | null
  rating: number | null
  added_at: number
  started_at: number | null
  finished_at: number | null
  updated_at: number
  read_seconds: number | null
  sessions: number | null
}

const toBook = (r: Row): PaperBook => ({
  id: r.id,
  title: r.title,
  author: r.author,
  pageCount: r.page_count,
  currentPage: r.current_page,
  status: r.status,
  coverColor: COVER_COLORS.includes(r.cover_color) ? r.cover_color : 'sage',
  coverUri: resolveCover(r.cover_uri),
  genre: GENRES.find(g => g === r.genre) ?? null,
  isbn: r.isbn,
  rating: r.rating,
  addedAt: r.added_at,
  startedAt: r.started_at,
  finishedAt: r.finished_at,
  updatedAt: r.updated_at,
  readSeconds: r.read_seconds ?? 0,
  sessions: r.sessions ?? 0,
})

const SELECT = `SELECT p.*, s.read_seconds, s.sessions FROM paper_books p
  LEFT JOIN (SELECT book_id, SUM(read_seconds) AS read_seconds, COUNT(*) AS sessions FROM reading_sessions GROUP BY book_id) s ON s.book_id = p.id`

export function listPaperBooks(): PaperBook[] {
  return getDb()
    .getAllSync<Row>(`${SELECT} WHERE p.deleted_at IS NULL ORDER BY CASE p.status WHEN 'reading' THEN 0 WHEN 'want' THEN 1 ELSE 2 END, p.updated_at DESC`)
    .map(toBook)
}

export function getPaperBook(id: string): PaperBook | null {
  const r = getDb().getFirstSync<Row>(`${SELECT} WHERE p.id = ?`, id)
  return r ? toBook(r) : null
}

export interface NewPaperBook {
  title: string
  author: string | null
  pageCount: number | null
  status: PaperStatus
  coverColor: CoverColor
  coverUri?: string | null
  genre?: Genre | null
  isbn?: string | null
  /** Para "Já li": quando terminou (padrão: agora). */
  finishedAt?: number | null
}

const clean = (s: string | null | undefined, max: number) => {
  const v = (s ?? '').trim().slice(0, max)
  return v || null
}
const cleanPages = (n: number | null | undefined) => (n && Number.isFinite(n) && n > 0 ? Math.min(100_000, Math.round(n)) : null)

export function addPaperBook(b: NewPaperBook): string {
  const id = randomUUID()
  const now = Date.now()
  const title = clean(b.title, 300)
  if (!title) throw new Error('title_required')
  const pages = cleanPages(b.pageCount)
  getDb().runSync(
    `INSERT INTO paper_books (id, title, author, page_count, current_page, status, cover_color, cover_uri, genre, isbn, added_at, started_at, finished_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    title,
    clean(b.author, 200),
    pages,
    b.status === 'done' ? pages : null,
    b.status,
    b.coverColor,
    b.coverUri ?? null,
    b.genre ?? null,
    b.isbn ?? null,
    now,
    b.status === 'reading' ? now : null,
    b.status === 'done' ? (b.finishedAt ?? now) : null,
    now,
  )
  notify('paper', 'stats')
  return id
}

export function updatePaperBook(id: string, patch: Partial<Pick<PaperBook, 'title' | 'author' | 'pageCount' | 'coverColor' | 'coverUri' | 'rating'>>): void {
  const b = getPaperBook(id)
  if (!b) return
  getDb().runSync(
    'UPDATE paper_books SET title = ?, author = ?, page_count = ?, cover_color = ?, cover_uri = ?, rating = ?, updated_at = ? WHERE id = ?',
    clean(patch.title ?? b.title, 300) ?? b.title,
    patch.author !== undefined ? clean(patch.author, 200) : b.author,
    patch.pageCount !== undefined ? cleanPages(patch.pageCount) : b.pageCount,
    patch.coverColor ?? b.coverColor,
    patch.coverUri !== undefined ? patch.coverUri : b.coverUri,
    patch.rating !== undefined ? (patch.rating ? Math.max(1, Math.min(5, Math.round(patch.rating))) : null) : b.rating,
    Date.now(),
    id,
  )
  notify('paper')
}

export function setPaperStatus(id: string, status: PaperStatus): void {
  const b = getPaperBook(id)
  if (!b) return
  const now = Date.now()
  getDb().runSync(
    'UPDATE paper_books SET status = ?, started_at = ?, finished_at = ?, current_page = ?, updated_at = ? WHERE id = ?',
    status,
    status === 'reading' ? (b.startedAt ?? now) : b.startedAt,
    status === 'done' ? now : null,
    status === 'done' && b.pageCount ? b.pageCount : b.currentPage,
    now,
    id,
  )
  notify('paper', 'stats')
}

export function setCurrentPage(id: string, page: number | null): void {
  const b = getPaperBook(id)
  if (!b) return
  const p = page === null ? null : Math.max(0, Math.min(b.pageCount ?? 100_000, Math.round(page)))
  getDb().runSync('UPDATE paper_books SET current_page = ?, updated_at = ? WHERE id = ?', p, Date.now(), id)
  notify('paper')
}

/** Tira da estante; o toast oferece "Desfazer" (mesma ideia dos livros digitais). */
export function hidePaperBook(id: string): () => void {
  getDb().runSync('UPDATE paper_books SET deleted_at = ? WHERE id = ?', Date.now(), id)
  notify('paper', 'stats')
  return () => {
    getDb().runSync('UPDATE paper_books SET deleted_at = NULL WHERE id = ?', id)
    notify('paper', 'stats')
  }
}

export function progressOf(b: Pick<PaperBook, 'currentPage' | 'pageCount' | 'status'>): number {
  if (b.status === 'done') return 1
  if (!b.pageCount || !b.currentPage) return 0
  return Math.max(0, Math.min(1, b.currentPage / b.pageCount))
}

// ---------- Sessões ----------

export interface ReadingSession {
  id: string
  bookId: string
  mode: 'free' | 'pomodoro'
  startedAt: number
  endedAt: number
  readSeconds: number
  restSeconds: number
  blocksDone: number
  startPage: number | null
  endPage: number | null
}

export interface SessionToSave {
  bookId: string
  mode: 'free' | 'pomodoro'
  startedAt: number
  endedAt: number
  readSeconds: number
  restSeconds: number
  blocksDone: number
  startPage: number | null
  endPage: number | null
}

/**
 * Grava a sessão terminada: a sessão em si, o tempo do dia (reading_days, por
 * dia em que ela aconteceu) e a página onde o leitor parou.
 */
export function saveSession(s: SessionToSave): string {
  const db = getDb()
  const id = randomUUID()
  const read = Math.max(0, Math.round(s.readSeconds))
  const pagesRead = s.startPage !== null && s.endPage !== null ? Math.max(0, s.endPage - s.startPage) : 0
  db.withTransactionSync(() => {
    db.runSync(
      `INSERT INTO reading_sessions (id, book_id, mode, started_at, ended_at, read_seconds, rest_seconds, blocks_done, start_page, end_page)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, s.bookId, s.mode, s.startedAt, s.endedAt, read, Math.max(0, Math.round(s.restSeconds)), s.blocksDone, s.startPage, s.endPage,
    )
    if (read > 0 || pagesRead > 0) {
      db.runSync(
        `INSERT INTO reading_days (day, book_id, seconds, pages) VALUES (?, ?, ?, ?)
         ON CONFLICT(day, book_id) DO UPDATE SET seconds = seconds + excluded.seconds, pages = pages + excluded.pages`,
        localDay(new Date(s.endedAt)), s.bookId, read, pagesRead,
      )
    }
    if (s.endPage !== null) db.runSync('UPDATE paper_books SET current_page = ?, updated_at = ? WHERE id = ?', s.endPage, Date.now(), s.bookId)
    db.runSync("UPDATE paper_books SET status = 'reading', started_at = COALESCE(started_at, ?) WHERE id = ? AND status = 'want'", s.startedAt, s.bookId)
  })
  notify('paper', 'stats')
  return id
}

export function listSessions(bookId: string, limit = 20): ReadingSession[] {
  return getDb()
    .getAllSync<{
      id: string
      book_id: string
      mode: 'free' | 'pomodoro'
      started_at: number
      ended_at: number
      read_seconds: number
      rest_seconds: number
      blocks_done: number
      start_page: number | null
      end_page: number | null
    }>('SELECT * FROM reading_sessions WHERE book_id = ? ORDER BY started_at DESC LIMIT ?', bookId, limit)
    .map(r => ({
      id: r.id,
      bookId: r.book_id,
      mode: r.mode,
      startedAt: r.started_at,
      endedAt: r.ended_at,
      readSeconds: r.read_seconds,
      restSeconds: r.rest_seconds,
      blocksDone: r.blocks_done,
      startPage: r.start_page,
      endPage: r.end_page,
    }))
}

/** Segundos lidos hoje, somando papel, digital e outros aparelhos. */
export function readSecondsToday(): number {
  return getDb().getFirstSync<{ s: number }>('SELECT COALESCE(SUM(seconds), 0) AS s FROM all_reading_days WHERE day = ?', localDay())?.s ?? 0
}

/** Páginas por hora no papel, pelas sessões com página inicial e final. */
export function pagesPerHour(bookId: string): number | null {
  const r = getDb().getFirstSync<{ pages: number | null; secs: number | null }>(
    `SELECT SUM(end_page - start_page) AS pages, SUM(read_seconds) AS secs FROM reading_sessions
     WHERE book_id = ? AND start_page IS NOT NULL AND end_page IS NOT NULL AND end_page > start_page`,
    bookId,
  )
  if (!r?.pages || !r.secs || r.secs < 300) return null
  return Math.round((r.pages / r.secs) * 3600)
}

// ---------- Concluídos (papel e digital) ----------

export interface FinishedBook {
  id: string
  kind: 'paper' | 'digital'
  title: string
  author: string | null
  finishedAt: number
  rating: number | null
  coverColor: CoverColor | null
  coverUri: string | null
  pages: number | null
  /** Falso quando o livro digital só existe em outro aparelho da pessoa. */
  onDevice: boolean
}

export function listFinished(year: number): FinishedBook[] {
  const start = new Date(year, 0, 1).getTime()
  const end = new Date(year + 1, 0, 1).getTime()
  const db = getDb()
  const paper = db
    .getAllSync<{ id: string; title: string; author: string | null; finished_at: number; rating: number | null; cover_color: CoverColor; cover_uri: string | null; page_count: number | null }>(
      "SELECT id, title, author, finished_at, rating, cover_color, cover_uri, page_count FROM paper_books WHERE status = 'done' AND deleted_at IS NULL AND finished_at >= ? AND finished_at < ?",
      start,
      end,
    )
    .map<FinishedBook>(r => ({ id: r.id, kind: 'paper', title: r.title, author: r.author, finishedAt: r.finished_at, rating: r.rating, coverColor: r.cover_color, coverUri: resolveCover(r.cover_uri), pages: r.page_count, onDevice: true }))
  // Digitais: chegaram à última página dentro do ano (mesma regra das estatísticas).
  const digital = db
    .getAllSync<{ id: string; title: string; author: string | null; updated_at: number; page_count: number | null; file_uri: string }>(
      `SELECT b.id, b.title, b.author, p.updated_at, b.page_count, b.file_uri FROM positions p JOIN books b ON b.id = p.book_id
       WHERE p.progress >= 0.995 AND b.deleted_at IS NULL AND p.updated_at >= ? AND p.updated_at < ?`,
      start,
      end,
    )
    .map<FinishedBook>(r => ({ id: r.id, kind: 'digital', title: r.title, author: r.author, finishedAt: r.updated_at, rating: null, coverColor: null, coverUri: null, pages: r.page_count, onDevice: !!r.file_uri }))
  return [...paper, ...digital].sort((a, b) => b.finishedAt - a.finishedAt)
}

/** Segundos de leitura dos livros concluídos no ano (papel: sessões; digital: reading_days). */
export function finishedYearSeconds(ids: string[]): number {
  if (!ids.length) return 0
  const q = ids.map(() => '?').join(',')
  return getDb().getFirstSync<{ s: number }>(`SELECT COALESCE(SUM(seconds), 0) AS s FROM all_reading_days WHERE book_id IN (${q})`, ...ids)?.s ?? 0
}

// ---------- Notas ----------

export interface BookNote {
  id: string
  bookId: string
  page: number | null
  text: string
  createdAt: number
  updatedAt: number
}

export function listNotes(bookId: string): BookNote[] {
  return getDb()
    .getAllSync<{ id: string; book_id: string; page: number | null; text: string; created_at: number; updated_at: number }>(
      'SELECT * FROM book_notes WHERE book_id = ? ORDER BY created_at DESC',
      bookId,
    )
    .map(r => ({ id: r.id, bookId: r.book_id, page: r.page, text: r.text, createdAt: r.created_at, updatedAt: r.updated_at }))
}

export function addNote(bookId: string, text: string, page: number | null): string | null {
  const body = text.trim().slice(0, 4000)
  if (!body) return null
  const id = randomUUID()
  const now = Date.now()
  getDb().runSync('INSERT INTO book_notes (id, book_id, page, text, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', id, bookId, page, body, now, now)
  notify('paper')
  return id
}

export function updateNote(id: string, text: string, page: number | null): void {
  const body = text.trim().slice(0, 4000)
  if (!body) return
  getDb().runSync('UPDATE book_notes SET text = ?, page = ?, updated_at = ? WHERE id = ?', body, page, Date.now(), id)
  notify('paper')
}

export function removeNote(id: string): () => void {
  const r = getDb().getFirstSync<{ id: string; book_id: string; page: number | null; text: string; created_at: number; updated_at: number }>('SELECT * FROM book_notes WHERE id = ?', id)
  getDb().runSync('DELETE FROM book_notes WHERE id = ?', id)
  notify('paper')
  return () => {
    if (!r) return
    getDb().runSync('INSERT OR IGNORE INTO book_notes (id, book_id, page, text, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', r.id, r.book_id, r.page, r.text, r.created_at, r.updated_at)
    notify('paper')
  }
}
