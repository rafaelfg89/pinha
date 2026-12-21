/**
 * Motor da sincronização dos dados de leitura (contrato em api/README.md › Sincronização).
 *
 * Este arquivo é IGUAL em src/shared/syncEngine.ts e mobile/src/data/syncEngine.ts: mudou um,
 * copie para o outro (test:sync confere). Cada app só ensina a ler e gravar os seus registros.
 *
 * Gatilhos do SQLite anotam em `sync_outbox` tudo o que muda. Um ciclo envia o que está anotado e
 * depois busca o que mudou nos outros aparelhos. O app nunca espera por isso: lê e grava no banco
 * local, com ou sem internet.
 *
 * O mesmo livro ou palavra pode nascer em dois aparelhos com ids diferentes. O servidor escolhe um,
 * e `sync_links` guarda a tradução. O id local nunca muda, porque uma tela aberta pode estar usando.
 */

export type SyncCollection =
  | 'book'
  | 'paper_book'
  | 'word'
  | 'position'
  | 'bookmark'
  | 'highlight'
  | 'word_occurrence'
  | 'reading_session'
  | 'paper_note'
  | 'reading_day'
  | 'setting'

/** Quem é apontado vem antes de quem aponta. */
const ORDER: SyncCollection[] = [
  'book',
  'paper_book',
  'word',
  'position',
  'bookmark',
  'highlight',
  'word_occurrence',
  'reading_session',
  'paper_note',
  'reading_day',
  'setting',
]

type Value = string | number | null
export type SyncData = Record<string, unknown>

export interface SyncDb {
  all<T>(sql: string, ...params: Value[]): T[]
  run(sql: string, ...params: Value[]): void
  transaction<T>(fn: () => T): T
}

export interface LocalCollection {
  /** O que já existe no aparelho, para o primeiro envio. */
  seed(): { localId: string; changedAt: number }[]
  /** O registro como o servidor espera. Null: não existe ou não se envia. 'later': ainda não está pronto. */
  read(localId: string): SyncData | 'later' | null
  /** Registro local equivalente a um que nasceu em outro aparelho. */
  match?(data: SyncData): string | null
  /** Para registros sem id próprio: a chave local, tirada dos dados. */
  localId?(data: SyncData): string
  apply(localId: string, data: SyncData, updatedAt: number): void
  remove(localId: string): void
}

export type LocalCollections = Partial<Record<SyncCollection, LocalCollection>>

export interface OutgoingChange {
  collection: SyncCollection
  id: string
  updatedAt: number
  deletedAt?: number
  data?: SyncData
}
export interface IncomingChange {
  collection: SyncCollection
  id: string
  rev: number
  updatedAt: number
  deletedAt: number | null
  data: SyncData
}
export interface PushResponse {
  rev: number
  remapped: { collection: SyncCollection; from: string; to: string }[]
}
export interface PullResponse {
  changes: IncomingChange[]
  rev: number
  hasMore: boolean
}

export interface SyncHost {
  db: SyncDb
  collections: LocalCollections
  uuid(): string
  push(changes: OutgoingChange[]): Promise<PushResponse>
  pull(since: number): Promise<PullResponse>
  /** O erro diz que este aparelho ficou tempo demais parado e precisa buscar tudo de novo? */
  needsReset(error: unknown): boolean
  /** Ainda é a mesma conta, com a sincronização ligada? */
  active(): boolean
}

// ---------- Banco ----------

export const SYNC_SCHEMA = `
  CREATE TABLE sync_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    account_id TEXT,
    cursor INTEGER NOT NULL DEFAULT 0,
    applying INTEGER NOT NULL DEFAULT 0
  );
  INSERT INTO sync_state (id) VALUES (1);
  CREATE TABLE sync_outbox (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    collection TEXT NOT NULL,
    local_id TEXT NOT NULL,
    changed_at INTEGER NOT NULL,
    deleted_at INTEGER,
    UNIQUE (collection, local_id)
  );
  CREATE TABLE sync_links (
    collection TEXT NOT NULL,
    local_id TEXT NOT NULL,
    remote_id TEXT NOT NULL,
    PRIMARY KEY (collection, local_id)
  );
  CREATE INDEX sync_links_remote ON sync_links(collection, remote_id);
  CREATE TABLE remote_reading_days (
    id TEXT PRIMARY KEY,
    book_id TEXT NOT NULL,
    day TEXT NOT NULL,
    seconds INTEGER NOT NULL DEFAULT 0,
    pages INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX remote_reading_days_day ON remote_reading_days(day);
`

const NOW = "CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)"

/**
 * Gatilho que anota a mudança de uma tabela. Apagar e inserir, em vez de INSERT OR REPLACE, é de
 * propósito: dentro de um gatilho vale a regra de conflito do comando de fora, e um INSERT OR IGNORE
 * do app perderia a anotação. Faz parte das migrações: não mude o que ele gera.
 */
export function syncTrigger(
  collection: SyncCollection,
  table: string,
  event: string,
  options: { id?: string; when?: string; changedAt?: string; deletedAt?: string } = {},
): string {
  const deleting = event === 'DELETE'
  const row = deleting ? 'OLD' : 'NEW'
  const id = options.id ?? `${row}.id`
  const name = `sync_${table}_${event.split(' ')[0].toLowerCase()}`
  return `
  CREATE TRIGGER ${name} AFTER ${event} ON ${table}
  WHEN (SELECT applying FROM sync_state) = 0${options.when ? ` AND (${options.when})` : ''}
  BEGIN
    DELETE FROM sync_outbox WHERE collection = '${collection}' AND local_id = ${id};
    INSERT INTO sync_outbox (collection, local_id, changed_at, deleted_at)
    VALUES ('${collection}', ${id}, ${options.changedAt ?? NOW}, ${options.deletedAt ?? (deleting ? NOW : 'NULL')});
  END;`
}

/** Anota uma mudança que não passa por gatilho (ajustes). */
export function markChanged(db: SyncDb, collection: SyncCollection, localId: string, changedAt = Date.now()): void {
  db.run('DELETE FROM sync_outbox WHERE collection = ? AND local_id = ?', collection, localId)
  db.run('INSERT INTO sync_outbox (collection, local_id, changed_at) VALUES (?, ?, ?)', collection, localId, changedAt)
}

/** Grava sem acionar os gatilhos: o que chegou do servidor não volta para ele. */
export function applyQuietly<T>(db: SyncDb, fn: () => T): T {
  return db.transaction(() => {
    db.run('UPDATE sync_state SET applying = 1')
    const result = fn()
    db.run('UPDATE sync_state SET applying = 0')
    return result
  })
}

// ---------- Ids ----------

export function remoteId(db: SyncDb, collection: SyncCollection, localId: string): string {
  return db.all<{ id: string }>('SELECT remote_id AS id FROM sync_links WHERE collection = ? AND local_id = ?', collection, localId)[0]?.id ?? localId
}

export function localId(db: SyncDb, collection: SyncCollection, id: string): string {
  return db.all<{ id: string }>('SELECT local_id AS id FROM sync_links WHERE collection = ? AND remote_id = ?', collection, id)[0]?.id ?? id
}

export function setLink(db: SyncDb, collection: SyncCollection, local: string, remote: string): void {
  db.run('DELETE FROM sync_links WHERE collection = ? AND (local_id = ? OR remote_id = ?)', collection, local, remote)
  if (local !== remote) db.run('INSERT INTO sync_links (collection, local_id, remote_id) VALUES (?, ?, ?)', collection, local, remote)
}

/** `bookId` e `wordId` são os únicos campos que apontam para outro registro. */
function translate(db: SyncDb, data: SyncData, to: typeof remoteId): SyncData {
  const out = { ...data }
  if (typeof out.bookId === 'string') out.bookId = to(db, 'book', out.bookId)
  if (typeof out.wordId === 'string') out.wordId = to(db, 'word', out.wordId)
  return out
}

// ---------- Conta ----------

/** Conta nova neste aparelho: tudo o que ele já tem entra na fila, e a busca recomeça do zero. */
export function bindAccount({ db, collections }: Pick<SyncHost, 'db' | 'collections'>, accountId: string): void {
  if (db.all<{ id: string | null }>('SELECT account_id AS id FROM sync_state')[0]?.id === accountId) return
  db.transaction(() => {
    for (const table of ['sync_outbox', 'sync_links', 'remote_reading_days']) db.run(`DELETE FROM ${table}`)
    for (const collection of ORDER) {
      for (const { localId, changedAt } of collections[collection]?.seed() ?? []) markChanged(db, collection, localId, changedAt)
    }
    db.run('UPDATE sync_state SET account_id = ?, cursor = 0', accountId)
  })
}

// ---------- Ciclo ----------

const MAX_BATCH = 200
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** Envia e busca. Devolve as coleções que mudaram neste aparelho. */
export async function runSync(host: SyncHost): Promise<Set<SyncCollection>> {
  await sendChanges(host)
  return host.active() ? receiveChanges(host) : new Set()
}

interface OutboxRow {
  seq: number
  collection: SyncCollection
  local_id: string
  changed_at: number
  deleted_at: number | null
}

async function sendChanges(host: SyncHost): Promise<void> {
  const { db, collections } = host
  const queue = db.all<OutboxRow>('SELECT * FROM sync_outbox ORDER BY seq')
  queue.sort((a, b) => ORDER.indexOf(a.collection) - ORDER.indexOf(b.collection))

  let position = 0
  while (position < queue.length && host.active()) {
    const rows: OutboxRow[] = []
    const changes: OutgoingChange[] = []
    // O lote é montado só agora: o anterior pode ter trocado o id de um livro ou palavra.
    db.transaction(() => {
      while (position < queue.length && changes.length < MAX_BATCH) {
        const row = queue[position++]
        const change = buildChange(host, row)
        if (change === 'later') continue
        rows.push(row)
        if (change) changes.push(change)
      }
    })
    const response = changes.length ? await host.push(changes) : null
    db.transaction(() => {
      for (const { collection, from, to } of response?.remapped ?? []) setLink(db, collection, localId(db, collection, from), to)
      // Quem mudou de novo durante o envio ganhou outro `seq` e continua na fila.
      for (const { seq } of rows) db.run('DELETE FROM sync_outbox WHERE seq = ?', seq)
    })
  }

  function buildChange({ db, uuid }: SyncHost, row: OutboxRow): OutgoingChange | 'later' | null {
    const { collection, local_id: local, changed_at: updatedAt } = row
    if (row.deleted_at !== null) return { collection, id: remoteId(db, collection, local), updatedAt, deletedAt: row.deleted_at }
    const data = collections[collection]?.read(local)
    if (!data) return null
    if (data === 'later') return data
    let id = remoteId(db, collection, local)
    if (!UUID.test(id)) setLink(db, collection, local, (id = uuid()))
    return { collection, id, updatedAt, data: translate(db, data, remoteId) }
  }
}

async function receiveChanges(host: SyncHost): Promise<Set<SyncCollection>> {
  const { db, collections } = host
  let cursor = db.all<{ cursor: number }>('SELECT cursor FROM sync_state')[0]?.cursor ?? 0
  const incoming: IncomingChange[] = []
  for (;;) {
    let page: PullResponse
    try {
      page = await host.pull(cursor)
    } catch (error) {
      if (!cursor || !host.needsReset(error)) throw error
      cursor = 0
      incoming.length = 0
      continue
    }
    incoming.push(...page.changes)
    cursor = page.rev
    if (!page.hasMore) break
  }

  const changed = new Set<SyncCollection>()
  // Saiu da conta enquanto esperava: o que chegou não é mais deste aparelho.
  if (!host.active()) return changed
  // Um livro renomeado ontem chega depois da posição de hoje: a ordem das coleções resolve.
  incoming.sort((a, b) => ORDER.indexOf(a.collection) - ORDER.indexOf(b.collection) || a.rev - b.rev)
  applyQuietly(db, () => {
    for (const change of incoming) if (receive(change)) changed.add(change.collection)
    db.run('UPDATE sync_state SET cursor = ?', cursor)
  })
  return changed

  function receive(change: IncomingChange): boolean {
    const { collection, id, updatedAt } = change
    const target = collections[collection]
    if (!target) return false
    const data = translate(db, change.data, localId)
    let local = localId(db, collection, id)

    if (collection === 'reading_day') {
      // O tempo deste aparelho já está em reading_days: aqui entra só o dos outros.
      if (local !== id) return false
    } else if (!change.deletedAt) {
      if (target.localId) local = target.localId(data)
      else if (local === id) {
        const twin = target.match?.(data)
        if (twin && twin !== id) setLink(db, collection, (local = twin), id)
      }
    }

    const pending = db.all<{ changed_at: number }>('SELECT changed_at FROM sync_outbox WHERE collection = ? AND local_id = ?', collection, local)[0]
    if (pending && pending.changed_at >= updatedAt) return false // a deste aparelho é mais nova e vai no próximo envio
    if (change.deletedAt) target.remove(local)
    else target.apply(local, data, updatedAt)
    db.run('DELETE FROM sync_outbox WHERE collection = ? AND local_id = ?', collection, local)
    return true
  }
}

// ---------- Campos que chegam ----------

/** Leitura defensiva do que veio do servidor: tipo errado vira null. */
export const text = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)
export const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
