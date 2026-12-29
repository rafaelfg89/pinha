import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite'
import { SYNC_SCHEMA, syncTrigger } from './syncEngine'

// Banco local do app (mesmo modelo do desktop, simplificado). Migrações por
// PRAGMA user_version. O que sai do aparelho passa pela fila event_queue (telemetry.ts) ou
// pela sincronização da conta (sync.ts).
let db: SQLiteDatabase | null = null

const MIGRATIONS: string[] = [
  `CREATE TABLE books (
     id TEXT PRIMARY KEY,
     fingerprint TEXT NOT NULL UNIQUE,
     title TEXT NOT NULL,
     author TEXT,
     format TEXT NOT NULL,
     file_uri TEXT NOT NULL,
     size INTEGER NOT NULL DEFAULT 0,
     page_count INTEGER,
     added_at INTEGER NOT NULL,
     last_opened_at INTEGER
   );
   CREATE TABLE positions (
     book_id TEXT PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
     locator TEXT,
     progress REAL NOT NULL DEFAULT 0,
     page INTEGER,
     updated_at INTEGER NOT NULL
   );
   CREATE TABLE reading_days (
     day TEXT NOT NULL,
     book_id TEXT NOT NULL,
     seconds INTEGER NOT NULL DEFAULT 0,
     pages INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (day, book_id)
   );
   CREATE TABLE vocabulary (
     id TEXT PRIMARY KEY,
     term TEXT NOT NULL UNIQUE,
     ipa TEXT,
     translation TEXT,
     status TEXT NOT NULL DEFAULT 'new',
     lookup_count INTEGER NOT NULL DEFAULT 0,
     created_at INTEGER NOT NULL
   );
   CREATE TABLE occurrences (
     id TEXT PRIMARY KEY,
     vocab_id TEXT NOT NULL REFERENCES vocabulary(id) ON DELETE CASCADE,
     book_id TEXT,
     page INTEGER,
     sentence TEXT,
     created_at INTEGER NOT NULL
   );`,
  // 2: cache do dicionário e da tradução (o leitor consulta offline o que já viu)
  `CREATE TABLE dictionary_cache (
     key TEXT PRIMARY KEY,
     payload TEXT NOT NULL,
     fetched_at INTEGER NOT NULL
   );
   CREATE INDEX occurrences_vocab ON occurrences(vocab_id);`,
  // 3: livro já indexado para a busca de "outros contextos"; verbete completo na palavra salva (como no desktop)
  `ALTER TABLE books ADD COLUMN indexed_at INTEGER;
   ALTER TABLE vocabulary ADD COLUMN entry TEXT;
   ALTER TABLE occurrences ADD COLUMN locator TEXT;
   ALTER TABLE books ADD COLUMN deleted_at INTEGER;`,
  // 4: livros de papel, sessões cronometradas (livre ou pomodoro) e notas.
  // O tempo lido também entra em reading_days, então metas, sequência e
  // estatísticas contam a leitura no papel junto com a digital.
  `CREATE TABLE paper_books (
     id TEXT PRIMARY KEY,
     title TEXT NOT NULL,
     author TEXT,
     page_count INTEGER,
     current_page INTEGER,
     status TEXT NOT NULL DEFAULT 'reading',
     cover_color TEXT NOT NULL DEFAULT 'sage',
     cover_uri TEXT,
     rating INTEGER,
     added_at INTEGER NOT NULL,
     started_at INTEGER,
     finished_at INTEGER,
     updated_at INTEGER NOT NULL,
     deleted_at INTEGER
   );
   CREATE TABLE reading_sessions (
     id TEXT PRIMARY KEY,
     book_id TEXT NOT NULL,
     mode TEXT NOT NULL,
     started_at INTEGER NOT NULL,
     ended_at INTEGER NOT NULL,
     read_seconds INTEGER NOT NULL DEFAULT 0,
     rest_seconds INTEGER NOT NULL DEFAULT 0,
     blocks_done INTEGER NOT NULL DEFAULT 0,
     start_page INTEGER,
     end_page INTEGER
   );
   CREATE INDEX reading_sessions_book ON reading_sessions(book_id, started_at);
   CREATE TABLE book_notes (
     id TEXT PRIMARY KEY,
     book_id TEXT NOT NULL,
     page INTEGER,
     text TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL
   );
   CREATE INDEX book_notes_book ON book_notes(book_id, created_at);`,
  // 5: fila do que a pessoa compartilha, até o envio (telemetry.ts)
  `CREATE TABLE event_queue (
     id TEXT PRIMARY KEY,
     ts INTEGER NOT NULL,
     sharing_group TEXT NOT NULL,
     name TEXT NOT NULL,
     props TEXT NOT NULL
   );`,
  // 6: gênero e ISBN do livro de papel (a busca preenche; a pessoa pode corrigir)
  `ALTER TABLE paper_books ADD COLUMN genre TEXT;
   ALTER TABLE paper_books ADD COLUMN isbn TEXT;`,
  // 7: sincronização dos dados de leitura (sync.ts). Livro com `file_uri` vazio só existe
  // em outro aparelho; o tempo lido nos outros soma pela visão all_reading_days.
  `ALTER TABLE vocabulary ADD COLUMN other_lookups INTEGER NOT NULL DEFAULT 0;
   ${SYNC_SCHEMA}
   CREATE VIEW all_reading_days AS
     SELECT book_id, day, seconds, pages FROM reading_days
     UNION ALL SELECT book_id, day, seconds, pages FROM remote_reading_days;` +
    [
      syncTrigger('book', 'books', 'INSERT'),
      syncTrigger('book', 'books', 'UPDATE OF title, author, page_count, deleted_at, file_uri'),
      syncTrigger('position', 'positions', 'INSERT', { id: 'NEW.book_id', changedAt: 'NEW.updated_at' }),
      // Abrir o livro regrava o mesmo ponto: não é leitura nova e não pode vencer a de outro aparelho.
      syncTrigger('position', 'positions', 'UPDATE', {
        id: 'NEW.book_id',
        changedAt: 'NEW.updated_at',
        when: 'NEW.page IS NOT OLD.page OR (NEW.page IS NULL AND NEW.locator IS NOT OLD.locator)',
      }),
      syncTrigger('reading_day', 'reading_days', 'INSERT', { id: "NEW.day || '|' || NEW.book_id" }),
      syncTrigger('reading_day', 'reading_days', 'UPDATE', { id: "NEW.day || '|' || NEW.book_id" }),
      syncTrigger('word', 'vocabulary', 'INSERT'),
      syncTrigger('word', 'vocabulary', 'UPDATE OF ipa, translation, status, lookup_count'),
      syncTrigger('word', 'vocabulary', 'DELETE'),
      syncTrigger('word_occurrence', 'occurrences', 'INSERT'),
      syncTrigger('word_occurrence', 'occurrences', 'DELETE'),
      syncTrigger('paper_book', 'paper_books', 'INSERT'),
      syncTrigger('paper_book', 'paper_books', 'UPDATE', { deletedAt: 'NEW.deleted_at' }),
      syncTrigger('reading_session', 'reading_sessions', 'INSERT'),
      syncTrigger('paper_note', 'book_notes', 'INSERT'),
      syncTrigger('paper_note', 'book_notes', 'UPDATE'),
      syncTrigger('paper_note', 'book_notes', 'DELETE'),
    ].join(''),
  // 8: Pinha Cloud. Tirado da nuvem fica fora dela em todos os aparelhos (cloud.ts), e isso
  // também sincroniza: o gatilho do livro passa a olhar a coluna nova.
  `ALTER TABLE books ADD COLUMN keep_off_cloud INTEGER NOT NULL DEFAULT 0;
   DROP TRIGGER sync_books_update;` + syncTrigger('book', 'books', 'UPDATE OF title, author, page_count, deleted_at, file_uri, keep_off_cloud'),
  // 9: marcação de texto. A busca recomeça do zero para trazer os trechos que já estavam na
  // conta (o app os ignorava antes de ter onde guardar).
  `CREATE TABLE highlights (
     id TEXT PRIMARY KEY,
     book_id TEXT NOT NULL,
     page INTEGER,
     locator TEXT,
     text TEXT NOT NULL,
     note TEXT,
     color TEXT NOT NULL DEFAULT 'yellow',
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL
   );
   CREATE INDEX highlights_book ON highlights(book_id, created_at);
   UPDATE sync_state SET cursor = 0;` +
    [syncTrigger('highlight', 'highlights', 'INSERT'), syncTrigger('highlight', 'highlights', 'UPDATE'), syncTrigger('highlight', 'highlights', 'DELETE')].join(''),
]

export function getDb(): SQLiteDatabase {
  if (db) return db
  db = openDatabaseSync('pinha.db')
  db.execSync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
  const row = db.getFirstSync<{ user_version: number }>('PRAGMA user_version')
  const current = row?.user_version ?? 0
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.withTransactionSync(() => {
      db!.execSync(MIGRATIONS[v])
      db!.execSync(`PRAGMA user_version = ${v + 1}`)
    })
  }
  ensureTextIndex(db)
  return db
}

let fts: boolean | null = null
/**
 * Índice de texto dos livros (FTS5, o mesmo recurso do desktop). Fica fora das
 * migrações: se o SQLite do aparelho não tiver FTS5, o app segue sem a busca.
 */
function ensureTextIndex(d: SQLiteDatabase): void {
  if (fts !== null) return
  try {
    d.execSync(
      `CREATE VIRTUAL TABLE IF NOT EXISTS doc_text USING fts5(
         book_id UNINDEXED, page UNINDEXED, locator UNINDEXED, label UNINDEXED, text,
         tokenize = 'porter unicode61 remove_diacritics 2')`,
    )
    fts = true
  } catch {
    fts = false
  }
}

export function hasTextIndex(): boolean {
  getDb()
  return fts === true
}

/** Data local no formato AAAA-MM-DD (as estatísticas contam pelo dia do aparelho). */
export function localDay(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
