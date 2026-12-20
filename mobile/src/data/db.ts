import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite'

// Banco local do app (mesmo modelo do desktop, simplificado). Migrações por
// PRAGMA user_version. Tudo fica no aparelho; nada é enviado sem conta.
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
  return db
}

/** Data local no formato AAAA-MM-DD (as estatísticas contam pelo dia do aparelho). */
export function localDay(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
