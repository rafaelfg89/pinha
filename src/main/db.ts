import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { randomBytes } from 'node:crypto'
import { SYNC_SCHEMA, syncTrigger } from '@shared/syncEngine'

let db: DatabaseSync | null = null

/**
 * Cada item é uma migração. Nunca edite uma já publicada: adicione outra no fim.
 * Toda tabela de dados do usuário tem updated_at (e deleted_at quando faz sentido)
 * para a sincronização (services/sync.ts).
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE documents (
    id TEXT PRIMARY KEY,
    fingerprint TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    author TEXT,
    title_source TEXT NOT NULL DEFAULT 'file',
    file_path TEXT NOT NULL,
    page_count INTEGER,
    cover TEXT,
    added_at INTEGER NOT NULL,
    last_opened_at INTEGER,
    indexed_at INTEGER,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
  );
  CREATE TABLE reading_positions (
    document_id TEXT PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
    page INTEGER NOT NULL,
    top REAL,
    left REAL,
    scale TEXT,
    max_page INTEGER NOT NULL DEFAULT 1,
    device_id TEXT,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE reading_days (
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    day TEXT NOT NULL,
    seconds INTEGER NOT NULL DEFAULT 0,
    pages INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (document_id, day)
  );
  CREATE TABLE bookmarks (
    id TEXT PRIMARY KEY,
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    page INTEGER NOT NULL,
    label TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE (document_id, page)
  );
  CREATE TABLE highlights (
    id TEXT PRIMARY KEY,
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    page INTEGER NOT NULL,
    text TEXT NOT NULL,
    note TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE vocabulary (
    id TEXT PRIMARY KEY,
    term TEXT NOT NULL UNIQUE,
    lang TEXT NOT NULL DEFAULT 'en',
    ipa TEXT,
    translation TEXT,
    entry TEXT,
    status TEXT NOT NULL DEFAULT 'new',
    lookup_count INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE vocabulary_occurrences (
    id TEXT PRIMARY KEY,
    vocabulary_id TEXT NOT NULL REFERENCES vocabulary(id) ON DELETE CASCADE,
    document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
    page INTEGER,
    sentence TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX idx_occ_vocab ON vocabulary_occurrences(vocabulary_id);
  CREATE TABLE dictionary_cache (
    key TEXT PRIMARY KEY,
    payload TEXT NOT NULL,
    fetched_at INTEGER NOT NULL
  );
  CREATE VIRTUAL TABLE doc_text USING fts5(
    document_id UNINDEXED,
    page UNINDEXED,
    text,
    tokenize = 'porter unicode61'
  );
  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  // 2: leitura no papel (mesmo modelo do app mobile). Livros de papel, sessões cronometradas
  // (livre ou pomodoro), notas e o tempo por dia, que soma com o digital nas metas e estatísticas.
  `
  CREATE TABLE paper_books (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    author TEXT,
    page_count INTEGER,
    current_page INTEGER,
    status TEXT NOT NULL DEFAULT 'reading',
    cover_color TEXT NOT NULL DEFAULT 'sage',
    cover_file TEXT,
    rating INTEGER,
    added_at INTEGER NOT NULL,
    started_at INTEGER,
    finished_at INTEGER,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
  );
  CREATE TABLE reading_sessions (
    id TEXT PRIMARY KEY,
    book_id TEXT NOT NULL REFERENCES paper_books(id) ON DELETE CASCADE,
    mode TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    ended_at INTEGER NOT NULL,
    read_seconds INTEGER NOT NULL DEFAULT 0,
    rest_seconds INTEGER NOT NULL DEFAULT 0,
    blocks_done INTEGER NOT NULL DEFAULT 0,
    start_page INTEGER,
    end_page INTEGER,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX reading_sessions_book ON reading_sessions(book_id, started_at);
  CREATE TABLE book_notes (
    id TEXT PRIMARY KEY,
    book_id TEXT NOT NULL REFERENCES paper_books(id) ON DELETE CASCADE,
    page INTEGER,
    text TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX book_notes_book ON book_notes(book_id, created_at);
  CREATE TABLE paper_reading_days (
    book_id TEXT NOT NULL REFERENCES paper_books(id) ON DELETE CASCADE,
    day TEXT NOT NULL,
    seconds INTEGER NOT NULL DEFAULT 0,
    pages INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (book_id, day)
  );
  `,
  // 3: fila do que será enviado ao servidor (só com conta, termos aceitos e o grupo ligado).
  `
  CREATE TABLE event_queue (
    id TEXT PRIMARY KEY,
    ts INTEGER NOT NULL,
    sharing_group TEXT NOT NULL,
    name TEXT NOT NULL,
    props TEXT NOT NULL
  );
  CREATE INDEX event_queue_ts ON event_queue(ts);
  `,
  // 4: gênero e ISBN do livro de papel (preenchidos pela busca no Open Library, ou à mão).
  `
  ALTER TABLE paper_books ADD COLUMN genre TEXT;
  ALTER TABLE paper_books ADD COLUMN isbn TEXT;
  `,
  // 5: sincronização dos dados de leitura (services/sync.ts). O MD5 é a identidade do livro entre
  // aparelhos; livro com `file_path` vazio só existe em outro aparelho.
  `
  ALTER TABLE documents ADD COLUMN md5 TEXT;
  ALTER TABLE documents ADD COLUMN size INTEGER;
  CREATE INDEX documents_md5 ON documents(md5);
  ALTER TABLE vocabulary ADD COLUMN other_lookups INTEGER NOT NULL DEFAULT 0;
  ${SYNC_SCHEMA}
  CREATE VIEW all_reading_days AS
    SELECT document_id AS book_id, day, seconds, pages FROM reading_days
    UNION ALL SELECT book_id, day, seconds, pages FROM paper_reading_days
    UNION ALL SELECT book_id, day, seconds, pages FROM remote_reading_days;
  ` +
    [
      syncTrigger('book', 'documents', 'INSERT'),
      syncTrigger('book', 'documents', 'UPDATE OF title, author, page_count, md5, deleted_at, file_path'),
      syncTrigger('position', 'reading_positions', 'INSERT', { id: 'NEW.document_id', changedAt: 'NEW.updated_at' }),
      // Abrir o livro regrava a mesma página: não é leitura nova e não pode vencer a de outro aparelho.
      syncTrigger('position', 'reading_positions', 'UPDATE OF page', { id: 'NEW.document_id', changedAt: 'NEW.updated_at', when: 'NEW.page <> OLD.page' }),
      syncTrigger('reading_day', 'reading_days', 'INSERT', { id: "NEW.day || '|' || NEW.document_id" }),
      syncTrigger('reading_day', 'reading_days', 'UPDATE', { id: "NEW.day || '|' || NEW.document_id" }),
      syncTrigger('reading_day', 'paper_reading_days', 'INSERT', { id: "NEW.day || '|' || NEW.book_id" }),
      syncTrigger('reading_day', 'paper_reading_days', 'UPDATE', { id: "NEW.day || '|' || NEW.book_id" }),
      syncTrigger('bookmark', 'bookmarks', 'INSERT'),
      syncTrigger('bookmark', 'bookmarks', 'UPDATE'),
      syncTrigger('bookmark', 'bookmarks', 'DELETE'),
      syncTrigger('highlight', 'highlights', 'INSERT'),
      syncTrigger('highlight', 'highlights', 'UPDATE'),
      syncTrigger('highlight', 'highlights', 'DELETE'),
      syncTrigger('word', 'vocabulary', 'INSERT'),
      syncTrigger('word', 'vocabulary', 'UPDATE OF ipa, translation, status, lookup_count'),
      syncTrigger('word', 'vocabulary', 'DELETE'),
      syncTrigger('word_occurrence', 'vocabulary_occurrences', 'INSERT'),
      syncTrigger('word_occurrence', 'vocabulary_occurrences', 'DELETE'),
      syncTrigger('paper_book', 'paper_books', 'INSERT'),
      syncTrigger('paper_book', 'paper_books', 'UPDATE', { deletedAt: 'NEW.deleted_at' }),
      syncTrigger('reading_session', 'reading_sessions', 'INSERT'),
      syncTrigger('paper_note', 'book_notes', 'INSERT'),
      syncTrigger('paper_note', 'book_notes', 'UPDATE'),
      syncTrigger('paper_note', 'book_notes', 'DELETE')
    ].join(''),
  // 6: Pinha Cloud (services/cloud.ts). O livro que a pessoa tirou da nuvem não volta a subir sozinho, em
  // nenhum aparelho: a marca viaja no registro do livro, e o gatilho passa a olhar para ela também.
  `
  ALTER TABLE documents ADD COLUMN keep_off_cloud INTEGER NOT NULL DEFAULT 0;
  DROP TRIGGER IF EXISTS sync_documents_update;
  ` + syncTrigger('book', 'documents', 'UPDATE OF title, author, page_count, md5, deleted_at, file_path, keep_off_cloud'),
  // 7: marcação de texto. O trecho ganha a cor e o ponto exato na página. A busca recomeça do zero
  // para trazer também a cor do que já tinha chegado de outro aparelho.
  `
  ALTER TABLE highlights ADD COLUMN locator TEXT;
  ALTER TABLE highlights ADD COLUMN color TEXT NOT NULL DEFAULT 'yellow';
  UPDATE sync_state SET cursor = 0;
  `
]

export function openDb(): DatabaseSync {
  const dir = app.getPath('userData')
  mkdirSync(dir, { recursive: true })
  db = new DatabaseSync(join(dir, 'pinha.db'))
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;')
  migrate(db)
  return db
}

export function getDb(): DatabaseSync {
  if (!db) throw new Error('Banco não inicializado')
  return db
}

export function closeDb(): void {
  db?.close()
  db = null
}

function migrate(d: DatabaseSync): void {
  const row = d.prepare('PRAGMA user_version').get() as { user_version: number }
  for (let v = row.user_version; v < MIGRATIONS.length; v++) {
    d.exec('BEGIN')
    try {
      d.exec(MIGRATIONS[v])
      d.exec(`PRAGMA user_version = ${v + 1}`)
      d.exec('COMMIT')
    } catch (err) {
      d.exec('ROLLBACK')
      throw err
    }
  }
}

export function tx<T>(fn: () => T): T {
  const d = getDb()
  d.exec('BEGIN')
  try {
    const out = fn()
    d.exec('COMMIT')
    return out
  } catch (err) {
    d.exec('ROLLBACK')
    throw err
  }
}

/** UUIDv7: ordenável pelo tempo, bom para sincronização. */
export function uuidv7(): string {
  const b = randomBytes(16)
  const ts = BigInt(Date.now())
  for (let i = 0; i < 6; i++) b[i] = Number((ts >> BigInt(8 * (5 - i))) & 0xffn)
  b[6] = (b[6] & 0x0f) | 0x70
  b[8] = (b[8] & 0x3f) | 0x80
  const h = b.toString('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

/** Data local no formato YYYY-MM-DD. */
export function localDay(d = new Date()): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}
