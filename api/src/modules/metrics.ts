/**
 * As consultas do backoffice, uma função por tela (B01–B06 do
 * `docs/DADOS-E-RASTREAMENTO.md`).
 *
 * SQL direto, como o documento sugere: são leituras agregadas, e o Drizzle
 * só atrapalharia a legibilidade de um `count(distinct …) filter (…)`.
 *
 * **Nenhuma consulta daqui devolve e-mail, título ou palavra.** As pessoas
 * aparecem pelo pseudônimo; os livros, pelo formato.
 */

import { sql } from 'drizzle-orm'
import type { Database } from '../db/client.ts'
import { ERROR_CODES, EVENTS, EVENT_SCHEMA_VERSION } from '../analytics/events.ts'
import { env } from '../env.ts'

type Row = Record<string, unknown>
const num = (v: unknown) => Number(v ?? 0)

async function rows<T extends Row>(db: Database, query: ReturnType<typeof sql>): Promise<T[]> {
  return (await db.execute<T>(query)) as unknown as T[]
}

// ===================================================== B01 · Visão geral

export async function overview(db: Database, days: number) {
  const [readers] = await rows(
    db,
    sql`select
          count(distinct anon_id) filter (where ts >= now() - interval '1 day') as dau,
          count(distinct anon_id) filter (where ts >= now() - interval '7 days') as wau,
          count(distinct anon_id) as mau
        from events
       where ts >= now() - interval '30 days' and name in ('book_opened', 'reading_session_ended')`,
  )

  const [resume] = await rows(
    db,
    sql`select
          count(*) filter (where name = 'book_opened' and (props->>'resumed')::boolean) as resumed,
          count(*) filter (where name = 'resume_back_to_start') as back_to_start,
          count(*) filter (where name = 'word_looked_up') as lookups,
          count(distinct anon_id) filter (where name in ('book_opened', 'reading_session_ended')) as readers
        from events where ts >= now() - make_interval(days => ${days})`,
  )

  const [subs] = await rows(
    db,
    sql`select count(distinct account_id) as subscribers from entitlement
         where status in ('active', 'grace') and (expires_at is null or expires_at > now())`,
  )

  // Funil de ativação: instalações vistas pela primeira vez no período.
  const funnel = await rows<{ step: string; installs: string }>(
    db,
    sql`with firsts as (
          select anon_id from events group by anon_id
          having min(ts) >= now() - make_interval(days => ${days})
        ), steps as (
          select e.anon_id,
                 bool_or(e.name = 'app_opened') as opened,
                 bool_or(e.name = 'book_imported') as imported,
                 bool_or(e.name = 'book_opened') as read,
                 bool_or(e.name = 'word_looked_up') as looked_up,
                 bool_or(e.name = 'reading_session_ended' and (e.props->>'minutes')::int >= 5) as read_5min
            from events e join firsts f using (anon_id)
           group by e.anon_id
        )
        -- Funil de verdade: cada passo só conta quem passou pelos anteriores.
        select * from (values
          ('app_opened', (select count(*) from steps where opened)),
          ('book_imported', (select count(*) from steps where opened and imported)),
          ('book_opened', (select count(*) from steps where opened and imported and read)),
          ('word_looked_up', (select count(*) from steps where opened and imported and read and looked_up)),
          ('read_5_minutes', (select count(*) from steps where opened and imported and read and looked_up and read_5min))
        ) as t(step, installs)`,
  )

  const formats = await rows<{ format: string; opens: string }>(
    db,
    sql`select props->>'format' as format, count(*) as opens from events
         where name = 'book_opened' and ts >= now() - make_interval(days => ${days})
         group by 1 order by 2 desc`,
  )

  const features = await rows<{ name: string; count: string; installs: string }>(
    db,
    sql`select name, count(*) as count, count(distinct anon_id) as installs from events
         where ts >= now() - make_interval(days => ${days})
           and name not in ('screen_viewed', 'app_opened', 'analytics_consent_set')
           and name not like '%\\_failed'
         group by name order by installs desc limit 12`,
  )

  const series = await rows<{ day: string; readers: string; minutes: string }>(
    db,
    sql`select day::text,
               sum(value) filter (where metric = 'active_readers') as readers,
               sum(value) filter (where metric = 'reading_minutes') as minutes
          from daily_metrics
         where day >= current_date - ${days}::int
         group by day order by day`,
  )

  const resumed = num(resume?.resumed)
  return {
    days,
    activeReaders: { day: num(readers?.dau), week: num(readers?.wau), month: num(readers?.mau) },
    // "Retomada certa": aberturas que retomaram e não foram corrigidas para o começo.
    resumeAccuracy: resumed > 0 ? Math.max(0, 1 - num(resume?.back_to_start) / resumed) : null,
    wordsPerReader: num(resume?.readers) > 0 ? num(resume?.lookups) / num(resume?.readers) : 0,
    subscribers: num(subs?.subscribers),
    funnel: funnel.map((f) => ({ step: f.step, installs: num(f.installs) })),
    formats: formats.map((f) => ({ format: f.format, opens: num(f.opens) })),
    features: features.map((f) => ({ name: f.name, count: num(f.count), installs: num(f.installs) })),
    series: series.map((s) => ({ day: s.day, readers: num(s.readers), minutes: num(s.minutes) })),
  }
}

// =============================================== B02 · Retenção e funis

export async function retention(db: Database, weeks: number) {
  const cohorts = await rows<{ cohort: string; week: number; active: string }>(
    db,
    sql`with first_seen as (
          select anon_id, date_trunc('week', min(ts)) as cohort from events group by anon_id
        ), activity as (
          -- Qualquer evento conta como "voltou": assim a semana 0 é 100% por
          -- definição, e a curva começa de onde a coorte começa.
          select distinct anon_id, date_trunc('week', ts) as week from events
        )
        select f.cohort::date::text as cohort,
               (extract(epoch from a.week - f.cohort) / 604800)::int as week,
               count(distinct a.anon_id) as active
          from first_seen f join activity a using (anon_id)
         where f.cohort >= date_trunc('week', now()) - make_interval(weeks => ${weeks})
         group by 1, 2
         order by 1, 2`,
  )

  // O tamanho de cada coorte, para virar proporção.
  const byCohort = new Map<string, { cohort: string; size: number; weeks: number[] }>()
  const sizes = await rows<{ cohort: string; size: string }>(
    db,
    sql`select date_trunc('week', min_ts)::date::text as cohort, count(*) as size from (
          select anon_id, min(ts) as min_ts from events group by anon_id
        ) f where min_ts >= date_trunc('week', now()) - make_interval(weeks => ${weeks})
        group by 1 order by 1`,
  )
  for (const s of sizes) byCohort.set(s.cohort, { cohort: s.cohort, size: num(s.size), weeks: [] })
  for (const c of cohorts) {
    const entry = byCohort.get(c.cohort)
    if (entry) entry.weeks[c.week] = (entry.weeks[c.week] ?? 0) + num(c.active)
  }

  const [subscriptionFunnel] = await rows(
    db,
    sql`select
          count(distinct anon_id) filter (where name = 'paywall_viewed') as paywall,
          count(distinct anon_id) filter (where name = 'checkout_started') as checkout,
          (select count(*) from entitlement where created_at >= now() - make_interval(weeks => ${weeks})) as subscribed
        from events where ts >= now() - make_interval(weeks => ${weeks})`,
  )

  // Retenção na semana 4 de quem usou o dicionário na primeira semana, contra quem não usou.
  const dictionary = await rows<{ used_dictionary: boolean; installs: string; retained: string }>(
    db,
    sql`with first_seen as (
          select anon_id, min(ts) as t0 from events group by anon_id
          having min(ts) < now() - interval '28 days' and min(ts) >= now() - make_interval(weeks => ${weeks + 4})
        ), flags as (
          select f.anon_id,
                 bool_or(e.name = 'word_looked_up' and e.ts < f.t0 + interval '7 days') as used_dictionary,
                 bool_or(e.ts >= f.t0 + interval '21 days' and e.ts < f.t0 + interval '28 days') as retained
            from first_seen f join events e using (anon_id) group by f.anon_id
        )
        select used_dictionary, count(*) as installs, count(*) filter (where retained) as retained
          from flags group by used_dictionary`,
  )

  return {
    weeks,
    cohorts: [...byCohort.values()].map((c) => ({
      cohort: c.cohort,
      size: c.size,
      retention: Array.from({ length: weeks + 1 }, (_, i) => (c.size > 0 ? (c.weeks[i] ?? 0) / c.size : 0)),
    })),
    subscriptionFunnel: {
      paywall: num(subscriptionFunnel?.paywall),
      checkout: num(subscriptionFunnel?.checkout),
      subscribed: num(subscriptionFunnel?.subscribed),
    },
    dictionaryRetention: dictionary.map((d) => ({
      usedDictionary: d.used_dictionary,
      installs: num(d.installs),
      retainedWeek4: num(d.installs) > 0 ? num(d.retained) / num(d.installs) : 0,
    })),
  }
}

// ======================================================= B03 · Usuários

export async function listUsers(db: Database, input: { search?: string; page: number }) {
  const pageSize = 50
  const search = input.search?.trim().toUpperCase() ?? ''
  const list = await rows<Row>(
    db,
    sql`select a.id, a.pseudonym, a.created_at, a.last_seen_at,
               (select string_agg(distinct d.platform::text, ',') from device_session d where d.account_id = a.id) as platforms,
               (select e.store::text from entitlement e where e.account_id = a.id
                  and e.status in ('active', 'grace') and (e.expires_at is null or e.expires_at > now()) limit 1) as live_store,
               (select count(*) from cloud_file f where f.account_id = a.id) as cloud_files,
               (select coalesce(sum(f.size_bytes), 0) from cloud_file f where f.account_id = a.id) as cloud_bytes
          from account a
         where ${search} = '' or a.pseudonym like ${'%' + search + '%'}
         order by a.last_seen_at desc
         limit ${pageSize} offset ${(input.page - 1) * pageSize}`,
  )
  const [{ total }] = (await rows<{ total: string }>(
    db,
    sql`select count(*) as total from account where ${search} = '' or pseudonym like ${'%' + search + '%'}`,
  )) as [{ total: string }]

  return {
    page: input.page,
    pageSize,
    total: num(total),
    users: list.map((u) => ({
      id: u.id as string,
      pseudonym: u.pseudonym as string,
      createdAt: u.created_at,
      lastSeenAt: u.last_seen_at,
      platforms: u.platforms ? String(u.platforms).split(',') : [],
      plan: u.live_store ? 'cloud' : 'free',
      store: (u.live_store as string | null) ?? null,
      cloudFiles: num(u.cloud_files),
      cloudBytes: num(u.cloud_bytes),
    })),
  }
}

/** O detalhe de uma conta. Só administrador, e sempre com rastro (ver a rota). */
export async function userDetail(db: Database, accountId: string) {
  const [account] = await rows<Row>(
    db,
    sql`select id, pseudonym, created_at, last_seen_at from account where id = ${accountId}`,
  )
  if (!account) return null

  const [entitlements, sessions, usage, timeline] = await Promise.all([
    rows<Row>(
      db,
      sql`select store, product_id, status, expires_at, auto_renew, environment, cancel_reason, created_at
            from entitlement where account_id = ${accountId} order by created_at desc`,
    ),
    rows<Row>(
      db,
      sql`select platform, app_version, created_at, expires_at, revoked_at
            from device_session where account_id = ${accountId} order by created_at desc limit 20`,
    ),
    rows<Row>(
      db,
      sql`select collection, count(*) filter (where deleted_at is null) as live, count(*) as total
            from sync_item where account_id = ${accountId} group by collection order by collection`,
    ),
    rows<Row>(
      db,
      sql`select e.ts, e.name, e.platform, e.app_version, e.props from events e
           where e.user_id = ${accountId}
              or e.anon_id in (select anon_id from identities where user_id = ${accountId})
           order by e.ts desc limit 200`,
    ),
  ])

  const [cloud] = await rows<Row>(
    db,
    sql`select count(*) as files, coalesce(sum(size_bytes), 0) as bytes from cloud_file where account_id = ${accountId}`,
  )

  return {
    id: account.id,
    pseudonym: account.pseudonym,
    createdAt: account.created_at,
    lastSeenAt: account.last_seen_at,
    entitlements,
    sessions,
    // Só contagens por coleção: o backoffice não lê a biblioteca de ninguém.
    library: usage.map((u) => ({ collection: u.collection, live: num(u.live), total: num(u.total) })),
    cloud: { files: num(cloud?.files), bytes: num(cloud?.bytes), quotaBytes: env.CLOUD_QUOTA_BYTES },
    timeline,
  }
}

// ==================================================== B04 · Saúde do app

export async function health(db: Database, days: number) {
  const failures = await rows<{ name: string; error_code: string; count: string; installs: string }>(
    db,
    sql`select name, props->>'error_code' as error_code, count(*) as count, count(distinct anon_id) as installs
          from events
         where name like '%\\_failed' and ts >= now() - make_interval(days => ${days})
         group by 1, 2 order by 3 desc`,
  )
  const versions = await rows<{ platform: string; app_version: string; installs: string }>(
    db,
    sql`select platform, app_version, count(distinct anon_id) as installs from events
         where ts >= now() - interval '7 days' group by 1, 2 order by 1, 3 desc`,
  )
  const [sync] = await rows(
    db,
    sql`select count(*) filter (where name = 'sync_completed') as ok,
               count(*) filter (where name = 'sync_failed') as failed,
               percentile_cont(0.95) within group (order by (props->>'duration_ms')::int)
                 filter (where name = 'sync_completed') as p95_ms
          from events where ts >= now() - make_interval(days => ${days})`,
  )
  const rejections = await rows<{ reason: string; event_name: string; count: string }>(
    db,
    sql`select reason, event_name, sum(count) as count from analytics_rejection
         where day >= current_date - ${days}::int group by 1, 2 order by 3 desc`,
  )

  return {
    days,
    failures: failures.map((f) => ({ name: f.name, errorCode: f.error_code, count: num(f.count), installs: num(f.installs) })),
    sync: { completed: num(sync?.ok), failed: num(sync?.failed), p95Ms: sync?.p95_ms === null ? null : num(sync?.p95_ms) },
    versions: versions.map((v) => ({ platform: v.platform, appVersion: v.app_version, installs: num(v.installs) })),
    rejections: rejections.map((r) => ({ reason: r.reason, eventName: r.event_name, count: num(r.count) })),
  }
}

// ===================================================== B05 · Assinaturas

export async function subscriptions(db: Database) {
  const byStore = await rows<Row>(
    db,
    sql`select e.store, e.product_id, p.period, p.price_cents, p.currency, count(*) as live
          from entitlement e
          left join store_product p on p.store = e.store and p.product_id = e.product_id
         where e.status in ('active', 'grace') and (e.expires_at is null or e.expires_at > now())
           and e.environment = 'production'
         group by 1, 2, 3, 4, 5 order by 1, 2`,
  )

  // Receita recorrente mensal estimada pelo preço de tabela (sem imposto nem a
  // parte da loja): é ordem de grandeza, não contabilidade.
  const mrr = new Map<string, number>()
  for (const r of byStore) {
    const monthly = r.period === 'yearly' ? num(r.price_cents) / 12 : num(r.price_cents)
    const currency = (r.currency as string) ?? 'BRL'
    mrr.set(currency, (mrr.get(currency) ?? 0) + monthly * num(r.live))
  }

  const cancellations = await rows<{ reason: string; store: string; count: string }>(
    db,
    sql`select coalesce(cancel_reason, 'unknown') as reason, store, count(*) as count from entitlement
         where (status in ('expired', 'revoked', 'refunded', 'on_hold') or (status = 'active' and not auto_renew))
           and updated_at >= now() - interval '90 days'
         group by 1, 2 order by 3 desc`,
  )

  const trend = await rows<{ day: string; store: string; value: string }>(
    db,
    sql`select day::text, platform as store, value from daily_metrics
         where metric = 'subscribers' and day >= current_date - 90 order by day`,
  )

  return {
    byStore: byStore.map((r) => ({
      store: r.store,
      productId: r.product_id,
      period: r.period ?? null,
      live: num(r.live),
    })),
    mrrCents: Object.fromEntries([...mrr.entries()].map(([c, v]) => [c, Math.round(v)])),
    cancellations: cancellations.map((c) => ({ reason: c.reason, store: c.store, count: num(c.count) })),
    trend: trend.map((t) => ({ day: t.day, store: t.store, subscribers: num(t.value) })),
  }
}

// ============================================== B06 · Privacidade e dados

export async function privacyOverview(db: Database) {
  const requests = await rows<Row>(
    db,
    sql`select r.id, r.kind, r.origin, r.subject_pseudonym, r.created_at, r.completed_at, r.summary, a.name as admin_name
          from privacy_request r left join admin_account a on a.id = r.admin_id
         order by r.created_at desc limit 100`,
  )
  const partitions = await rows<{ name: string }>(
    db,
    sql`select c.relname as name from pg_inherits i
          join pg_class c on c.oid = i.inhrelid join pg_class p on p.oid = i.inhparent
         where p.relname = 'events' order by 1`,
  )
  const [consent] = await rows(
    db,
    sql`select coalesce(sum(value), 0) as revoked from daily_metrics
         where metric = 'consent_revoked' and day >= current_date - 30`,
  )

  return {
    catalog: {
      version: EVENT_SCHEMA_VERSION,
      events: Object.entries(EVENTS).map(([name, spec]) => ({
        name,
        answers: spec.answers,
        serverOnly: spec.serverOnly ?? false,
        props: Object.entries(spec.props).map(([prop, p]) => ({
          name: prop,
          type: p.type,
          values: p.type === 'enum' ? p.values : undefined,
          range: p.type === 'int' ? [p.min, p.max] : undefined,
        })),
      })),
      errorCodes: ERROR_CODES,
    },
    retention: {
      months: env.EVENTS_RETENTION_MONTHS,
      partitions: partitions.map((p) => p.name),
      cloudGraceDays: env.CLOUD_GRACE_DAYS,
    },
    consentRevokedLast30Days: num(consent?.revoked),
    requests,
  }
}
