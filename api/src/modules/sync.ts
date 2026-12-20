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

import { and, asc, eq, gt, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { Database, Transaction } from '../db/client.ts'
import { cloudFile, syncItem, syncState } from '../db/schema.ts'
import { DomainError, errors } from '../lib/http.ts'

const MAX_FUTURE_SKEW_MS = 5 * 60_000
/** Lápides ficam seis meses. Quem ficou mais que isso sem sincronizar recomeça. */
export const TOMBSTONE_TTL_DAYS = 180
const MAX_RECORD_BYTES = 16 * 1024
export const MAX_PUSH = 500
export const MAX_PULL = 1000

// ================================================================== formatos

const uuid = z.string().uuid()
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
  }),
  position: z.object({
    bookId: uuid,
    page,
    locator,
    progress: z.number().min(0).max(1),
    /** De onde veio, para "Continuar da pág. X, lida no PC". */
    platform: z.enum(['ios', 'android', 'windows', 'web']).optional(),
  }),
  bookmark: z.object({ bookId: uuid, page, locator, label: z.string().max(200).nullish() }),
  highlight: z.object({
    bookId: uuid,
    page,
    locator,
    text: z.string().min(1).max(5000),
    note: z.string().max(5000).nullish(),
    color: z.enum(['yellow', 'green', 'blue', 'pink', 'purple']).optional(),
  }),
  word: z.object({
    term: z.string().trim().min(1).max(200),
    lang: z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/),
    ipa: z.string().max(200).nullish(),
    translation: z.string().max(1000).nullish(),
    status: z.enum(['new', 'learning', 'known']),
    /** Quantas vezes **este aparelho** consultou. O servidor soma os aparelhos. */
    lookupCount: z.number().int().min(0).max(1_000_000),
  }),
  word_occurrence: z.object({
    wordId: uuid,
    bookId: uuid.nullish(),
    page,
    sentence: z.string().max(1000).nullish(),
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
  data: z.record(z.unknown()).optional(),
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

// ===================================================================== push

/** Incrementa o relógio da conta com a linha travada: as escritas da conta ficam em fila. */
async function nextRev(tx: Transaction, accountId: string): Promise<number> {
  await tx.insert(syncState).values({ accountId }).onConflictDoNothing()
  const [row] = await tx
    .update(syncState)
    .set({ rev: sql`${syncState.rev} + 1` })
    .where(eq(syncState.accountId, accountId))
    .returning({ rev: syncState.rev })
  return row!.rev
}

/** As contagens por aparelho da palavra: idempotente, reenviar não soma duas vezes. */
function mergeWord(existing: Data | null, incoming: Data, deviceId: string, incomingWins: boolean): Data {
  const counts = { ...((existing?.lookupCounts as Record<string, number>) ?? {}) }
  counts[deviceId] = Math.max(counts[deviceId] ?? 0, Number(incoming.lookupCount ?? 0))
  const { lookupCount: _ignored, ...fields } = incoming
  const base = incomingWins || !existing ? fields : existing
  return { ...base, lookupCounts: counts }
}

export async function push(
  db: Database,
  accountId: string,
  deviceId: string,
  changes: IncomingChange[],
): Promise<PushResult> {
  if (changes.length > MAX_PUSH) {
    throw errors.invalid('SYNC_BATCH_TOO_LARGE', `No máximo ${MAX_PUSH} mudanças por envio`)
  }

  // Livros primeiro: a troca de id de um livro precisa valer para a posição
  // e os marcadores que vêm no mesmo lote apontando para ele.
  const ordered = [...changes].sort((a, b) => Number(b.collection === 'book') - Number(a.collection === 'book'))

  return db.transaction(async (tx) => {
    const result: PushResult = { rev: 0, applied: [], remapped: [], stale: [], rejected: [] }
    const bookRemap = new Map<string, string>()
    const now = Date.now()

    for (const change of ordered) {
      const deleting = change.deletedAt !== null && change.deletedAt !== undefined
      let data: Data = {}

      if (!deleting) {
        const parsed = SCHEMAS[change.collection].safeParse(change.data ?? {})
        if (!parsed.success) {
          result.rejected.push({ collection: change.collection, id: change.id, code: 'INVALID_DATA' })
          continue
        }
        data = parsed.data as Data
        if (typeof data.bookId === 'string' && bookRemap.has(data.bookId)) {
          data.bookId = bookRemap.get(data.bookId)
        }
        if (Buffer.byteLength(JSON.stringify(data)) > MAX_RECORD_BYTES) {
          result.rejected.push({ collection: change.collection, id: change.id, code: 'RECORD_TOO_LARGE' })
          continue
        }
      }

      const updatedAt = new Date(Math.min(change.updatedAt, now + MAX_FUTURE_SKEW_MS))

      let [existing] = await tx
        .select()
        .from(syncItem)
        .where(
          and(eq(syncItem.accountId, accountId), eq(syncItem.collection, change.collection), eq(syncItem.id, change.id)),
        )
        .limit(1)
        .for('update')

      const key = deleting ? (existing?.naturalKey ?? null) : naturalKey(change.collection, data, deviceId)
      if (!existing && key) {
        ;[existing] = await tx
          .select()
          .from(syncItem)
          .where(
            and(
              eq(syncItem.accountId, accountId),
              eq(syncItem.collection, change.collection),
              eq(syncItem.naturalKey, key),
            ),
          )
          .limit(1)
          .for('update')
        if (existing) {
          result.remapped.push({ collection: change.collection, from: change.id, to: existing.id })
          if (change.collection === 'book') bookRemap.set(change.id, existing.id)
        }
      }

      if (deleting && !existing) {
        // Apagar o que o servidor nunca viu: nada a fazer, e não é erro.
        continue
      }

      const incomingWins = !existing || updatedAt.getTime() > existing.clientUpdatedAt.getTime()

      // Palavra e estatística juntam contadores mesmo quando o resto do
      // registro perde — desde que o registro do servidor não seja lápide.
      const live = existing && !existing.deletedAt ? existing : null
      const canMerge =
        !deleting && live !== null && (change.collection === 'word' || change.collection === 'reading_day')

      if (!incomingWins && !canMerge) {
        result.stale.push({ collection: change.collection, id: existing!.id })
        continue
      }

      let nextData: Data
      if (deleting) {
        // A lápide não guarda o conteúdo: apagar é apagar.
        nextData = {}
      } else if (change.collection === 'word') {
        nextData = mergeWord(live ? (live.data as Data) : null, data, deviceId, incomingWins)
      } else if (change.collection === 'reading_day' && live) {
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

      const rev = await nextRev(tx, accountId)
      const targetId = existing?.id ?? change.id

      if (deleting && change.collection === 'book' && existing) {
        // Tirar o livro da biblioteca sincronizada tira o arquivo da nuvem e
        // devolve a cota. A coleta apaga os bytes depois.
        const md5 = (existing.data as Data).md5
        if (typeof md5 === 'string') {
          await tx.delete(cloudFile).where(and(eq(cloudFile.accountId, accountId), eq(cloudFile.md5, md5)))
        }
      }

      const values = {
        rev,
        data: nextData,
        naturalKey: key,
        clientUpdatedAt: incomingWins ? updatedAt : existing!.clientUpdatedAt,
        deletedAt: deleting && incomingWins ? new Date(change.deletedAt!) : incomingWins ? null : existing!.deletedAt,
        deviceId,
        serverUpdatedAt: new Date(),
      }

      if (existing) {
        await tx
          .update(syncItem)
          .set(values)
          .where(
            and(eq(syncItem.accountId, accountId), eq(syncItem.collection, change.collection), eq(syncItem.id, targetId)),
          )
      } else {
        await tx.insert(syncItem).values({ accountId, collection: change.collection, id: targetId, ...values })
      }

      result.applied.push({ collection: change.collection, id: targetId, rev })
      result.rev = rev
    }

    if (result.rev === 0) {
      const [state] = await tx.select({ rev: syncState.rev }).from(syncState).where(eq(syncState.accountId, accountId))
      result.rev = state?.rev ?? 0
    }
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
