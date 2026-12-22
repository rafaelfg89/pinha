/**
 * Analytics: a lista fechada é o que impede nome de arquivo, trecho e palavra
 * consultada de chegarem ao banco. Os testes tentam passar exatamente isso.
 * Livros e hábitos, que têm regras próprias: `modules/readingData.test.ts`.
 */

import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, describe, it } from 'node:test'
import { and, eq, sql } from 'drizzle-orm'
import { closeConnection, db } from '../db/client.ts'
import { analyticsConsent, analyticsRejection, dailyMetrics, events, identities } from '../db/schema.ts'
import { cleanupAccounts, makeAccount } from '../test/helpers.ts'
import { emitServerEvent, forgetInstallation, ingest, recordConsent, type Batch } from './ingest.ts'

const batch = (anonId: string | undefined, evs: Batch['events']): Batch => ({
  anonId,
  platform: 'android',
  appVersion: '1.0.0',
  schemaVersion: 1,
  events: evs,
})

const ev = (name: string, props: Record<string, unknown> = {}, ts = Date.now()) => ({ eventId: randomUUID(), name, ts, props })

async function rejectionCount(reason: string) {
  const [row] = await db
    .select({ n: sql<number>`coalesce(sum(${analyticsRejection.count}), 0)::int` })
    .from(analyticsRejection)
    .where(and(eq(analyticsRejection.reason, reason), sql`${analyticsRejection.day} = current_date`))
  return row?.n ?? 0
}

describe('ingestão de eventos', () => {
  after(cleanupAccounts)

  it('evento da lista entra; propriedade fora da lista é descartada antes de gravar', async () => {
    const anon = randomUUID()
    const e = ev('book_opened', { format: 'pdf', source: 'library', resumed: true, progress_bucket: '26-50', title: 'Dom Casmurro', file_name: 'dom.pdf' })
    const result = await ingest(db, batch(anon, [e]))
    assert.equal(result.accepted, 1)

    const [row] = await db.select().from(events).where(eq(events.eventId, e.eventId))
    assert.deepEqual(Object.keys(row!.props as object).sort(), ['format', 'progress_bucket', 'resumed', 'source'])
    assert.ok(!JSON.stringify(row).includes('Casmurro'))
  })

  it('valor fora do formato recusa o evento', async () => {
    const before = await rejectionCount('invalid_props')
    const result = await ingest(db, batch(randomUUID(), [ev('word_looked_up', { kind: 'serendipity', result: 'found', from_cache: false })]))
    assert.equal(result.rejected, 1)
    assert.equal(await rejectionCount('invalid_props'), before + 1)
  })

  it('evento desconhecido é contado, sem o nome nem o conteúdo', async () => {
    const before = await rejectionCount('unknown_event')
    await ingest(db, batch(randomUUID(), [ev('word_text_sent', { word: 'segredo' })]))
    assert.equal(await rejectionCount('unknown_event'), before + 1)
    const leaked = await db.select().from(analyticsRejection).where(eq(analyticsRejection.eventName, 'word_text_sent'))
    assert.equal(leaked.length, 0)
  })

  it('evento só do servidor não pode vir do app', async () => {
    const result = await ingest(db, batch(randomUUID(), [ev('sync_completed', { changes: 1, conflicts: 0, duration_ms: 5 })]))
    assert.equal(result.rejected, 1)
  })

  it('relógio absurdo é recusado; reenvio do mesmo evento não duplica', async () => {
    const anon = randomUUID()
    const future = await ingest(db, batch(anon, [ev('app_opened', { theme: 'dark' }, Date.now() + 86_400_000)]))
    assert.equal(future.rejected, 1)

    const e = ev('app_opened', { theme: 'dark' })
    await ingest(db, batch(anon, [e]))
    const again = await ingest(db, batch(anon, [e]))
    assert.equal(again.duplicates, 1)
    assert.equal(again.accepted, 0)
  })

  it('quem revoga o consentimento manda só um número, sem identificador', async () => {
    const [before] = await db
      .select({ v: sql<number>`coalesce(sum(${dailyMetrics.value}), 0)::int` })
      .from(dailyMetrics)
      .where(and(eq(dailyMetrics.metric, 'consent_revoked'), sql`${dailyMetrics.day} = current_date`))
    const result = await ingest(db, batch(undefined, [ev('analytics_consent_set', { granted: false }), ev('app_opened', { theme: 'dark' })]))
    assert.equal(result.accepted, 1)
    assert.equal(result.rejected, 1, 'o resto do lote sem identificador não entra')
    const [after] = await db
      .select({ v: sql<number>`coalesce(sum(${dailyMetrics.value}), 0)::int` })
      .from(dailyMetrics)
      .where(and(eq(dailyMetrics.metric, 'consent_revoked'), sql`${dailyMetrics.day} = current_date`))
    assert.equal(after!.v, before!.v + 1)
  })

  it('o servidor só emite com consentimento registrado da conta', async () => {
    const accountId = await makeAccount()
    const anon = randomUUID()
    await db.insert(identities).values({ anonId: anon, userId: accountId })
    const input = { accountId, platform: 'android' as const, name: 'sync_completed', props: { changes: 3, conflicts: 0, duration_ms: 40 } }

    assert.equal(await emitServerEvent(db, input), false, 'sem registro, vale não')
    await recordConsent(db, accountId, true)
    assert.equal(await emitServerEvent(db, input), true)
    await recordConsent(db, accountId, false)
    assert.equal(await emitServerEvent(db, input), false)
  })

  it('repetir a mesma escolha de consentimento não grava outra linha', async () => {
    const accountId = await makeAccount()
    await Promise.all(Array.from({ length: 5 }, () => recordConsent(db, accountId, true)))
    await recordConsent(db, accountId, true)
    await recordConsent(db, accountId, false)
    await recordConsent(db, accountId, false)
    await recordConsent(db, accountId, true)
    const rows = await db
      .select({ granted: analyticsConsent.granted })
      .from(analyticsConsent)
      .where(eq(analyticsConsent.accountId, accountId))
      .orderBy(analyticsConsent.id)
    assert.deepEqual(rows.map((r) => r.granted), [true, false, true], 'só as mudanças ficam no histórico')
  })

  it('"apagar meus dados de uso" leva os eventos da instalação', async () => {
    const anon = randomUUID()
    await ingest(db, batch(anon, [ev('app_opened', { theme: 'light' }), ev('screen_viewed', { screen: 'library' })]))
    assert.equal(await forgetInstallation(db, anon), 2)
    assert.equal((await db.select().from(events).where(eq(events.anonId, anon))).length, 0)
  })
})

after(closeConnection)
