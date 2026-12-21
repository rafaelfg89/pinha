/**
 * Livros e hábitos de leitura: o dado mais pessoal que o analytics guarda.
 *
 * Os testes conferem as promessas que o app faz a quem aceita os termos: só
 * entra com conta e consentimento, sai inteiro na exportação, some inteiro na
 * exclusão, e o backoffice nunca mostra que livro uma pessoa lê.
 */

import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, describe, it } from 'node:test'
import { and, eq, sql } from 'drizzle-orm'
import { cleanText, forgetInstallation, ingest, recordConsent, type Batch } from '../analytics/ingest.ts'
import { rollupDay } from '../analytics/retention.ts'
import { closeConnection, db } from '../db/client.ts'
import { analyticsRejection, events, termsAcceptance } from '../db/schema.ts'
import { cleanupAccounts, makeAccount } from '../test/helpers.ts'
import { acceptTerms, deleteAccount, exportAccount, publicAccount } from './account.ts'
import { MIN_GROUP, reading, userDetail } from './metrics.ts'

const bookProps = (over: Record<string, unknown> = {}) => ({
  title: 'Dom Casmurro',
  author: 'Machado de Assis',
  medium: 'paper',
  status: 'reading',
  pages: 256,
  progress: 25,
  minutes: 90,
  ...over,
})

const profileProps = (over: Record<string, unknown> = {}) => ({
  books_total: 8,
  books_reading: 2,
  books_finished: 3,
  books_finished_year: 3,
  active_days_30: 12,
  minutes_30: 360,
  avg_minutes_active_day: 30,
  streak: 4,
  daily_goal_minutes: 30,
  ...over,
})

const ev = (name: string, props: Record<string, unknown>, ts = Date.now()) => ({ eventId: randomUUID(), name, ts, props })
const batch = (evs: Batch['events'], anonId = randomUUID()): Batch => ({
  anonId,
  platform: 'windows',
  appVersion: '0.1.0',
  schemaVersion: 2,
  events: evs,
})

const accounts: string[] = []

/** Uma conta que aceitou os termos e compartilha. */
async function sharingAccount(): Promise<string> {
  const id = await makeAccount()
  accounts.push(id)
  await acceptTerms(db, id, '2026-12-21')
  await recordConsent(db, id, true)
  return id
}

/** `events` não tem chave estrangeira: sem isto, cada rodada deixaria leitores de mentira nos números. */
async function cleanup() {
  for (const id of accounts.splice(0)) await db.delete(events).where(eq(events.userId, id))
  await cleanupAccounts()
}

const stored = (eventId: string) => db.select().from(events).where(eq(events.eventId, eventId))

describe('livros e hábitos: o que entra', () => {
  after(cleanup)

  it('com conta e consentimento, o livro entra só com os campos da lista', async () => {
    const userId = await sharingAccount()
    const e = ev('book_reading_updated', bookProps({ file_name: 'dom.pdf', note: 'segredo' }))
    assert.equal((await ingest(db, batch([e]), { userId })).accepted, 1)
    const [row] = await stored(e.eventId)
    assert.deepEqual(row!.props, bookProps())
    assert.equal(row!.userId, userId)
  })

  it('sem conta, sem consentimento ou com ele retirado, nada entra', async () => {
    const title = `Livro ${randomUUID()}`
    const evs = () => [ev('book_reading_updated', bookProps({ title })), ev('reading_profile_updated', profileProps())]
    const neverAsked = await makeAccount()
    const withdrew = await sharingAccount()
    await recordConsent(db, withdrew, false)

    assert.equal((await ingest(db, batch(evs()))).rejected, 2, 'sem sessão')
    assert.equal((await ingest(db, batch(evs()), { userId: neverAsked })).rejected, 2, 'sem registro')
    assert.equal((await ingest(db, batch(evs()), { userId: withdrew })).rejected, 2, 'retirado')

    const leaked = await db.select().from(events).where(sql`${events.props}->>'title' = ${title}`)
    assert.equal(leaked.length, 0)
    const [counted] = await db
      .select({ n: sql<number>`sum(${analyticsRejection.count})::int` })
      .from(analyticsRejection)
      .where(and(eq(analyticsRejection.reason, 'no_consent'), eq(analyticsRejection.eventName, 'book_reading_updated')))
    assert.ok(counted!.n >= 3)
  })

  it('a recusa de um evento não derruba os outros do lote', async () => {
    const result = await ingest(db, batch([ev('book_reading_updated', bookProps()), ev('screen_viewed', { screen: 'home' })]))
    assert.deepEqual([result.accepted, result.rejected], [1, 1])
  })

  it('lote na versão 1 continua entrando', async () => {
    const v1 = { ...batch([ev('app_opened', { theme: 'dark' })]), schemaVersion: 1 }
    assert.equal((await ingest(db, v1)).accepted, 1)
  })

  it('texto longo é cortado, sujo é limpo, vazio recusa; autor pode faltar', async () => {
    const userId = await sharingAccount()
    const long = ev('book_reading_updated', bookProps({ title: 'á'.repeat(500), author: null }))
    // Byte nulo e meio emoji: o jsonb do Postgres recusaria a linha.
    const dirty = ev('book_reading_updated', bookProps({ title: '  O\u0000 cortiço \n \ud83d ', author: '   ' }))
    const result = await ingest(
      db,
      batch([long, dirty, ev('book_reading_updated', bookProps({ title: ' \u0007 ' })), ev('book_reading_updated', bookProps({ title: 42 }))]),
      { userId },
    )
    assert.deepEqual([result.accepted, result.rejected], [2, 2])
    const [longRow] = await stored(long.eventId)
    assert.equal((longRow!.props as { title: string }).title, 'á'.repeat(200))
    assert.ok(!('author' in (longRow!.props as object)))
    const [dirtyRow] = await stored(dirty.eventId)
    assert.equal((dirtyRow!.props as { title: string }).title, 'O cortiço')
    assert.ok(!('author' in (dirtyRow!.props as object)))
  })

  it('o corte não parte um caractere ao meio', () => {
    assert.equal(cleanText('ab😀', 3), 'ab😀')
    assert.equal(cleanText('ab😀c', 3), 'ab😀')
  })
})

describe('livros e hábitos: exportar, apagar e excluir', () => {
  after(cleanup)

  it('a exportação traz os livros, os hábitos e o aceite dos termos', async () => {
    const userId = await sharingAccount()
    await ingest(db, batch([ev('book_reading_updated', bookProps()), ev('reading_profile_updated', profileProps())]), { userId })
    const data = await exportAccount(db, userId)
    assert.deepEqual(data.usageEvents.map((e) => e.name).sort(), ['book_reading_updated', 'reading_profile_updated'])
    assert.ok(JSON.stringify(data.usageEvents).includes('Dom Casmurro'))
    assert.equal(data.termsAccepted[0]!.version, '2026-12-21')
  })

  it('"apagar o que já foi enviado" leva os livros daquele aparelho e só dele', async () => {
    const userId = await sharingAccount()
    const [here, there] = [randomUUID(), randomUUID()]
    await ingest(db, batch([ev('book_reading_updated', bookProps())], here), { userId })
    await ingest(db, batch([ev('book_reading_updated', bookProps())], there), { userId })
    assert.equal(await forgetInstallation(db, here), 1)
    assert.equal((await db.select().from(events).where(eq(events.userId, userId))).length, 1)
  })

  it('excluir a conta apaga livros, hábitos e aceite, mesmo sem instalação ligada', async () => {
    const userId = await sharingAccount()
    await ingest(db, batch([ev('book_reading_updated', bookProps()), ev('reading_profile_updated', profileProps())]), { userId })
    const report = await deleteAccount(db, userId, 'app')
    assert.equal(report.events, 2)
    assert.equal((await db.select().from(events).where(eq(events.userId, userId))).length, 0)
    assert.equal((await db.select().from(termsAcceptance).where(eq(termsAcceptance.accountId, userId))).length, 0)
    // O access token ainda vive uns minutos: a conta que não existe não grava mais livro.
    assert.equal((await ingest(db, batch([ev('book_reading_updated', bookProps())]), { userId })).rejected, 1)
  })
})

describe('aceite dos termos', () => {
  after(cleanup)

  it('a conta devolve a versão mais nova aceita, e repetir não muda a data', async () => {
    const id = await makeAccount()
    assert.equal((await publicAccount(db, id)).termsVersion, null)
    await acceptTerms(db, id, '2026-12-21')
    const [first] = await db.select().from(termsAcceptance).where(eq(termsAcceptance.accountId, id))
    await acceptTerms(db, id, '2026-12-21')
    const again = await db.select().from(termsAcceptance).where(eq(termsAcceptance.accountId, id))
    assert.equal(again.length, 1)
    assert.equal(again[0]!.acceptedAt.getTime(), first!.acceptedAt.getTime())
    await acceptTerms(db, id, '2027-02-01')
    // Um aparelho desatualizado aceitando o texto velho não rebaixa a conta.
    await acceptTerms(db, id, '2026-01-01')
    assert.equal((await publicAccount(db, id)).termsVersion, '2027-02-01')
  })
})

describe('B07 · Leitura no backoffice', () => {
  after(cleanup)

  it('um livro só aparece com o mínimo de leitores, e some quando alguém retira o consentimento', async () => {
    const title = `Vidas ${randomUUID().slice(0, 8)}`
    const rare = `Raro ${randomUUID().slice(0, 8)}`
    const readers: string[] = []
    for (let i = 0; i < MIN_GROUP; i++) {
      const userId = await sharingAccount()
      readers.push(userId)
      await ingest(
        db,
        batch([
          // Dois retratos da mesma pessoa contam uma vez, e vale o último.
          ev('book_reading_updated', bookProps({ title, progress: 10 }), Date.now() - 60_000),
          ev('book_reading_updated', bookProps({ title: i % 2 ? title.toUpperCase() : title, progress: 100, status: 'finished' })),
          ev('reading_profile_updated', profileProps()),
          ...(i === 0 ? [ev('book_reading_updated', bookProps({ title: rare }))] : []),
        ]),
        { userId },
      )
    }

    const result = await reading(db, 30)
    const row = result.topBooks.find((b) => b.title.toLowerCase() === title.toLowerCase())
    assert.equal(row?.readers, MIN_GROUP)
    assert.equal(row?.finished, MIN_GROUP)
    assert.equal(row?.avgProgress, 100)
    assert.ok(!JSON.stringify(result).includes(rare), 'título raro não sai da API')
    assert.ok(result.booksBelowMinimum >= 1)
    assert.ok(result.accounts >= MIN_GROUP)
    assert.ok(result.averages.minutesPerActiveDay! > 0)

    await recordConsent(db, readers[0]!, false)
    const later = await reading(db, 30)
    assert.ok(!later.topBooks.some((b) => b.title.toLowerCase() === title.toLowerCase()))
  })

  it('o detalhe de uma conta não mostra que livros ela lê', async () => {
    const userId = await sharingAccount()
    await ingest(db, batch([ev('book_reading_updated', bookProps())]), { userId })
    const detail = await userDetail(db, userId)
    assert.equal(detail!.timeline.length, 1)
    assert.ok(!/Casmurro|Machado/.test(JSON.stringify(detail)))
  })

  it('o agregado do dia guarda só somas e contagem, com um retrato por conta', async () => {
    const userId = await sharingAccount()
    await ingest(
      db,
      batch([ev('reading_profile_updated', profileProps(), Date.now() - 1000), ev('reading_profile_updated', profileProps({ books_total: 9 }))]),
      { userId },
    )
    const day = new Date().toISOString().slice(0, 10)
    await rollupDay(db, day)
    const [profiles] = await db.execute<{ value: string }>(
      sql`select value from daily_metrics where day = ${day}::date and platform = 'windows' and metric = 'reading_profiles'`,
    )
    const [people] = await db.execute<{ n: number }>(
      sql`select count(distinct user_id)::int as n from events
           where name = 'reading_profile_updated' and platform = 'windows' and ts >= ${day}::date and ts < ${day}::date + 1`,
    )
    assert.equal(Number(profiles!.value), people!.n)
  })
})

after(closeConnection)
