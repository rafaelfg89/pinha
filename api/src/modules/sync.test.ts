/**
 * Sincronização: as regras de conflito do documento, uma por teste, e os
 * dois casos que corrompem biblioteca se errarem — dois aparelhos offline
 * criando a mesma palavra, e o relógio adiantado vencendo tudo para sempre.
 */

import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, describe, it } from 'node:test'
import { and, eq } from 'drizzle-orm'
import { closeConnection, db } from '../db/client.ts'
import { blob, cloudFile, syncState } from '../db/schema.ts'
import { DomainError } from '../lib/http.ts'
import { cleanupAccounts, makeAccount } from '../test/helpers.ts'
import { pull, push, type IncomingChange } from './sync.ts'

let accountId: string
const PHONE = 'phone-device-0001'
const PC = 'pc-device-00000001'
const t0 = Date.now() - 60_000

const word = (id: string, term: string, lookupCount: number, updatedAt: number, extra: object = {}): IncomingChange => ({
  collection: 'word',
  id,
  updatedAt,
  data: { term, lang: 'en', status: 'new', lookupCount, ...extra },
})

describe('sync', () => {
  before(async () => {
    accountId = await makeAccount()
  })
  after(cleanupAccounts)

  it('push e pull: o que um aparelho manda, o outro recebe, em ordem de rev', async () => {
    const bookId = randomUUID()
    const res = await push(db, accountId, PHONE, [
      {
        collection: 'book',
        id: bookId,
        updatedAt: t0,
        data: { md5: 'a'.repeat(32), title: 'Dom Casmurro', format: 'epub', sizeBytes: 1000, addedAt: t0 },
      },
      { collection: 'position', id: randomUUID(), updatedAt: t0, data: { bookId, page: 10, progress: 0.1, platform: 'android' } },
    ])
    assert.equal(res.applied.length, 2)
    assert.equal(res.rejected.length, 0)

    const page = await pull(db, accountId, 0)
    assert.deepEqual(page.changes.map((c) => c.collection), ['book', 'position'])
    assert.equal(page.rev, res.rev)
    assert.equal((await pull(db, accountId, page.rev)).changes.length, 0, 'nada novo depois do último rev')
  })

  it('posição: vale a mais recente, e a mais velha volta como `stale`', async () => {
    const bookId = randomUUID()
    const id = randomUUID()
    await push(db, accountId, PC, [{ collection: 'position', id, updatedAt: t0 + 5000, data: { bookId, page: 80, progress: 0.8, platform: 'windows' } }])
    const late = await push(db, accountId, PHONE, [{ collection: 'position', id, updatedAt: t0 + 1000, data: { bookId, page: 20, progress: 0.2 } }])
    assert.equal(late.stale.length, 1)

    const all = await pull(db, accountId, 0)
    const pos = all.changes.find((c) => c.id === id)!
    assert.equal(pos.data.page, 80)
    assert.equal(pos.data.platform, 'windows')
  })

  it('posição do mesmo livro criada em dois aparelhos vira uma só (chave natural)', async () => {
    const bookId = randomUUID()
    const a = randomUUID()
    const b = randomUUID()
    await push(db, accountId, PHONE, [{ collection: 'position', id: a, updatedAt: t0, data: { bookId, page: 5, progress: 0.05 } }])
    const res = await push(db, accountId, PC, [{ collection: 'position', id: b, updatedAt: t0 + 10, data: { bookId, page: 6, progress: 0.06 } }])
    assert.deepEqual(res.remapped, [{ collection: 'position', from: b, to: a }])
  })

  it('palavra: dois aparelhos offline juntam no mesmo registro, e as consultas somam', async () => {
    const phoneId = randomUUID()
    const pcId = randomUUID()
    await push(db, accountId, PHONE, [word(phoneId, 'Serendipity', 3, t0)])
    const res = await push(db, accountId, PC, [word(pcId, 'serendipity', 2, t0 + 100, { translation: 'acaso feliz' })])
    assert.deepEqual(res.remapped, [{ collection: 'word', from: pcId, to: phoneId }])

    // Reenviar o mesmo número não soma de novo: a contagem é por aparelho.
    await push(db, accountId, PHONE, [word(phoneId, 'Serendipity', 3, t0 + 50)])

    const w = (await pull(db, accountId, 0)).changes.find((c) => c.id === phoneId)!
    assert.equal(w.data.lookupCount, 5)
    assert.equal(w.data.translation, 'acaso feliz', 'o campo mais recente venceu')
    assert.equal(w.data.lookupCounts, undefined, 'o detalhe por aparelho não sai para o app')
  })

  it('palavra mais velha ainda soma as consultas, sem desfazer os campos novos', async () => {
    const id = randomUUID()
    await push(db, accountId, PC, [word(id, 'ephemeral', 1, t0 + 9000, { status: 'known' })])
    await push(db, accountId, PHONE, [word(randomUUID(), 'ephemeral', 4, t0, { status: 'new' })])
    const w = (await pull(db, accountId, 0)).changes.find((c) => c.id === id)!
    assert.equal(w.data.lookupCount, 5)
    assert.equal(w.data.status, 'known')
  })

  it('estatística: um registro por aparelho, que só cresce', async () => {
    const bookId = randomUUID()
    const day = '2026-12-19'
    const id = randomUUID()
    await push(db, accountId, PHONE, [{ collection: 'reading_day', id, updatedAt: t0 + 10, data: { day, bookId, seconds: 600, pages: 12 } }])
    // Chegou atrasada uma versão anterior: não pode diminuir.
    await push(db, accountId, PHONE, [{ collection: 'reading_day', id, updatedAt: t0, data: { day, bookId, seconds: 300, pages: 5 } }])
    // O PC tem o próprio registro para o mesmo dia: os totais somam no app.
    await push(db, accountId, PC, [{ collection: 'reading_day', id: randomUUID(), updatedAt: t0, data: { day, bookId, seconds: 120, pages: 2 } }])

    const days = (await pull(db, accountId, 0)).changes.filter((c) => c.collection === 'reading_day' && c.data.bookId === bookId)
    assert.equal(days.length, 2)
    assert.equal(days.find((d) => d.id === id)!.data.seconds, 600)
  })

  it('relógio adiantado não vence para sempre', async () => {
    const id = randomUUID()
    const bookId = randomUUID()
    const future = Date.now() + 365 * 86_400_000
    await push(db, accountId, PHONE, [{ collection: 'bookmark', id, updatedAt: future, data: { bookId, page: 1, label: 'adiantado' } }])
    const row = (await pull(db, accountId, 0)).changes.find((c) => c.id === id)!
    assert.ok(row.updatedAt <= Date.now() + 5 * 60_000 + 1000, 'trazido para perto de agora')

    await new Promise((r) => setTimeout(r, 5))
    const fix = await push(db, accountId, PC, [{ collection: 'bookmark', id, updatedAt: Date.now() + 6 * 60_000, data: { bookId, page: 1, label: 'corrigido' } }])
    assert.equal(fix.applied.length, 1)
  })

  it('apagar vira lápide sem conteúdo, e tirar o livro tira o arquivo da nuvem', async () => {
    const bookId = randomUUID()
    const hash = 'b'.repeat(32)
    const sha = 'c'.repeat(64)
    await push(db, accountId, PHONE, [
      { collection: 'book', id: bookId, updatedAt: t0, data: { md5: hash, title: 'Some', format: 'pdf', sizeBytes: 10, addedAt: t0 } },
    ])
    await db.insert(blob).values({ sha256: sha, sizeBytes: 10, storageKey: sha }).onConflictDoNothing()
    await db.insert(cloudFile).values({ accountId, md5: hash, sha256: sha, sizeBytes: 10, format: 'pdf' })

    await push(db, accountId, PC, [{ collection: 'book', id: bookId, updatedAt: t0 + 1, deletedAt: t0 + 1 }])

    const tomb = (await pull(db, accountId, 0)).changes.find((c) => c.id === bookId)!
    assert.ok(tomb.deletedAt)
    assert.deepEqual(tomb.data, {})
    const files = await db.select().from(cloudFile).where(and(eq(cloudFile.accountId, accountId), eq(cloudFile.md5, hash)))
    assert.equal(files.length, 0)
  })

  it('registro inválido é recusado sozinho, sem derrubar o lote', async () => {
    const res = await push(db, accountId, PHONE, [
      { collection: 'highlight', id: randomUUID(), updatedAt: t0, data: { bookId: 'não-é-uuid', text: 'x' } },
      { collection: 'setting', id: randomUUID(), updatedAt: t0, data: { key: 'reader.theme', value: 'sepia' } },
    ])
    assert.equal(res.rejected.length, 1)
    assert.equal(res.rejected[0]!.code, 'INVALID_DATA')
    assert.equal(res.applied.length, 1)
  })

  it('cursor anterior às lápides apagadas pede ressincronização (410)', async () => {
    await db.update(syncState).set({ floorRev: 9999 }).where(eq(syncState.accountId, accountId))
    await assert.rejects(pull(db, accountId, 3), (e: unknown) => e instanceof DomainError && e.code === 'SYNC_RESET_REQUIRED')
    // Começar do zero continua valendo.
    assert.ok((await pull(db, accountId, 0)).changes.length > 0)
  })

  it('a paginação não pula nem repete', async () => {
    const other = await makeAccount()
    await push(
      db,
      other,
      PHONE,
      Array.from({ length: 25 }, (_, i) => ({
        collection: 'setting' as const,
        id: randomUUID(),
        updatedAt: t0,
        data: { key: `k${i}`, value: i },
      })),
    )
    const seen: string[] = []
    let since = 0
    for (;;) {
      const page = await pull(db, other, since, 10)
      seen.push(...page.changes.map((c) => c.id))
      since = page.rev
      if (!page.hasMore) break
    }
    assert.equal(seen.length, 25)
    assert.equal(new Set(seen).size, 25)
  })
})

after(closeConnection)
