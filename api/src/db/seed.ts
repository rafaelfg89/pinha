/**
 * Dados de exemplo para desenvolvimento: planos, um administrador local e um
 * mês e meio de uso inventado, para o backoffice ter o que mostrar.
 *
 * **Recusa rodar em produção.** Os planos e preços daqui são de exemplo — o
 * preço da Pinha Cloud ainda é decisão pendente do dono do produto.
 *
 *   npm run db:seed            planos + administrador
 *   npm run db:seed -- --demo  + contas, eventos e assinaturas de mentira
 *                              + três clubes com conversa, encontro e denúncias
 */

import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { closeConnection, db } from './client.ts'
import { account, adminAccount, analyticsConsent, cloudFile, blob, entitlement, events, identities, storeProduct, syncItem, termsAcceptance } from './schema.ts'
import { env } from '../env.ts'
import { pseudonymFor } from '../lib/crypto.ts'
import { EVENT_SCHEMA_VERSION } from '../analytics/events.ts'
import { NOTICE_VERSION } from '../analytics/ingest.ts'
import { rollupDay } from '../analytics/retention.ts'
import { acceptInvite, createClub, createInvite, saveProfile, updateMyMembership } from '../modules/clubs.ts'
import { createPost, reportPost } from '../modules/conversation.ts'
import { createMeeting, rsvp } from '../modules/meetings.ts'
import { club as clubTable } from './schema.ts'

// Só em development: o seed cria administradores de exemplo (admin@pinha.local).
if (env.NODE_ENV !== 'development') {
  console.error(`seed recusado com NODE_ENV=${env.NODE_ENV}: só roda em development`)
  process.exit(1)
}

const demo = process.argv.includes('--demo')

/** Gerador com semente: os mesmos dados a cada rodada, e gráficos que não pulam. */
let seed = 20261220
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31)
const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!

async function products() {
  const rows = (['apple', 'google', 'microsoft'] as const).flatMap((store) => [
    { store, productId: 'pinha_cloud_monthly', period: 'monthly' as const, priceCents: 990, currency: 'BRL' },
    { store, productId: 'pinha_cloud_yearly', period: 'yearly' as const, priceCents: 8990, currency: 'BRL' },
  ])
  await db.insert(storeProduct).values(rows).onConflictDoNothing()
}

async function admins() {
  await db
    .insert(adminAccount)
    .values([
      { email: 'admin@pinha.local', name: 'Admin local', role: 'admin' },
      { email: 'analista@pinha.local', name: 'Analista local', role: 'analyst' },
    ])
    .onConflictDoNothing()
}

async function demoData() {
  const [{ n }] = (await db.execute<{ n: number }>(sql`select count(*)::int as n from account`)) as unknown as [{ n: number }]
  if (n > 0) {
    console.log('já há contas; dados de exemplo não repetidos')
    return
  }

  const platforms = ['android', 'android', 'ios', 'windows', 'windows'] as const
  const formats = ['pdf', 'pdf', 'pdf', 'epub', 'epub', 'mobi', 'cbz', 'txt'] as const
  const now = Date.now()
  const rows: Array<typeof events.$inferInsert> = []

  const installs = Array.from({ length: 60 }, (_, i) => ({
    anonId: randomUUID(),
    platform: pick(platforms),
    appVersion: pick(['1.0.0', '1.0.0', '1.1.0', '1.1.0', '1.1.0']),
    firstDay: Math.floor(rand() * 45),
    engaged: rand(),
    index: i,
  }))

  for (const inst of installs) {
    const base = { anonId: inst.anonId, platform: inst.platform, appVersion: inst.appVersion, schemaVersion: EVENT_SCHEMA_VERSION }
    const push = (dayAgo: number, name: string, props: Record<string, unknown> = {}) => {
      if (dayAgo < 0) return
      rows.push({ ...base, eventId: randomUUID(), ts: new Date(now - dayAgo * 86_400_000 - rand() * 36_000_000), name, props })
    }
    const start = inst.firstDay
    push(start, 'analytics_consent_set', { granted: true })
    push(start, 'app_opened', { theme: pick(['light', 'dark', 'sepia', 'system']) })
    if (inst.engaged > 0.15) {
      push(start, 'book_imported', {
        format: pick(formats),
        method: pick(['file_picker', 'share', 'drag_drop']),
        pages_bucket: pick(['51-200', '201-500', '1-50']),
        size_bucket: pick(['1-10MB', '<1MB', '10-50MB']),
        has_text_layer: rand() > 0.2,
      })
    }
    const activeDays = Math.floor(inst.engaged * 20)
    for (let d = 0; d < activeDays; d++) {
      const day = start - Math.floor((d * start) / Math.max(activeDays, 1))
      const format = pick(formats)
      push(day, 'app_opened', { theme: 'light' })
      push(day, 'book_opened', { format, source: pick(['library', 'continue', 'continue']), resumed: rand() > 0.3, progress_bucket: pick(['1-25', '26-50', '51-75']) })
      if (rand() < 0.08) push(day, 'resume_back_to_start')
      for (let w = 0; w < Math.floor(rand() * 5); w++) {
        push(day, 'word_looked_up', { kind: pick(['word', 'word', 'phrase']), result: pick(['found', 'found', 'not_found']), from_cache: rand() > 0.6 })
      }
      if (rand() > 0.6) push(day, 'word_saved', { kind: 'word' })
      push(day, 'reading_session_ended', { format, minutes: Math.floor(3 + rand() * 50), pages_read: Math.floor(rand() * 40) })
      push(day, 'screen_viewed', { screen: pick(['library', 'reader', 'saved_words', 'stats']) })
    }
    if (inst.engaged > 0.5) push(start - 1, 'paywall_viewed', { trigger: pick(['upload', 'sync', 'settings']) })
    if (inst.engaged > 0.7) push(start - 1, 'checkout_started', { period: pick(['monthly', 'yearly']), store: inst.platform === 'ios' ? 'apple' : inst.platform === 'android' ? 'google' : 'microsoft' })
    if (rand() < 0.2) push(Math.floor(rand() * 10), 'book_open_failed', { error_code: pick(['drm_protected', 'corrupt_file', 'unsupported_format']) })
    if (rand() < 0.1) push(Math.floor(rand() * 10), 'sync_failed', { error_code: pick(['network', 'timeout']) })
  }

  for (let i = 0; i < rows.length; i += 500) {
    await db.insert(events).values(rows.slice(i, i + 500)).onConflictDoNothing()
  }

  // Doze contas, metade assinante, ligadas às instalações mais engajadas.
  const engaged = installs.filter((i) => i.engaged > 0.5).slice(0, 12)
  const fakeSha = (i: number) => i.toString(16).padStart(64, '0')
  for (const [i, inst] of engaged.entries()) {
    const id = randomUUID()
    await db.insert(account).values({ id, pseudonym: pseudonymFor(id), lastSeenAt: new Date(now - inst.firstDay * 3_600_000) })
    await db.insert(identities).values({ anonId: inst.anonId, userId: id })

    if (i % 2 === 0) {
      const store = inst.platform === 'ios' ? 'apple' : inst.platform === 'android' ? 'google' : 'microsoft'
      await db.insert(entitlement).values({
        accountId: id,
        store,
        storeRef: `demo-${randomUUID()}`,
        productId: pick(['pinha_cloud_monthly', 'pinha_cloud_yearly']),
        status: i === 4 ? 'expired' : 'active',
        expiresAt: new Date(now + (i === 4 ? -10 : 20) * 86_400_000),
        autoRenew: i !== 4,
        cancelReason: i === 4 ? 'customer_cancelled' : null,
      })
      // Livros "na nuvem" só como linha: o seed não escreve bytes no disco.
      const sha = fakeSha(i + 1)
      await db.insert(blob).values({ sha256: sha, sizeBytes: 5_000_000 + i * 100_000, storageKey: sha }).onConflictDoNothing()
      await db.insert(cloudFile).values({ accountId: id, md5: sha.slice(0, 32), sha256: sha, sizeBytes: 5_000_000 + i * 100_000, format: 'pdf' })
      await db.insert(syncItem).values({
        accountId: id,
        collection: 'book',
        id: randomUUID(),
        rev: 1,
        naturalKey: `md5:${sha.slice(0, 32)}`,
        data: { md5: sha.slice(0, 32), title: 'Livro de exemplo', format: 'pdf', sizeBytes: 5_000_000, addedAt: now },
        clientUpdatedAt: new Date(),
      })
    }
  }

  await demoReading(engaged)

  for (let back = 0; back < 46; back++) {
    await rollupDay(db, new Date(now - back * 86_400_000).toISOString().slice(0, 10))
  }
  console.log(`exemplo: ${installs.length} instalações, ${rows.length} eventos, ${engaged.length} contas`)
}

/** Livros em domínio público e hábitos inventados, para a tela B07. */
async function demoReading(installs: Array<{ anonId: string; platform: 'android' | 'ios' | 'windows'; appVersion: string }>) {
  const shelf = [
    ['Dom Casmurro', 'Machado de Assis', 256],
    ['Memórias póstumas de Brás Cubas', 'Machado de Assis', 240],
    ['Pride and Prejudice', 'Jane Austen', 432],
    ['Frankenstein', 'Mary Shelley', 280],
    ['O cortiço', 'Aluísio Azevedo', 304],
    ['Iracema', 'José de Alencar', 180],
    ['Moby-Dick', 'Herman Melville', 635],
    ['Dracula', 'Bram Stoker', 418],
  ] as const
  const rows: Array<typeof events.$inferInsert> = []
  for (const inst of installs) {
    const [link] = await db.select({ userId: identities.userId }).from(identities).where(sql`${identities.anonId} = ${inst.anonId}`)
    if (!link) continue
    await db.insert(termsAcceptance).values({ accountId: link.userId, version: NOTICE_VERSION })
    await db.insert(analyticsConsent).values({ accountId: link.userId, granted: true, noticeVersion: NOTICE_VERSION })
    const base = { anonId: inst.anonId, userId: link.userId, platform: inst.platform, appVersion: inst.appVersion, schemaVersion: EVENT_SCHEMA_VERSION }
    // Os primeiros da estante são os mais comuns, para a lista ter ordem.
    const mine = shelf.filter((_, i) => rand() > i * 0.11)
    let finished = 0
    for (const [title, author, pages] of mine) {
      const progress = rand() > 0.6 ? 100 : Math.floor(rand() * 95)
      if (progress === 100) finished++
      rows.push({
        ...base, eventId: randomUUID(), ts: new Date(Date.now() - rand() * 6 * 86_400_000), name: 'book_reading_updated',
        props: { title, author, medium: pick(['digital', 'digital', 'paper']), status: progress === 100 ? 'finished' : progress ? 'reading' : 'want', pages, progress, minutes: Math.round((pages * progress * 1.6) / 100) },
      })
    }
    const activeDays = 4 + Math.floor(rand() * 24)
    const average = 10 + Math.floor(rand() * 60)
    rows.push({
      ...base, eventId: randomUUID(), ts: new Date(Date.now() - rand() * 86_400_000), name: 'reading_profile_updated',
      props: { books_total: mine.length + Math.floor(rand() * 25), books_reading: mine.length - finished, books_finished: finished, books_finished_year: finished, active_days_30: activeDays, minutes_30: activeDays * average, avg_minutes_active_day: average, streak: Math.floor(rand() * activeDays), daily_goal_minutes: 30 },
    })
  }
  if (rows.length) await db.insert(events).values(rows)
}

/**
 * A foto diária de assinantes só existe a partir do dia em que a API rodou.
 * Para a tela de assinaturas ter curva em desenvolvimento, inventa os 45 dias
 * anteriores — marcados como exemplo pela própria origem: só o seed escreve aqui.
 */
async function demoTrend() {
  const base = { apple: 1, google: 0, microsoft: 2 } as const
  for (let back = 45; back >= 1; back--) {
    const day = new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10)
    for (const [store, start] of Object.entries(base)) {
      const value = String(start + Math.floor(((45 - back) / 45) * (store === 'microsoft' ? 2 : 1) + rand() * 0.6))
      await db.execute(sql`
        insert into daily_metrics (day, platform, metric, value) values (${day}::date, ${store}, 'subscribers', ${value})
        on conflict (day, platform, metric) do nothing`)
    }
  }
}

/**
 * Três clubes para as telas de clubes e de moderação (BK1, BK2) e para os
 * apps: conversa, encontro marcado e denúncias abertas. Pelas regras de
 * verdade (módulos), não por insert: o que sai daqui passa pelas mesmas travas.
 */
async function demoClubs() {
  const [exists] = await db.select({ id: clubTable.id }).from(clubTable).where(sql`${clubTable.name} = 'Clube das Quintas'`).limit(1)
  if (exists) return
  const person = async (name: string, avatar: number, cloud = false) => {
    const id = randomUUID()
    await db.insert(account).values({ id, pseudonym: pseudonymFor(id), lastSeenAt: new Date() })
    if (cloud) {
      await db.insert(entitlement).values({
        accountId: id, store: 'google', storeRef: `demo-${randomUUID()}`, productId: 'pinha_cloud_monthly',
        status: 'active', expiresAt: new Date(Date.now() + 365 * 86_400_000),
      })
    }
    await saveProfile(db, id, { displayName: name, avatar, adultConfirmed: true, rulesAccepted: true })
    return id
  }
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
  const marina = await person('Marina', 2, true)
  const ana = await person('Ana', 4, true)
  const rita = await person('Rita', 1, true)
  const people = await Promise.all(['Joana', 'Duda', 'Bia', 'Léo', 'Tomás', 'Gabi'].map((n, i) => person(n, (i % 6) + 1)))
  const [joana, duda, bia] = people as [string, string, string]

  const quintas = await createClub(db, marina, {
    name: 'Clube das Quintas', about: 'Clássicos brasileiros, um capítulo por vez.', joinPolicy: 'invite',
    book: { title: 'Dom Casmurro', author: 'Machado de Assis', chapters: 20 },
    stages: [
      { firstChapter: 1, lastChapter: 4, dueOn: day(-1) },
      { firstChapter: 5, lastChapter: 8, dueOn: day(6) },
      { firstChapter: 9, lastChapter: 13, dueOn: day(20) },
      { firstChapter: 14, lastChapter: 20, dueOn: day(34) },
    ],
  })
  const sala = await createClub(db, ana, {
    name: 'Sala de Estar', joinPolicy: 'approval',
    book: { title: 'Vidas secas', author: 'Graciliano Ramos', chapters: 13 },
    stages: [{ firstChapter: 1, lastChapter: 6, dueOn: day(10) }, { firstChapter: 7, lastChapter: 13, dueOn: day(24) }],
  })
  await createClub(db, rita, {
    name: 'Leituras de Verão', joinPolicy: 'invite',
    book: { title: 'Orgulho e preconceito', author: 'Jane Austen', chapters: 61 },
    stages: [{ firstChapter: 1, lastChapter: 20, dueOn: day(14) }, { firstChapter: 21, lastChapter: 40, dueOn: day(28) }, { firstChapter: 41, lastChapter: 61, dueOn: day(42) }],
  })
  const code = (await createInvite(db, marina, quintas.clubId)).code
  for (const id of people) await acceptInvite(db, id, code)
  for (const id of [joana, duda]) await updateMyMembership(db, id, quintas.clubId, { progressChapter: 7 })

  const { clubDetail } = await import('../modules/clubs.ts')
  const stages = (await clubDetail(db, marina, quintas.clubId)).book!.stages
  const talk = stages[1]!.id
  await createPost(db, marina, quintas.clubId, talk, { body: 'Pergunta da semana: o que vocês acharam do capítulo dos olhos de ressaca?' })
  await createPost(db, joana, quintas.clubId, talk, { body: 'Que imagem! Parece que a Capitu puxa a gente para dentro.' })
  const spoiler = await createPost(db, duda, quintas.clubId, talk, { body: 'Eu já desconfiei no capítulo 7, e no fim ela... bom, vocês vão ver.' })
  await reportPost(db, joana, quintas.clubId, spoiler.id, { reason: 'spoiler' })
  await reportPost(db, bia, quintas.clubId, spoiler.id, { reason: 'spoiler' })

  const salaCode = (await createInvite(db, ana, sala.clubId)).code
  await acceptInvite(db, bia, salaCode)

  const thursday = new Date()
  thursday.setDate(thursday.getDate() + ((4 - thursday.getDay() + 7) % 7 || 7))
  thursday.setHours(19, 30, 0, 0)
  const meeting = await createMeeting(db, marina, quintas.clubId, { startsAt: thursday.toISOString(), stageId: talk })
  for (const id of [joana, duda, bia]) await rsvp(db, id, quintas.clubId, meeting.id, true)
}

async function main() {
  await products()
  await admins()
  if (demo) {
    await demoData()
    await demoTrend()
    await demoClubs()
  }
  console.log('seed ok')
}

main()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => closeConnection())
