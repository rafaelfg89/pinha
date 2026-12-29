/**
 * Sincronização offline-first.
 *
 * O app é a fonte enquanto está offline; o servidor é o ponto de encontro. O
 * modelo é o do `docs/CONTA-E-ASSINATURA.md`:
 *
 * - cada registro tem `id` (UUID gerado no aparelho), `updatedAt` e, quando
 *   apagado, `deletedAt` — a lápide viaja como qualquer mudança;
 * - o servidor numera cada escrita com um `rev` **por conta**;
 * - `push` manda o que mudou; `pull` pede o que mudou depois do último `rev`.
 *
 * ## As regras de conflito, por coleção
 *
 * | coleção            | chave natural            | regra                                     |
 * |--------------------|--------------------------|-------------------------------------------|
 * | `book`             | md5                      | último a escrever vence                   |
 * | `position`         | livro                    | a mais recente vence ("lida no PC")       |
 * | `bookmark`         | livro + página/local     | último a escrever vence                   |
 * | `highlight`        | —                        | último a escrever vence                   |
 * | `word`             | idioma + termo           | campos: último vence; consultas: somam    |
 * | `word_occurrence`  | —                        | união (cada ocorrência é um registro)     |
 * | `reading_day`      | aparelho + dia + livro   | um por aparelho; os totais somam          |
 * | `setting`          | chave                    | último a escrever vence                   |
 * | `paper_book`       | —                        | último a escrever vence                   |
 * | `paper_note`       | —                        | último a escrever vence                   |
 * | `reading_session`  | —                        | união (cada sessão é um registro)         |
 *
 * **A chave natural é o que junta dois aparelhos offline.** O celular e o PC
 * salvam "serendipity" sem internet, cada um com seu id. No `push` do segundo,
 * o servidor acha a palavra pela chave, junta no registro existente e devolve
 * `remapped: [{ from, to }]` — o app troca o id local e segue.
 *
 * **O relógio do aparelho decide o "último", mas não pode mentir para o
 * futuro.** Um `updatedAt` mais de cinco minutos à frente do servidor é
 * trazido para agora; senão um celular com o relógio em 2030 venceria todo
 * conflito para sempre.
 */

import { and, asc, count, eq, gt, inArray, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { Database, Transaction } from '../db/client.ts'
import { cloudFile, syncItem, syncState } from '../db/schema.ts'
import { DomainError, errors } from '../lib/http.ts'

const MAX_FUTURE_SKEW_MS = 5 * 60_000
/** Lápides ficam seis meses. Quem ficou mais que isso sem sincronizar recomeça. */
export const TOMBSTONE_TTL_DAYS = 180
/** Teto de um registro, medido **depois** da fusão: é o que fica guardado. */
export const MAX_RECORD_BYTES = 16 * 1024
/** Teto de registros por conta: sobra para décadas de leitura e impede usar a conta como depósito. */
export const MAX_ITEMS = 50_000
/**
 * Teto em bytes dos dados de leitura de uma conta. Só o teto de registros
 * deixava 50.000 × 16 KB, uns 800 MB por conta gratuita. Uma leitora intensa
 * passa de 3 MB em décadas; 20 MB sobra e fecha a porta do depósito.
 */
export const MAX_ACCOUNT_DATA_BYTES = 20 * 1024 * 1024
/**
 * Aparelhos com contagem própria numa palavra. O `deviceId` vem do app, e sem
 * teto cada envio com um id novo crescia o registro. Ficam os que mais
 * consultaram; quem sai volta a contar no próximo envio dele.
 */
export const MAX_WORD_DEVICES = 20
export const MAX_PUSH = 500
export const MAX_PULL = 1000

// ================================================================== formatos

const uuid = z.guid()
const md5 = z.string().regex(/^[a-f0-9]{32}$/)
const epochMs = z.number().int().min(0).max(8_640_000_000_000)
const locator = z.string().max(2000).nullish()
const page = z.number().int().min(0).max(1_000_000).nullish()

const SCHEMAS = {
  book: z.object({
    md5,
    title: z.string().min(1).max(500),
    author: z.string().max(300).nullish(),
    format: z.enum(['pdf', 'epub', 'mobi', 'azw3', 'fb2', 'cbz', 'txt']),
    sizeBytes: z.number().int().min(0).max(2 ** 40),
    pageCount: z.number().int().min(0).max(1_000_000).nullish(),
    addedAt: epochMs,
    lastOpenedAt: epochMs.nullish(),
    /** A pessoa tirou da nuvem: nenhum aparelho manda de novo até ela pedir. */
    keepOffCloud: z.boolean().nullish(),
  }),
  position: z.object({
    bookId: uuid,
    page,
    locator,
    progress: z.number().min(0).max(1),
    /** De onde veio, para "Continuar da pág. X, lida no PC". */
    platform: z.enum(['ios', 'android', 'windows', 'web']).optional(),
  }),
  bookmark: z.object({ bookId: uuid, page, locator, label: z.string().max(200).nullish(), createdAt: epochMs.nullish() }),
  highlight: z.object({
    bookId: uuid,
    page,
    locator,
    text: z.string().min(1).max(5000),
    note: z.string().max(5000).nullish(),
    color: z.enum(['yellow', 'green', 'blue', 'pink', 'purple']).optional(),
    createdAt: epochMs.nullish(),
  }),
  word: z.object({
    term: z.string().trim().min(1).max(200),
    lang: z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/),
    ipa: z.string().max(200).nullish(),
    translation: z.string().max(1000).nullish(),
    status: z.enum(['new', 'learning', 'known']),
    /** Quantas vezes **este aparelho** consultou. O servidor soma os aparelhos. */
    lookupCount: z.number().int().min(0).max(1_000_000),
    createdAt: epochMs.nullish(),
  }),
  word_occurrence: z.object({
    wordId: uuid,
    bookId: uuid.nullish(),
    page,
    locator,
    sentence: z.string().max(1000).nullish(),
    createdAt: epochMs.nullish(),
  }),
  reading_day: z.object({
    day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    bookId: uuid,
    seconds: z.number().int().min(0).max(86_400),
    pages: z.number().int().min(0).max(100_000),
  }),
  setting: z.object({
    key: z.string().regex(/^[a-z][a-z0-9_.]{0,63}$/),
    value: z.union([z.string().max(500), z.number(), z.boolean(), z.null()]),
  }),
  paper_book: z.object({
    title: z.string().min(1).max(500),
    author: z.string().max(300).nullish(),
    pageCount: page,
    currentPage: page,
    status: z.enum(['reading', 'want', 'done']),
    coverColor: z.string().regex(/^[a-z]{1,20}$/),
    genre: z.string().max(40).nullish(),
    isbn: z.string().max(20).nullish(),
    rating: z.number().int().min(1).max(5).nullish(),
    addedAt: epochMs,
    startedAt: epochMs.nullish(),
    finishedAt: epochMs.nullish(),
  }),
  paper_note: z.object({ bookId: uuid, page, text: z.string().min(1).max(5000), createdAt: epochMs }),
  reading_session: z.object({
    bookId: uuid,
    mode: z.enum(['free', 'pomodoro']),
    startedAt: epochMs,
    endedAt: epochMs,
    readSeconds: z.number().int().min(0).max(10 * 86_400),
    restSeconds: z.number().int().min(0).max(10 * 86_400),
    blocksDone: z.number().int().min(0).max(10_000),
    startPage: page,
    endPage: page,
  }),
} as const

export type Collection = keyof typeof SCHEMAS
export const COLLECTIONS = Object.keys(SCHEMAS) as Collection[]

type Data = Record<string, unknown>

function naturalKey(collection: Collection, data: Data, deviceId: string): string | null {
  switch (collection) {
    case 'book':
      return `md5:${data.md5}`
    case 'position':
      return `book:${data.bookId}`
    case 'bookmark':
      return `book:${data.bookId}:${data.page ?? ''}:${data.locator ?? ''}`
    case 'word':
      return `${data.lang}:${String(data.term).toLowerCase()}`
    case 'reading_day':
      return `${deviceId}:${data.day}:${data.bookId}`
    case 'setting':
      return `key:${data.key}`
    default:
      return null
  }
}

export const changeShape = z.object({
  collection: z.enum(COLLECTIONS as [Collection, ...Collection[]]),
  id: uuid,
  updatedAt: epochMs,
  deletedAt: epochMs.nullish(),
  data: z.record(z.string(), z.unknown()).optional(),
})
export type IncomingChange = z.infer<typeof changeShape>

export type PushResult = {
  rev: number
  applied: Array<{ collection: Collection; id: string; rev: number }>
  /** Registros que o servidor juntou num existente: troque `from` por `to`. */
  remapped: Array<{ collection: Collection; from: string; to: string }>
  /** Mais antigos que o que o servidor tem: o `pull` traz a versão vencedora. */
  stale: Array<{ collection: Collection; id: string }>
  rejected: Array<{ collection: string; id: string; code: string }>
}

/** Os tetos da conta. Os testes passam tetos menores para não gerar megabytes. */
export type SyncLimits = { maxItems: number; maxAccountBytes: number }
export const SYNC_LIMITS: SyncLimits = { maxItems: MAX_ITEMS, maxAccountBytes: MAX_ACCOUNT_DATA_BYTES }

const recordBytes = (data: unknown) => Buffer.byteLength(JSON.stringify(data ?? {}))

// ===================================================================== push

/** As contagens por aparelho da palavra: idempotente, reenviar não soma duas vezes. */
function mergeWord(existing: Data | null, incoming: Data, deviceId: string, incomingWins: boolean): Data {
  const counts = { ...((existing?.lookupCounts as Record<string, number>) ?? {}) }
  counts[deviceId] = Math.max(counts[deviceId] ?? 0, Number(incoming.lookupCount ?? 0))
  const { lookupCount: _ignored, ...fields } = incoming
  const base = incomingWins || !existing ? fields : existing
  return { ...base, lookupCounts: capDevices(counts) }
}

/** Fica com os `MAX_WORD_DEVICES` que mais consultaram; o empate sai pelo id, sempre igual. */
function capDevices(counts: Record<string, number>): Record<string, number> {
  const entries = Object.entries(counts)
  if (entries.length <= MAX_WORD_DEVICES) return counts
  entries.sort(([a, x], [b, y]) => y - x || (a < b ? -1 : a > b ? 1 : 0))
  return Object.fromEntries(entries.slice(0, MAX_WORD_DEVICES))
}

type Item = typeof syncItem.$inferSelect

/** Livros e palavras vão antes: os outros registros apontam para eles, e o id pode ser trocado. */
const PARENTS: readonly Collection[] = ['book', 'word']

/**
 * O estado dos registros de um lote, em memória. Cada fase lê do banco de uma
 * vez e, no fim, tudo é gravado de uma vez: com o banco em outra máquina, uma
 * consulta por mudança faria a primeira sincronização levar minutos.
 */
class Batch {
  private byId = new Map<string, Item>()
  private byKey = new Map<string, Item>()
  /** A chave que cada registro tinha no banco, para soltar as que mudaram antes de gravar. */
  private storedKey = new Map<Item, string | null>()
  readonly touched = new Set<Item>()

  static id = (collection: string, id: string) => `${collection}|${id}`

  async load(tx: Transaction, accountId: string, wanted: Array<{ collection: Collection; id: string; key: string | null }>) {
    const filters = []
    for (const collection of new Set(wanted.map((w) => w.collection))) {
      const mine = wanted.filter((w) => w.collection === collection)
      const keys = mine.flatMap((w) => (w.key ? [w.key] : []))
      filters.push(
        and(
          eq(syncItem.collection, collection),
          or(inArray(syncItem.id, mine.map((w) => w.id)), keys.length ? inArray(syncItem.naturalKey, keys) : undefined),
        ),
      )
    }
    if (filters.length === 0) return
    const rows = await tx.select().from(syncItem).where(and(eq(syncItem.accountId, accountId), or(...filters)))
    for (const row of rows) {
      if (this.byId.has(Batch.id(row.collection, row.id))) continue
      this.storedKey.set(row, row.naturalKey)
      this.index(row)
    }
  }

  find(collection: Collection, id: string): Item | undefined {
    return this.byId.get(Batch.id(collection, id))
  }

  findByKey(collection: Collection, key: string): Item | undefined {
    return this.byKey.get(Batch.id(collection, key))
  }

  /** Grava em memória. `previousKey` é a chave antes desta mudança: ela fica livre. */
  save(item: Item, previousKey: string | null) {
    if (previousKey && previousKey !== item.naturalKey) {
      const slot = Batch.id(item.collection, previousKey)
      if (this.byKey.get(slot) === item) this.byKey.delete(slot)
    }
    this.index(item)
    this.touched.add(item)
  }

  /**
   * Os registros já gravados cuja chave muda neste lote. O índice único confere
   * linha a linha durante o upsert: se A vai para a chave que B está soltando,
   * a ordem das linhas derrubaria o lote. Soltando antes, a ordem não importa.
   */
  movedKeys(): Item[] {
    return [...this.touched].filter((item) => {
      const stored = this.storedKey.get(item)
      return stored != null && stored !== item.naturalKey
    })
  }

  private index(item: Item) {
    this.byId.set(Batch.id(item.collection, item.id), item)
    if (item.naturalKey) this.byKey.set(Batch.id(item.collection, item.naturalKey), item)
  }
}

export async function push(
  db: Database,
  accountId: string,
  deviceId: string,
  changes: IncomingChange[],
  limits: SyncLimits = SYNC_LIMITS,
): Promise<PushResult> {
  if (changes.length > MAX_PUSH) {
    throw errors.invalid('SYNC_BATCH_TOO_LARGE', `No máximo ${MAX_PUSH} mudanças por envio`)
  }

  return db.transaction(async (tx) => {
    const result: PushResult = { rev: 0, applied: [], remapped: [], stale: [], rejected: [] }
    const now = Date.now()

    // A linha do relógio fica travada até o fim: as escritas da conta andam em fila.
    await tx.insert(syncState).values({ accountId }).onConflictDoNothing()
    const [state] = await tx.select().from(syncState).where(eq(syncState.accountId, accountId)).for('update')
    const startRev = state!.rev
    let rev = startRev

    const batch = new Batch()
    const remap: Record<'book' | 'word', Map<string, string>> = { book: new Map(), word: new Map() }
    const droppedFiles: string[] = []
    let room: number | null = null
    /** Bytes guardados pela conta, lidos uma vez e só quando algo cresce. */
    let usedBytes: number | null = null

    for (const parents of [true, false]) {
      const parsed: Array<{ change: IncomingChange; deleting: boolean; data: Data; key: string | null }> = []
      for (const change of changes) {
        if (PARENTS.includes(change.collection) !== parents) continue
        const deleting = change.deletedAt !== null && change.deletedAt !== undefined
        let data: Data = {}
        if (!deleting) {
          const checked = SCHEMAS[change.collection].safeParse(change.data ?? {})
          if (!checked.success) {
            result.rejected.push({ collection: change.collection, id: change.id, code: 'INVALID_DATA' })
            continue
          }
          data = checked.data as Data
          // O mesmo lote pode trazer o pai e o filho, e o pai acabou de trocar de id.
          if (typeof data.bookId === 'string') data.bookId = remap.book.get(data.bookId) ?? data.bookId
          if (typeof data.wordId === 'string') data.wordId = remap.word.get(data.wordId) ?? data.wordId
          if (recordBytes(data) > MAX_RECORD_BYTES) {
            result.rejected.push({ collection: change.collection, id: change.id, code: 'RECORD_TOO_LARGE' })
            continue
          }
        }
        parsed.push({ change, deleting, data, key: deleting ? null : naturalKey(change.collection, data, deviceId) })
      }

      await batch.load(tx, accountId, parsed.map((p) => ({ collection: p.change.collection, id: p.change.id, key: p.key })))

      for (const { change, deleting, data, key: newKey } of parsed) {
        const { collection } = change
        const updatedAt = new Date(Math.min(change.updatedAt, now + MAX_FUTURE_SKEW_MS))

        let existing = batch.find(collection, change.id)
        const key = deleting ? (existing?.naturalKey ?? null) : newKey
        if (!existing && key) {
          existing = batch.findByKey(collection, key)
          if (existing) {
            result.remapped.push({ collection, from: change.id, to: existing.id })
            if (collection === 'book' || collection === 'word') remap[collection].set(change.id, existing.id)
          }
        }

        // Apagar o que o servidor nunca viu: nada a fazer, e não é erro.
        if (deleting && !existing) continue

        // O registro achado pelo id vai para uma chave que já é de outro (o
        // marcador movido para uma página que já tem marcador, a palavra
        // corrigida para um termo que já existe). Gravar assim batia no índice
        // único e derrubava o lote inteiro, para sempre. A lápide não guarda
        // nada: só solta a chave. Um registro vivo fica com a chave, e esta
        // mudança volta recusada; o resto do lote segue.
        let freed: Item | null = null
        if (existing && key && key !== existing.naturalKey) {
          const owner = batch.findByKey(collection, key)
          if (owner && owner !== existing) {
            if (!owner.deletedAt) {
              result.rejected.push({ collection, id: change.id, code: 'NATURAL_KEY_TAKEN' })
              continue
            }
            freed = owner
          }
        }

        if (!existing) {
          if (room === null) {
            const [row] = await tx.select({ n: count() }).from(syncItem).where(eq(syncItem.accountId, accountId))
            room = limits.maxItems - row!.n
          }
          if (room <= 0) {
            result.rejected.push({ collection, id: change.id, code: 'TOO_MANY_RECORDS' })
            continue
          }
        }

        const incomingWins = !existing || updatedAt.getTime() > existing.clientUpdatedAt.getTime()

        // Palavra e estatística juntam contadores mesmo quando o resto do
        // registro perde — desde que o registro do servidor não seja lápide.
        const live = existing && !existing.deletedAt ? existing : null
        const canMerge = !deleting && live !== null && (collection === 'word' || collection === 'reading_day')

        if (!incomingWins && !canMerge) {
          result.stale.push({ collection, id: existing!.id })
          continue
        }

        let nextData: Data
        if (deleting) {
          // A lápide não guarda o conteúdo: apagar é apagar.
          nextData = {}
        } else if (collection === 'word') {
          nextData = mergeWord(live ? (live.data as Data) : null, data, deviceId, incomingWins)
        } else if (collection === 'reading_day' && live) {
          // Contador do aparelho: só cresce. A ordem de chegada não importa.
          const old = live.data as Data
          nextData = {
            ...data,
            seconds: Math.max(Number(old.seconds ?? 0), Number(data.seconds)),
            pages: Math.max(Number(old.pages ?? 0), Number(data.pages)),
          }
        } else {
          nextData = data
        }

        // O teto vale para o que fica guardado, depois da fusão, e para a soma
        // da conta. Encolher e apagar passam sempre: é como a pessoa sai do teto.
        const before = existing ? recordBytes(existing.data) : 0
        const after = recordBytes(nextData)
        if (after > before) {
          if (after > MAX_RECORD_BYTES) {
            result.rejected.push({ collection, id: change.id, code: 'RECORD_TOO_LARGE' })
            continue
          }
          if (usedBytes === null) {
            const [row] = await tx
              .select({ n: sql<string>`coalesce(sum(octet_length(${syncItem.data}::text)), 0)` })
              .from(syncItem)
              .where(eq(syncItem.accountId, accountId))
            usedBytes = Number(row!.n)
          }
          if (usedBytes + after - before > limits.maxAccountBytes) {
            result.rejected.push({ collection, id: change.id, code: 'TOO_MUCH_DATA' })
            continue
          }
        }
        if (usedBytes !== null) usedBytes += after - before

        if (!existing) room!--
        if (freed) {
          const tombKey = freed.naturalKey
          freed.naturalKey = null
          batch.save(freed, tombKey)
        }

        // Tirar o livro da biblioteca sincronizada tira o arquivo da nuvem e
        // devolve a cota. A coleta apaga os bytes depois.
        const md5 = deleting && collection === 'book' ? (existing!.data as Data).md5 : null
        if (typeof md5 === 'string') droppedFiles.push(md5)

        rev++
        const item: Item = existing ?? ({ accountId, collection, id: change.id } as Item)
        const previousKey = existing?.naturalKey ?? null
        Object.assign(item, {
          rev,
          data: nextData,
          naturalKey: key,
          clientUpdatedAt: incomingWins ? updatedAt : existing!.clientUpdatedAt,
          deletedAt: deleting ? new Date(change.deletedAt!) : null,
          deviceId,
          serverUpdatedAt: new Date(),
        } satisfies Partial<Item>)
        batch.save(item, previousKey)
        result.applied.push({ collection, id: item.id, rev })
      }
    }

    if (droppedFiles.length) {
      await tx.delete(cloudFile).where(and(eq(cloudFile.accountId, accountId), inArray(cloudFile.md5, droppedFiles)))
    }
    if (batch.touched.size) {
      const moved = batch.movedKeys()
      for (const collection of new Set(moved.map((item) => item.collection))) {
        const ids = moved.filter((item) => item.collection === collection).map((item) => item.id)
        await tx
          .update(syncItem)
          .set({ naturalKey: null })
          .where(and(eq(syncItem.accountId, accountId), eq(syncItem.collection, collection), inArray(syncItem.id, ids)))
      }
      await tx
        .insert(syncItem)
        .values([...batch.touched])
        .onConflictDoUpdate({
          target: [syncItem.accountId, syncItem.collection, syncItem.id],
          set: {
            rev: sql`excluded.rev`,
            data: sql`excluded.data`,
            naturalKey: sql`excluded.natural_key`,
            clientUpdatedAt: sql`excluded.client_updated_at`,
            deletedAt: sql`excluded.deleted_at`,
            deviceId: sql`excluded.device_id`,
            serverUpdatedAt: sql`excluded.server_updated_at`,
          },
        })
      await tx.update(syncState).set({ rev }).where(eq(syncState.accountId, accountId))
    }

    result.rev = rev
    return result
  })
}

// ===================================================================== pull

export type OutgoingChange = {
  collection: Collection
  id: string
  rev: number
  updatedAt: number
  deletedAt: number | null
  data: Data
}

/** O que sai para o app. A palavra mostra o total de consultas de todos os aparelhos. */
function outgoing(row: typeof syncItem.$inferSelect): OutgoingChange {
  let data = row.data as Data
  if (row.collection === 'word' && !row.deletedAt) {
    const counts = (data.lookupCounts as Record<string, number>) ?? {}
    const { lookupCounts: _hidden, ...rest } = data
    data = { ...rest, lookupCount: Object.values(counts).reduce((a, b) => a + b, 0) }
  }
  return {
    collection: row.collection as Collection,
    id: row.id,
    rev: row.rev,
    updatedAt: row.clientUpdatedAt.getTime(),
    deletedAt: row.deletedAt?.getTime() ?? null,
    data,
  }
}

export async function pull(db: Database, accountId: string, since: number, limit = MAX_PULL) {
  const [state] = await db.select().from(syncState).where(eq(syncState.accountId, accountId))

  // Quem parou antes da lápide mais antiga que ainda temos perdeu apagamentos:
  // precisa baixar tudo de novo, ou ressuscitaria o que outro aparelho apagou.
  if (state && since > 0 && since < state.floorRev) {
    throw new DomainError(410, 'SYNC_RESET_REQUIRED', 'Cursor anterior às lápides retidas', {
      userMessage: 'Faz tempo que este aparelho não sincroniza. Vamos baixar sua biblioteca de novo.',
      meta: { floorRev: state.floorRev },
    })
  }

  const rows = await db
    .select()
    .from(syncItem)
    .where(and(eq(syncItem.accountId, accountId), gt(syncItem.rev, since)))
    .orderBy(asc(syncItem.rev))
    .limit(Math.min(limit, MAX_PULL) + 1)

  const page = rows.slice(0, Math.min(limit, MAX_PULL))
  return {
    changes: page.map(outgoing),
    rev: page.at(-1)?.rev ?? Math.max(since, 0),
    hasMore: rows.length > page.length,
  }
}

/**
 * Apaga lápides antigas e sobe o piso de cada conta. Roda no laço diário.
 */
export async function purgeTombstones(db: Database): Promise<number> {
  const purged = await db.execute<{ account_id: string; max_rev: string }>(sql`
    with gone as (
      delete from sync_item
      where deleted_at is not null
        and server_updated_at < now() - make_interval(days => ${TOMBSTONE_TTL_DAYS})
      returning account_id, rev
    ), floors as (
      select account_id, max(rev) as max_rev from gone group by account_id
    )
    update sync_state s set floor_rev = greatest(s.floor_rev, f.max_rev)
    from floors f where s.account_id = f.account_id
    returning s.account_id, f.max_rev
  `)
  return purged.length
}
