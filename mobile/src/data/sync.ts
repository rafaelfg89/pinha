import { randomUUID } from 'expo-crypto'
import { AppState } from 'react-native'
import { accessToken, accountState, onAccountChange, syncTerms } from './account'
import { ApiError, device, platform, request } from './api'
import { highlightColor } from './highlights'
import { notify, type Topic } from './live'
import { COVER_COLORS } from './paperBooks'
import { applySyncedGoal, isGoal, savedGoals, settings } from './settings'
import { syncDb } from './syncDb'
import { FORMATS } from '@/lib/formats'
import { bindAccount, num, runSync, text, type IncomingChange, type LocalCollection, type LocalCollections, type PullResponse, type PushResponse, type SyncCollection } from './syncEngine'

// Leva os dados de leitura para a conta e traz os dos outros aparelhos, com as regras do
// desktop (src/main/services/sync.ts). Vale com conta, termos aceitos e a opção ligada em
// Ajustes › Conta. O arquivo do livro não vai: um livro que só existe em outro aparelho fica
// guardado sem arquivo (`file_uri` vazio), para as palavras e estatísticas dele fazerem
// sentido, e ganha vida quando a pessoa importar o mesmo arquivo.

const TICK = 15_000
const PULL_EVERY = 60_000
const TIMEOUT = 45_000

type Param = string | number | null
type Row = Record<string, Param>
const { all, run } = syncDb
const first = <T = Row>(sql: string, ...params: Param[]): T | undefined => all<T>(sql, ...params)[0]
const exists = (table: string, id: string): boolean => !!first(`SELECT 1 FROM ${table} WHERE id = ?`, id)
const seedFrom = (sql: string) => () => all<{ localId: string; changedAt: number }>(sql)

/** Sem MD5 (o aparelho não conseguiu calcular), o livro não tem como ser reconhecido em outro. */
const MD5 = /^[a-f0-9]{32}$/

// ---------- O que chega de fora ----------
//
// O servidor valida cada registro, mas o app não confia na forma do que chega (achado B14 da
// auditoria): tipo errado, texto enorme ou número fora da faixa viram null ou o limite, com os
// mesmos tetos da API (api/src/modules/sync.ts › SCHEMAS). Registro sem o essencial é ignorado, e
// um que ainda assim falhe no banco fica de fora sem travar os outros.

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const DAY = /^\d{4}-\d{2}-\d{2}$/
const MAX_TIME = 8_640_000_000_000
/** Teto de páginas por busca: um servidor com defeito não prende o ciclo para sempre. */
const MAX_PULL_PAGES = 200

const isId = (v: unknown): v is string => typeof v === 'string' && UUID.test(v)
/** Texto com teto de tamanho; vazio vira null. */
function str(v: unknown, max: number): string | null {
  const s = text(v)?.trim()
  return s ? s.slice(0, max) : null
}
/** Inteiro preso na faixa; o que não é número vira null. */
function int(v: unknown, min: number, max: number): number | null {
  const n = num(v)
  return n === null ? null : Math.min(max, Math.max(min, Math.round(n)))
}
/** Data em milissegundos; fora da faixa, null. */
function when(v: unknown): number | null {
  const n = num(v)
  return n !== null && n >= 0 && n <= MAX_TIME ? Math.round(n) : null
}
const page = (v: unknown) => int(v, 0, 1_000_000)
const BOOK_FORMATS = new Set<string>(FORMATS.map(f => f.format))
const otherRow = (sql: string, value: unknown, id: string) => first<{ id: string }>(sql, value as Param)?.id ?? id

/** Uma página do pull com a forma esperada; os registros malformados saem. */
function sanePage(raw: unknown, since: number): PullResponse {
  const p = raw as Partial<PullResponse> | null
  const rev = num(p?.rev)
  const hasMore = p?.hasMore === true
  if (!p || !Array.isArray(p.changes) || rev === null || rev < since || (hasMore && rev === since)) throw new Error('página de sincronização inválida')
  return { rev, hasMore, changes: p.changes.filter(isChange) }
}

function isChange(c: unknown): c is IncomingChange {
  const change = c as Partial<IncomingChange> | null
  return (
    !!change &&
    typeof change.collection === 'string' &&
    Object.hasOwn(collections, change.collection) &&
    typeof change.id === 'string' &&
    change.id.length > 0 &&
    change.id.length <= 100 &&
    num(change.rev) !== null &&
    when(change.updatedAt) !== null &&
    (change.deletedAt == null || when(change.deletedAt) !== null) &&
    (change.deletedAt != null || (!!change.data && typeof change.data === 'object' && !Array.isArray(change.data)))
  )
}

/** Gravar o que veio nunca derruba a sincronização: o registro com defeito fica de fora. */
function guarded(all: LocalCollections): LocalCollections {
  const safe = Object.create(null) as LocalCollections
  for (const [name, c] of Object.entries(all) as [SyncCollection, LocalCollection][]) {
    safe[name] = {
      ...c,
      apply(id, data, updatedAt) {
        try {
          c.apply(id, data, when(updatedAt) ?? Date.now())
        } catch (err) {
          if (__DEV__) console.warn('[sincronização] registro ignorado', name, err)
        }
      },
      remove(id) {
        try {
          c.remove(id)
        } catch (err) {
          if (__DEV__) console.warn('[sincronização] remoção ignorada', name, err)
        }
      },
    }
  }
  return safe
}

// ---------- Registros deste app ----------

const collections: LocalCollections = guarded({
  book: {
    seed: seedFrom('SELECT id AS localId, added_at AS changedAt FROM books WHERE deleted_at IS NULL'),
    read(id) {
      const b = first('SELECT * FROM books WHERE id = ?', id)
      // Tirar da biblioteca vale só para este aparelho: nos outros o livro continua.
      if (!b || b.deleted_at || !b.file_uri || !MD5.test(String(b.fingerprint))) return null
      return { md5: b.fingerprint, title: b.title, author: b.author, format: b.format, sizeBytes: b.size, pageCount: b.page_count, addedAt: b.added_at, keepOffCloud: !!b.keep_off_cloud }
    },
    match: data => (MD5.test(String(data.md5)) ? (first<{ id: string }>('SELECT id FROM books WHERE fingerprint = ?', String(data.md5))?.id ?? null) : null),
    apply(id, data, updatedAt) {
      if (!isId(id)) return
      const title = str(data.title, 500) ?? 'Sem título'
      const author = str(data.author, 300)
      const pages = int(data.pageCount, 0, 1_000_000)
      const offCloud = typeof data.keepOffCloud === 'boolean' ? (data.keepOffCloud ? 1 : 0) : null
      if (exists('books', id)) {
        run('UPDATE books SET title = ?, author = COALESCE(?, author), page_count = COALESCE(page_count, ?), keep_off_cloud = COALESCE(?, keep_off_cloud) WHERE id = ?', title, author, pages, offCloud, id)
        return
      }
      // Sem MD5 o livro não tem identidade; com o MD5 de outro livro daqui, seria o mesmo arquivo.
      const md5 = typeof data.md5 === 'string' && MD5.test(data.md5) ? data.md5 : null
      if (!md5 || otherRow('SELECT id FROM books WHERE fingerprint = ?', md5, id) !== id) return
      const format = typeof data.format === 'string' && BOOK_FORMATS.has(data.format) ? data.format : 'pdf'
      run(
        "INSERT INTO books (id, fingerprint, title, author, format, file_uri, size, page_count, added_at, keep_off_cloud) VALUES (?, ?, ?, ?, ?, '', ?, ?, ?, ?)",
        id, md5, title, author, format, int(data.sizeBytes, 0, 2 ** 40) ?? 0, pages, when(data.addedAt) ?? updatedAt, offCloud ?? 0,
      )
    },
    remove: () => {},
  },

  position: {
    seed: seedFrom('SELECT book_id AS localId, updated_at AS changedAt FROM positions'),
    localId: data => String(data.bookId),
    read(id) {
      const p = first('SELECT p.*, b.fingerprint, b.deleted_at, b.file_uri FROM positions p JOIN books b ON b.id = p.book_id WHERE b.id = ?', id)
      if (!p || p.deleted_at || !p.file_uri || !MD5.test(String(p.fingerprint))) return null
      return { bookId: id, page: p.page, locator: p.locator, progress: p.progress, platform }
    },
    apply(id, data, updatedAt) {
      if (!isId(id) || !exists('books', id)) return
      const at = page(data.page)
      // O Windows manda só a página, que no PDF é também o ponto de abertura.
      const locator = str(data.locator, 2000) ?? (at === null ? null : String(at))
      run(
        `INSERT INTO positions (book_id, locator, progress, page, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(book_id) DO UPDATE SET locator = excluded.locator, progress = excluded.progress, page = excluded.page, updated_at = excluded.updated_at`,
        id, locator, Math.max(0, Math.min(1, num(data.progress) ?? 0)), at, updatedAt,
      )
      // "Continue lendo" abre no livro lido por último, em qualquer aparelho.
      run('UPDATE books SET last_opened_at = MAX(COALESCE(last_opened_at, 0), ?) WHERE id = ?', updatedAt, id)
    },
    remove: () => {},
  },

  word: {
    seed: seedFrom('SELECT id AS localId, created_at AS changedAt FROM vocabulary'),
    read(id) {
      const w = first('SELECT * FROM vocabulary WHERE id = ?', id)
      return w ? { term: w.term, lang: 'en', ipa: w.ipa, translation: w.translation, status: w.status, lookupCount: w.lookup_count, createdAt: w.created_at } : null
    },
    match: data => {
      const term = str(data.term, 200)
      return term ? (first<{ id: string }>('SELECT id FROM vocabulary WHERE term = ?', term)?.id ?? null) : null
    },
    apply(id, data, updatedAt) {
      if (!isId(id)) return
      const status = data.status === 'learning' || data.status === 'known' ? data.status : 'new'
      const total = int(data.lookupCount, 0, 1_000_000) ?? 0
      const ipa = str(data.ipa, 200)
      const translation = str(data.translation, 1000)
      if (exists('vocabulary', id)) {
        run(
          `UPDATE vocabulary SET ipa = COALESCE(?, ipa), translation = COALESCE(?, translation), status = ?, other_lookups = MAX(0, ? - lookup_count) WHERE id = ?`,
          ipa, translation, status, total, id,
        )
        return
      }
      const term = str(data.term, 200)
      if (!term || otherRow('SELECT id FROM vocabulary WHERE term = ?', term, id) !== id) return
      run(
        'INSERT INTO vocabulary (id, term, ipa, translation, status, lookup_count, other_lookups, created_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)',
        id, term, ipa, translation, status, total, when(data.createdAt) ?? updatedAt,
      )
    },
    remove: id => run('DELETE FROM vocabulary WHERE id = ?', id),
  },

  word_occurrence: {
    seed: seedFrom('SELECT id AS localId, created_at AS changedAt FROM occurrences'),
    read(id) {
      const o = first('SELECT * FROM occurrences WHERE id = ?', id)
      return o ? { wordId: o.vocab_id, bookId: o.book_id, page: o.page, locator: o.locator, sentence: text(o.sentence)?.slice(0, 1000) ?? null, createdAt: o.created_at } : null
    },
    apply(id, data, updatedAt) {
      if (!isId(id) || !isId(data.wordId) || exists('occurrences', id) || !exists('vocabulary', data.wordId)) return
      run(
        'INSERT INTO occurrences (id, vocab_id, book_id, page, sentence, locator, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        id, data.wordId, isId(data.bookId) ? data.bookId : null, page(data.page), str(data.sentence, 1000), str(data.locator, 2000), when(data.createdAt) ?? updatedAt,
      )
    },
    remove: id => run('DELETE FROM occurrences WHERE id = ?', id),
  },

  highlight: {
    seed: seedFrom('SELECT id AS localId, updated_at AS changedAt FROM highlights'),
    read(id) {
      const h = first('SELECT h.*, b.fingerprint FROM highlights h JOIN books b ON b.id = h.book_id WHERE h.id = ?', id)
      if (!h) return null
      if (!MD5.test(String(h.fingerprint))) return 'later'
      return { bookId: h.book_id, page: h.page, locator: h.locator, text: h.text, note: h.note, color: h.color, createdAt: h.created_at }
    },
    apply(id, data, updatedAt) {
      const quote = str(data.text, 5000)
      if (!isId(id) || !quote || !isId(data.bookId) || !exists('books', data.bookId)) return
      const at = page(data.page)
      run(
        `INSERT INTO highlights (id, book_id, page, locator, text, note, color, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET text = excluded.text, note = excluded.note, locator = COALESCE(excluded.locator, locator),
           color = excluded.color, updated_at = excluded.updated_at`,
        id, data.bookId, at, str(data.locator, 2000), quote, str(data.note, 5000), highlightColor(data.color), when(data.createdAt) ?? updatedAt, updatedAt,
      )
    },
    remove: id => run('DELETE FROM highlights WHERE id = ?', id),
  },

  reading_day: {
    // Digital e papel ficam na mesma tabela. O fim do dia serve de data: a contagem só cresce.
    seed: () => all<{ day: string; book: string }>('SELECT day, book_id AS book FROM reading_days').map(r => ({ localId: `${r.day}|${r.book}`, changedAt: Date.parse(`${r.day}T23:59:59`) || 1 })),
    read(key) {
      const [day, book] = key.split('|')
      const r = first<{ seconds: number; pages: number }>('SELECT seconds, pages FROM reading_days WHERE day = ? AND book_id = ?', day, book)
      return r ? { day, bookId: book, seconds: Math.min(86_400, r.seconds), pages: Math.min(100_000, r.pages) } : null
    },
    apply(id, data) {
      const day = typeof data.day === 'string' && DAY.test(data.day) ? data.day : null
      if (!isId(id) || !isId(data.bookId) || !day) return
      run(
        `INSERT INTO remote_reading_days (id, book_id, day, seconds, pages) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET book_id = excluded.book_id, seconds = excluded.seconds, pages = excluded.pages`,
        id, data.bookId, day, int(data.seconds, 0, 86_400) ?? 0, int(data.pages, 0, 100_000) ?? 0,
      )
    },
    remove: id => run('DELETE FROM remote_reading_days WHERE id = ?', id),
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
        finishedAt: b.finished_at,
      }
    },
    apply(id, data, updatedAt) {
      if (!isId(id)) return
      const status = data.status === 'want' || data.status === 'done' ? data.status : 'reading'
      const color = COVER_COLORS.find(c => c === data.coverColor) ?? 'sage'
      // A foto da capa é de cada aparelho: não vem e não é trocada.
      run(
        `INSERT INTO paper_books (id, title, author, page_count, current_page, status, cover_color, genre, isbn, rating, added_at, started_at, finished_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET title = excluded.title, author = excluded.author, page_count = excluded.page_count,
           current_page = excluded.current_page, status = excluded.status, cover_color = excluded.cover_color, genre = excluded.genre,
           isbn = excluded.isbn, rating = excluded.rating, started_at = excluded.started_at, finished_at = excluded.finished_at,
           updated_at = excluded.updated_at, deleted_at = NULL`,
        id, str(data.title, 500) ?? 'Sem título', str(data.author, 300), page(data.pageCount), page(data.currentPage), status, color,
        str(data.genre, 40), str(data.isbn, 20), int(data.rating, 1, 5), when(data.addedAt) ?? updatedAt, when(data.startedAt), when(data.finishedAt), updatedAt,
      )
    },
    remove: id => run('UPDATE paper_books SET deleted_at = ? WHERE id = ?', Date.now(), id),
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
        endPage: s.end_page,
      }
    },
    apply(id, data, updatedAt) {
      if (!isId(id) || !isId(data.bookId) || exists('reading_sessions', id) || !exists('paper_books', data.bookId)) return
      const startedAt = when(data.startedAt) ?? updatedAt
      run(
        `INSERT INTO reading_sessions (id, book_id, mode, started_at, ended_at, read_seconds, rest_seconds, blocks_done, start_page, end_page)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id, data.bookId, data.mode === 'pomodoro' ? 'pomodoro' : 'free', startedAt, Math.max(startedAt, when(data.endedAt) ?? updatedAt),
        int(data.readSeconds, 0, 10 * 86_400) ?? 0, int(data.restSeconds, 0, 10 * 86_400) ?? 0, int(data.blocksDone, 0, 10_000) ?? 0,
        page(data.startPage), page(data.endPage),
      )
    },
    remove: id => run('DELETE FROM reading_sessions WHERE id = ?', id),
  },

  paper_note: {
    seed: seedFrom('SELECT id AS localId, updated_at AS changedAt FROM book_notes'),
    read(id) {
      const n = first('SELECT * FROM book_notes WHERE id = ?', id)
      return n ? { bookId: n.book_id, page: n.page, text: n.text, createdAt: n.created_at } : null
    },
    apply(id, data, updatedAt) {
      const body = str(data.text, 5000)
      if (!isId(id) || !body || !isId(data.bookId) || !exists('paper_books', data.bookId)) return
      run(
        `INSERT INTO book_notes (id, book_id, page, text, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET page = excluded.page, text = excluded.text, updated_at = excluded.updated_at`,
        id, data.bookId, page(data.page), body, when(data.createdAt) ?? updatedAt, updatedAt,
      )
    },
    remove: id => run('DELETE FROM book_notes WHERE id = ?', id),
  },

  setting: {
    // Data antiga de propósito: a meta que já está na conta vence a deste aparelho.
    seed: () => savedGoals().map(localId => ({ localId, changedAt: 1 })),
    localId: data => String(data.key),
    read: key => (isGoal(key) ? { key, value: key === 'daily_goal' ? settings.dailyGoalMinutes() : settings.yearlyGoalBooks() } : null),
    apply(key, data) {
      // applySyncedGoal prende cada meta na faixa da tela.
      const value = num(data.value)
      if (isGoal(key) && value !== null) applySyncedGoal(key, value)
    },
    remove: () => {},
  },
})

const TOPICS: Partial<Record<SyncCollection, Topic[]>> = {
  book: ['books'],
  position: ['books', 'paper', 'stats'],
  word: ['vocab', 'stats'],
  word_occurrence: ['vocab'],
  highlight: ['highlights'],
  reading_day: ['stats'],
  paper_book: ['paper', 'stats'],
  reading_session: ['paper', 'stats'],
  paper_note: ['paper'],
}

// ---------- Ciclo ----------

let running: Promise<void> | null = null
let lastRun = 0
let lastSeq = 0
let failures = 0

/** Quem quer saber que chegou leitura de outro aparelho (o leitor aberto). */
const listeners = new Set<(changed: Set<SyncCollection>) => void>()
export function onSync(listener: (changed: Set<SyncCollection>) => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function currentAccount(): string | null {
  const { account, termsAccepted } = accountState()
  return account && termsAccepted && settings.syncReading() ? account.id : null
}

const newestSeq = (): number => first<{ seq: number | null }>('SELECT MAX(seq) AS seq FROM sync_outbox')?.seq ?? 0

export function syncNow(): Promise<void> {
  running ??= cycle().finally(() => (running = null))
  return running
}

async function cycle(): Promise<void> {
  const accountId = currentAccount()
  if (!accountId) return
  lastRun = Date.now()
  const active = () => currentAccount() === accountId
  try {
    const token = await accessToken()
    if (!token || !active()) return
    await syncTerms(token)
    bindAccount({ db: syncDb, collections }, accountId)
    lastSeq = newestSeq()
    let pages = 0
    const changed = await runSync({
      db: syncDb,
      collections,
      uuid: randomUUID,
      active,
      push: async changes => request<PushResponse>('POST', '/v1/sync/push', { token: await freshToken(), timeout: TIMEOUT, body: { ...device(), changes } }),
      pull: async since => {
        if (++pages > MAX_PULL_PAGES) throw new Error('sincronização longa demais')
        return sanePage(await request<unknown>('GET', `/v1/sync/pull?since=${since}`, { token: await freshToken(), timeout: TIMEOUT }), since)
      },
      needsReset: e => e instanceof ApiError && e.status === 410,
    })
    failures = 0
    if (!changed.size) return
    notify(...new Set([...changed].flatMap(c => TOPICS[c] ?? [])))
    for (const l of listeners) l(changed)
  } catch (err) {
    // Sincronizar nunca atrapalha a leitura: o que falta vai na próxima vez.
    failures++
    if (__DEV__) console.warn('[sincronização]', err)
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

export function setSyncReading(on: boolean): void {
  settings.setSyncReading(on)
  if (on) void syncNow()
}

/** Sincroniza enquanto o app está aberto, e ao sair e voltar para ele. Devolve como desligar. */
export function initSync(): () => void {
  void syncNow()
  const timer = setInterval(() => {
    if (AppState.currentState !== 'background') tick()
  }, TICK)
  const stopAccount = onAccountChange(() => void syncNow())
  const appState = AppState.addEventListener('change', next => {
    // Ao sair: a última página lida já vai. Ao voltar: a leitura feita no computador já aparece.
    if (next === 'background' || (next === 'active' && Date.now() - lastRun > 5000)) void syncNow()
  })
  return () => {
    clearInterval(timer)
    stopAccount()
    appState.remove()
  }
}
