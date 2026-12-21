/**
 * Retenção do analytics: agrega o dia em `daily_metrics` e apaga o bruto
 * depois de `EVENTS_RETENTION_MONTHS` (12).
 *
 * A ordem importa: primeiro o agregado, depois a partição. O que sobra depois
 * dos 12 meses são números por dia e plataforma, sem ninguém dentro — e é
 * isso que mantém a série histórica do backoffice viva sem guardar pessoas.
 *
 * Apagar é `DROP` da partição do mês inteiro: instantâneo, e sem deixar
 * tupla morta para o vacuum, ao contrário de um `DELETE` de milhões de linhas.
 */

import { sql } from 'drizzle-orm'
import type { Database } from '../db/client.ts'
import { env } from '../env.ts'

/**
 * As métricas de um dia, recalculadas do zero (idempotente: rodar duas vezes
 * dá o mesmo número). O laço recalcula os últimos três dias, porque evento
 * chega atrasado da fila offline.
 */
export async function rollupDay(db: Database, day: string): Promise<void> {
  await db.execute(sql`
    insert into daily_metrics (day, platform, metric, value)
    select ${day}::date, platform, metric, value from (
      select platform, 'active_readers' as metric,
             count(distinct anon_id) filter (where name in ('book_opened', 'reading_session_ended'))::numeric as value
        from events where ts >= ${day}::date and ts < ${day}::date + 1 group by platform
      union all
      select platform, 'app_opens', count(*) filter (where name = 'app_opened') from events
        where ts >= ${day}::date and ts < ${day}::date + 1 group by platform
      union all
      select platform, 'books_opened', count(*) filter (where name = 'book_opened') from events
        where ts >= ${day}::date and ts < ${day}::date + 1 group by platform
      union all
      select platform, 'resumed_opens', count(*) filter (where name = 'book_opened' and (props->>'resumed')::boolean) from events
        where ts >= ${day}::date and ts < ${day}::date + 1 group by platform
      union all
      select platform, 'back_to_start', count(*) filter (where name = 'resume_back_to_start') from events
        where ts >= ${day}::date and ts < ${day}::date + 1 group by platform
      union all
      select platform, 'words_looked_up', count(*) filter (where name = 'word_looked_up') from events
        where ts >= ${day}::date and ts < ${day}::date + 1 group by platform
      union all
      select platform, 'reading_minutes', coalesce(sum((props->>'minutes')::int) filter (where name = 'reading_session_ended'), 0) from events
        where ts >= ${day}::date and ts < ${day}::date + 1 group by platform
      union all
      -- Hábitos: somas e contagem do dia, de onde saem as médias. Um retrato por conta.
      select platform, m.metric, m.value from (
        select platform, count(*)::numeric as profiles,
               sum((props->>'avg_minutes_active_day')::int)::numeric as minutes,
               sum((props->>'books_total')::int)::numeric as books
          from (
            select distinct on (user_id) platform, props from events
             where name = 'reading_profile_updated' and ts >= ${day}::date and ts < ${day}::date + 1
             order by user_id, ts desc
          ) latest group by platform
      ) p cross join lateral (values
        ('reading_profiles', p.profiles), ('profile_minutes', p.minutes), ('profile_books', p.books)
      ) as m(metric, value)
      union all
      select platform, 'failures', count(*) filter (where name like '%\\_failed') from events
        where ts >= ${day}::date and ts < ${day}::date + 1 group by platform
    ) m
    on conflict (day, platform, metric) do update set value = excluded.value
  `)

  // Assinantes por loja, como foto do dia: a receita histórica não depende
  // de reconstruir o passado das entitlements. Só a foto de hoje — recalcular
  // um dia passado com o estado de agora seria escrever história errada.
  if (day !== new Date().toISOString().slice(0, 10)) return
  await db.execute(sql`
    insert into daily_metrics (day, platform, metric, value)
    select ${day}::date, store::text, 'subscribers', count(*)::numeric
      from entitlement
     where status in ('active', 'grace') and (expires_at is null or expires_at > now())
     group by store
    on conflict (day, platform, metric) do update set value = excluded.value
  `)
}

/** Garante as partições do mês corrente e dos dois seguintes. */
export async function ensurePartitions(db: Database): Promise<void> {
  await db.execute(sql`
    select ensure_events_partition((date_trunc('month', now()) + make_interval(months => m))::date)
    from generate_series(0, 2) as m
  `)
}

/**
 * Apaga as partições inteiramente mais velhas que a retenção. Devolve os
 * nomes apagados, para o log do laço.
 */
export async function dropExpiredPartitions(db: Database): Promise<string[]> {
  const rows = await db.execute<{ name: string }>(sql`
    select c.relname as name
      from pg_inherits i
      join pg_class c on c.oid = i.inhrelid
      join pg_class p on p.oid = i.inhparent
     where p.relname = 'events' and c.relname ~ '^events_[0-9]{4}_[0-9]{2}$'
  `)

  const cutoff = new Date()
  cutoff.setUTCDate(1)
  cutoff.setUTCHours(0, 0, 0, 0)
  cutoff.setUTCMonth(cutoff.getUTCMonth() - env.EVENTS_RETENTION_MONTHS)

  const dropped: string[] = []
  for (const { name } of rows) {
    const [, year, month] = /^events_(\d{4})_(\d{2})$/.exec(name)!
    // A partição cobre o mês inteiro; só sai quando o fim dela passou do corte.
    const end = new Date(Date.UTC(Number(year), Number(month), 1))
    if (end <= cutoff) {
      // Antes de apagar, garante o agregado dos dias dela.
      const start = new Date(Date.UTC(Number(year), Number(month) - 1, 1))
      for (let d = new Date(start); d < end; d.setUTCDate(d.getUTCDate() + 1)) {
        await rollupDay(db, d.toISOString().slice(0, 10))
      }
      await db.execute(sql.raw(`drop table if exists "${name}"`))
      dropped.push(name)
    }
  }
  return dropped
}
