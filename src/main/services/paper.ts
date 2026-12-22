import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { getDb, localDay, tx, uuidv7 } from '../db'
import { GENRES, parseIsbn, type Genre } from '@shared/bookLookup'
import {
  COVER_COLORS,
  type BookNote,
  type CoverColor,
  type FinishedBook,
  type NewPaperBook,
  type PaperBook,
  type PaperBookPatch,
  type PaperStatus,
  type ReadingSession
} from '@shared/types'

// Livros de papel: ficam na mesma estante dos digitais, com o selo "papel" (porte do app mobile).
// Não têm arquivo; o progresso vem da página que a pessoa informa ao fim de cada sessão.
// O tempo das sessões entra em paper_reading_days, que soma com o digital nas estatísticas.

interface Row {
  id: string
  title: string
  author: string | null
  page_count: number | null
  current_page: number | null
  status: PaperStatus
  cover_color: CoverColor
  cover_file: string | null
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

// ---------- Fotos de capa ----------
// A imagem chega já reduzida pelo renderer (~600 px de largura, JPEG) e fica numa pasta do app.

const coverDir = (): string => join(app.getPath('userData'), 'paper-covers')
const coverCache = new Map<string, string>()
const MAX_COVER_BYTES = 4 * 1024 * 1024

/** O nome guardado é só um arquivo dentro da pasta de capas, nunca um caminho. */
const coverName = (file: string | null): file is string => !!file && basename(file) === file && file !== '..'

function readCover(file: string | null): string | null {
  if (!coverName(file)) return null
  const hit = coverCache.get(file)
  if (hit) return hit
  const path = join(coverDir(), file)
  if (!existsSync(path)) return null
  const url = `data:image/jpeg;base64,${readFileSync(path).toString('base64')}`
  coverCache.set(file, url)
  return url
}

function writeCover(dataUrl: string): string {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl)
  if (!m) throw new Error('invalid_cover_image')
  const bytes = Buffer.from(m[2], 'base64')
  if (!bytes.length || bytes.length > MAX_COVER_BYTES) throw new Error('invalid_cover_image')
  mkdirSync(coverDir(), { recursive: true })
  // O nome muda a cada troca, então nenhuma tela mostra a foto antiga do cache. Não usa o id do livro:
  // ele pode ter vindo de outro aparelho pela sincronização.
  const file = `${uuidv7()}.jpg`
  writeFileSync(join(coverDir(), file), bytes)
  return file
}

function deleteCover(file: string | null): void {
  if (!coverName(file)) return
  coverCache.delete(file)
  try {
    rmSync(join(coverDir(), file), { force: true })
  } catch {
    /* a foto antiga pode já ter sumido */
  }
}

const cleanGenre = (g: unknown): Genre | null => (GENRES.includes(g as Genre) ? (g as Genre) : null)
const cleanIsbn = (s: string | null | undefined): string | null => (s ? parseIsbn(s) : null)

const toBook = (r: Row): PaperBook => ({
  id: r.id,
  title: r.title,
  author: r.author,
  pageCount: r.page_count,
  currentPage: r.current_page,
  status: r.status,
  coverColor: COVER_COLORS.includes(r.cover_color) ? r.cover_color : 'sage',
  coverImage: readCover(r.cover_file),
  genre: cleanGenre(r.genre),
  isbn: r.isbn,
  rating: r.rating,
  addedAt: r.added_at,
  startedAt: r.started_at,
  finishedAt: r.finished_at,
  updatedAt: r.updated_at,
  readSeconds: Number(r.read_seconds ?? 0),
  sessions: Number(r.sessions ?? 0)
})

const SELECT = `SELECT p.*, s.read_seconds, s.sessions FROM paper_books p
  LEFT JOIN (SELECT book_id, SUM(read_seconds) AS read_seconds, COUNT(*) AS sessions FROM reading_sessions GROUP BY book_id) s
  ON s.book_id = p.id`

export function listPaperBooks(): PaperBook[] {
  return (
    getDb()
      .prepare(
        `${SELECT} WHERE p.deleted_at IS NULL
         ORDER BY CASE p.status WHEN 'reading' THEN 0 WHEN 'want' THEN 1 ELSE 2 END, p.updated_at DESC`
      )
      .all() as unknown as Row[]
  ).map(toBook)
}

export function getPaperBook(id: string): PaperBook | null {
  const r = getDb().prepare(`${SELECT} WHERE p.id = ? AND p.deleted_at IS NULL`).get(id) as Row | undefined
  return r ? toBook(r) : null
}

const clean = (s: string | null | undefined, max: number): string | null => {
  const v = (s ?? '').trim().slice(0, max)
  return v || null
}
const cleanPages = (n: number | null | undefined): number | null =>
  n && Number.isFinite(n) && n > 0 ? Math.min(100_000, Math.round(n)) : null
const cleanStatus = (s: unknown): PaperStatus => (s === 'want' || s === 'done' ? s : 'reading')
const cleanColor = (c: unknown): CoverColor => (COVER_COLORS.includes(c as CoverColor) ? (c as CoverColor) : 'sage')

export function addPaperBook(b: NewPaperBook): PaperBook {
  const title = clean(b.title, 300)
  if (!title) throw new Error('title_required')
  const id = uuidv7()
  const now = Date.now()
  const pages = cleanPages(b.pageCount)
  const status = cleanStatus(b.status)
  const coverFile = b.coverImage ? writeCover(b.coverImage) : null
  getDb()
    .prepare(
      `INSERT INTO paper_books (id, title, author, page_count, current_page, status, cover_color, cover_file,
         genre, isbn, added_at, started_at, finished_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      id,
      title,
      clean(b.author, 200),
      pages,
      status === 'done' ? pages : null,
      status,
      cleanColor(b.coverColor),
      coverFile,
      cleanGenre(b.genre),
      cleanIsbn(b.isbn),
      now,
      status === 'reading' ? now : null,
      status === 'done' ? now : null,
      now
    )
  return getPaperBook(id)!
}

export function updatePaperBook(id: string, patch: PaperBookPatch): PaperBook | null {
  const row = getDb().prepare('SELECT cover_file FROM paper_books WHERE id = ?').get(id) as { cover_file: string | null } | undefined
  const b = getPaperBook(id)
  if (!b || !row) return null
  let coverFile = row.cover_file
  if (patch.coverImage !== undefined) {
    const next = patch.coverImage ? writeCover(patch.coverImage) : null
    deleteCover(coverFile)
    coverFile = next
  }
  const rating =
    patch.rating !== undefined ? (patch.rating ? Math.max(1, Math.min(5, Math.round(patch.rating))) : null) : b.rating
  getDb()
    .prepare(
      `UPDATE paper_books SET title = ?, author = ?, page_count = ?, cover_color = ?, cover_file = ?, rating = ?, genre = ?, isbn = ?, updated_at = ?
       WHERE id = ?`
    )
    .run(
      clean(patch.title ?? b.title, 300) ?? b.title,
      patch.author !== undefined ? clean(patch.author, 200) : b.author,
      patch.pageCount !== undefined ? cleanPages(patch.pageCount) : b.pageCount,
      patch.coverColor !== undefined ? cleanColor(patch.coverColor) : b.coverColor,
      coverFile,
      rating,
      patch.genre !== undefined ? cleanGenre(patch.genre) : b.genre,
      patch.isbn !== undefined ? cleanIsbn(patch.isbn) : b.isbn,
      Date.now(),
      id
    )
  return getPaperBook(id)
}

export function setPaperStatus(id: string, status: PaperStatus): void {
  const b = getPaperBook(id)
  if (!b) return
  const st = cleanStatus(status)
  const now = Date.now()
  getDb()
    .prepare('UPDATE paper_books SET status = ?, started_at = ?, finished_at = ?, current_page = ?, updated_at = ? WHERE id = ?')
    .run(
      st,
      st === 'reading' ? (b.startedAt ?? now) : b.startedAt,
      st === 'done' ? now : null,
      st === 'done' && b.pageCount ? b.pageCount : b.currentPage,
      now,
      id
    )
}

/** Tira da estante; o aviso curto oferece "Desfazer" (restore). */
export function hidePaperBook(id: string): void {
  getDb().prepare('UPDATE paper_books SET deleted_at = ?, updated_at = ? WHERE id = ?').run(Date.now(), Date.now(), id)
}

export function restorePaperBook(id: string): void {
  getDb().prepare('UPDATE paper_books SET deleted_at = NULL, updated_at = ? WHERE id = ?').run(Date.now(), id)
}

// ---------- Sessões ----------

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
 * Grava a sessão terminada: a sessão, o tempo do dia (que entra nas metas e estatísticas)
 * e a página onde a pessoa parou.
 */
export function saveSession(s: SessionToSave): string {
  const db = getDb()
  const id = uuidv7()
  const read = Math.max(0, Math.round(s.readSeconds))
  const pagesRead = s.startPage !== null && s.endPage !== null ? Math.max(0, s.endPage - s.startPage) : 0
  const now = Date.now()
  tx(() => {
    db.prepare(
      `INSERT INTO reading_sessions (id, book_id, mode, started_at, ended_at, read_seconds, rest_seconds, blocks_done,
         start_page, end_page, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, s.bookId, s.mode, s.startedAt, s.endedAt, read, Math.max(0, Math.round(s.restSeconds)), s.blocksDone, s.startPage, s.endPage, now)
    if (read > 0 || pagesRead > 0) {
      db.prepare(
        `INSERT INTO paper_reading_days (book_id, day, seconds, pages, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(book_id, day) DO UPDATE SET
           seconds = paper_reading_days.seconds + excluded.seconds,
           pages = paper_reading_days.pages + excluded.pages,
           updated_at = excluded.updated_at`
      ).run(s.bookId, localDay(new Date(s.endedAt)), read, pagesRead, now)
    }
    if (s.endPage !== null) db.prepare('UPDATE paper_books SET current_page = ?, updated_at = ? WHERE id = ?').run(s.endPage, now, s.bookId)
    db.prepare(
      "UPDATE paper_books SET status = 'reading', started_at = COALESCE(started_at, ?), updated_at = ? WHERE id = ? AND status = 'want'"
    ).run(s.startedAt, now, s.bookId)
  })
  return id
}

export function listSessions(bookId: string, limit = 20): ReadingSession[] {
  const rows = getDb()
    .prepare('SELECT * FROM reading_sessions WHERE book_id = ? ORDER BY started_at DESC LIMIT ?')
    .all(bookId, Math.max(1, Math.min(200, limit))) as unknown as {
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
  }[]
  return rows.map((r) => ({
    id: r.id,
    bookId: r.book_id,
    mode: r.mode,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    readSeconds: r.read_seconds,
    restSeconds: r.rest_seconds,
    blocksDone: r.blocks_done,
    startPage: r.start_page,
    endPage: r.end_page
  }))
}

/** Segundos lidos hoje, somando papel, digital e outros aparelhos. */
export function readSecondsToday(): number {
  const day = localDay()
  const r = getDb()
    .prepare('SELECT COALESCE(SUM(seconds), 0) AS s FROM all_reading_days WHERE day = ?')
    .get(day) as { s: number }
  return Number(r.s)
}

/** Páginas por hora no papel, pelas sessões com página inicial e final. */
export function pagesPerHour(bookId: string): number | null {
  const r = getDb()
    .prepare(
      `SELECT SUM(end_page - start_page) AS pages, SUM(read_seconds) AS secs FROM reading_sessions
       WHERE book_id = ? AND start_page IS NOT NULL AND end_page IS NOT NULL AND end_page > start_page`
    )
    .get(bookId) as { pages: number | null; secs: number | null }
  if (!r?.pages || !r.secs || r.secs < 300) return null
  return Math.round((Number(r.pages) / Number(r.secs)) * 3600)
}

// ---------- Concluídos (papel e digital) ----------

export function listFinished(year: number): FinishedBook[] {
  const start = new Date(year, 0, 1).getTime()
  const end = new Date(year + 1, 0, 1).getTime()
  const db = getDb()
  const paper = (
    db
      .prepare(
        `SELECT id, title, author, finished_at, rating, cover_color, cover_file, page_count FROM paper_books
         WHERE status = 'done' AND deleted_at IS NULL AND finished_at >= ? AND finished_at < ?`
      )
      .all(start, end) as unknown as {
      id: string
      title: string
      author: string | null
      finished_at: number
      rating: number | null
      cover_color: CoverColor
      cover_file: string | null
      page_count: number | null
    }[]
  ).map<FinishedBook>((r) => ({
    id: r.id,
    kind: 'paper',
    title: r.title,
    author: r.author,
    finishedAt: r.finished_at,
    rating: r.rating,
    coverColor: cleanColor(r.cover_color),
    coverImage: readCover(r.cover_file),
    pages: r.page_count,
    onDevice: true
  }))
  // Digitais: chegaram à última página dentro do ano (mesma regra das estatísticas).
  const digital = (
    db
      .prepare(
        `SELECT d.id, d.title, d.author, d.cover, d.page_count, d.file_path, p.updated_at FROM reading_positions p
         JOIN documents d ON d.id = p.document_id
         WHERE d.deleted_at IS NULL AND d.page_count > 0 AND p.max_page >= d.page_count - 1
           AND p.updated_at >= ? AND p.updated_at < ?`
      )
      .all(start, end) as unknown as {
      id: string
      title: string
      author: string | null
      cover: string | null
      page_count: number | null
      file_path: string
      updated_at: number
    }[]
  ).map<FinishedBook>((r) => ({
    id: r.id,
    kind: 'digital',
    title: r.title,
    author: r.author,
    finishedAt: r.updated_at,
    rating: null,
    coverColor: null,
    coverImage: r.cover,
    pages: r.page_count,
    onDevice: !!r.file_path
  }))
  return [...paper, ...digital].sort((a, b) => b.finishedAt - a.finishedAt)
}

/** Segundos de leitura dos livros concluídos (papel: sessões; digital: dias de leitura). */
export function finishedSeconds(ids: string[]): number {
  const list = ids.filter((x) => typeof x === 'string').slice(0, 2000)
  if (!list.length) return 0
  const q = list.map(() => '?').join(',')
  const r = getDb()
    .prepare(`SELECT COALESCE(SUM(seconds), 0) AS s FROM all_reading_days WHERE book_id IN (${q})`)
    .get(...list) as { s: number }
  return Number(r.s)
}

// ---------- Notas ----------

type NoteRow = { id: string; book_id: string; page: number | null; text: string; created_at: number; updated_at: number }
const toNote = (r: NoteRow): BookNote => ({
  id: r.id,
  bookId: r.book_id,
  page: r.page,
  text: r.text,
  createdAt: r.created_at,
  updatedAt: r.updated_at
})
const cleanPage = (p: unknown): number | null =>
  typeof p === 'number' && Number.isFinite(p) && p >= 0 ? Math.min(100_000, Math.round(p)) : null

export function listNotes(bookId: string): BookNote[] {
  return (
    getDb().prepare('SELECT * FROM book_notes WHERE book_id = ? ORDER BY created_at DESC').all(bookId) as unknown as NoteRow[]
  ).map(toNote)
}

export function addNote(bookId: string, text: string, page: number | null): BookNote | null {
  const body = String(text ?? '').trim().slice(0, 4000)
  if (!body) return null
  const id = uuidv7()
  const now = Date.now()
  getDb()
    .prepare('INSERT INTO book_notes (id, book_id, page, text, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, bookId, cleanPage(page), body, now, now)
  return toNote(getDb().prepare('SELECT * FROM book_notes WHERE id = ?').get(id) as NoteRow)
}

export function updateNote(id: string, text: string, page: number | null): void {
  const body = String(text ?? '').trim().slice(0, 4000)
  if (!body) return
  getDb().prepare('UPDATE book_notes SET text = ?, page = ?, updated_at = ? WHERE id = ?').run(body, cleanPage(page), Date.now(), id)
}

/** Apaga a nota e devolve uma cópia para o "Desfazer". */
export function removeNote(id: string): BookNote | null {
  const r = getDb().prepare('SELECT * FROM book_notes WHERE id = ?').get(id) as NoteRow | undefined
  getDb().prepare('DELETE FROM book_notes WHERE id = ?').run(id)
  return r ? toNote(r) : null
}

export function restoreNote(n: BookNote): void {
  getDb()
    .prepare('INSERT OR IGNORE INTO book_notes (id, book_id, page, text, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(n.id, n.bookId, cleanPage(n.page), String(n.text).slice(0, 4000), n.createdAt, Date.now())
}
