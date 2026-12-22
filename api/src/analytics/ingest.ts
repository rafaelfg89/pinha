/**
 * Ingestão de eventos. Sem SDK de terceiro: o app manda lotes para
 * `POST /v1/events`, e só depois do aceite dos termos, com o grupo ligado em
 * Ajustes › Privacidade.
 *
 * As guardas, nesta ordem:
 *
 * 1. **Catálogo.** Nome fora da lista: recusado e contado (sem o conteúdo).
 * 2. **Conta.** Evento de `requiresAccount` (livros e hábitos) só entra com
 *    sessão válida **e** consentimento registrado da conta. O app já segura
 *    antes; aqui é a trava que não depende dele.
 * 3. **Formato.** Propriedade fora da lista é descartada; valor fora do
 *    formato recusa o evento. Texto só no título e no autor, limpo e cortado.
 * 4. **Relógio.** O horário do aparelho mente. Mais de 10 minutos no futuro ou
 *    mais de 8 dias no passado (a fila do app guarda 7) é recusado, em vez de
 *    envenenar a série.
 * 5. **Idempotência.** `event_id` é gerado no app; reenviar o lote não duplica.
 *
 * `user_id` não vem do corpo: só é preenchido se o pedido trouxer uma sessão
 * válida. Um lote não consegue se atribuir a outra pessoa.
 *
 * O que é recusado vai para `analytics_rejection` como **contagem por motivo**,
 * nunca como o evento: guardar o recusado seria guardar justamente o que a
 * lista fechada existe para não guardar.
 */

import { desc, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { Database } from '../db/client.ts'
import { account, analyticsConsent, analyticsRejection, dailyMetrics, events, identities } from '../db/schema.ts'
import { EVENT_SCHEMA_VERSION, EVENTS, type PropSpec } from './events.ts'

/** Versão do aviso de privacidade em vigor. Muda junto com o texto do PRIVACIDADE.md. */
export const NOTICE_VERSION = '2026-12-21'

const MAX_FUTURE_MS = 10 * 60_000
const MAX_PAST_MS = 8 * 86_400_000
export const MAX_BATCH = 200

/**
 * Texto que veio de fora: sem caracteres de controle nem metades de par
 * substituto (o `jsonb` do Postgres recusa os dois e derrubaria o lote),
 * espaços juntos e corte por caractere, para não partir um acento ao meio.
 */
export function cleanText(value: string, max: number): string {
  const clean = value.normalize('NFC').replace(/[\p{Cc}\p{Cs}]/gu, ' ').replace(/\s+/g, ' ').trim()
  return [...clean].slice(0, max).join('').trim()
}

function propSchema(spec: PropSpec): z.ZodTypeAny {
  switch (spec.type) {
    case 'enum':
      return z.enum(spec.values as [string, ...string[]])
    case 'int':
      return z.number().int().min(spec.min).max(spec.max)
    case 'bool':
      return z.boolean()
    case 'text': {
      const text = z.string().transform((v) => cleanText(v, spec.max))
      return spec.optional
        ? text.nullish().transform((v) => v || undefined)
        : text.refine((v) => v.length > 0)
    }
  }
}

/** Um Zod por evento, montado uma vez. `.strip()` descarta o que não está na lista. */
const VALIDATORS = new Map(
  Object.entries(EVENTS).map(([name, spec]) => [
    name,
    z
      .object(Object.fromEntries(Object.entries(spec.props).map(([k, p]) => [k, propSchema(p)])))
      .strip(),
  ]),
)

export const batchShape = z.object({
  /** UUID aleatório por instalação. Ausente só no último evento de quem revogou o consentimento. */
  anonId: z.string().uuid().optional(),
  platform: z.enum(['ios', 'android', 'windows', 'web']),
  appVersion: z.string().regex(/^[0-9A-Za-z.+-]{1,32}$/),
  schemaVersion: z.number().int().min(1),
  events: z
    .array(
      z.object({
        eventId: z.string().uuid(),
        name: z.string().max(64),
        ts: z.number().int(),
        props: z.record(z.unknown()).optional(),
      }),
    )
    .min(1)
    .max(MAX_BATCH),
})
export type Batch = z.infer<typeof batchShape>

export type IngestResult = { accepted: number; duplicates: number; rejected: number }

async function countRejection(db: Database, reason: string, eventName: string, by = 1) {
  await db
    .insert(analyticsRejection)
    .values({ day: sql`current_date`, reason, eventName, count: by })
    .onConflictDoUpdate({
      target: [analyticsRejection.day, analyticsRejection.reason, analyticsRejection.eventName],
      set: { count: sql`${analyticsRejection.count} + ${by}` },
    })
}

export async function ingest(
  db: Database,
  batch: Batch,
  context: { userId?: string | null; now?: number } = {},
): Promise<IngestResult> {
  const now = context.now ?? Date.now()

  /*
    Quem desligou as estatísticas manda um último evento **sem identificador**:
    não há instalação para gravar, então vira só um número do dia. É a
    contagem de revogações que a tela de privacidade mostra.
  */
  if (!batch.anonId) {
    const revoke = batch.events.filter((ev) => ev.name === 'analytics_consent_set' && ev.props?.granted === false)
    if (revoke.length > 0) {
      await db
        .insert(dailyMetrics)
        .values({ day: sql`current_date`, platform: batch.platform, metric: 'consent_revoked', value: '1' })
        .onConflictDoUpdate({
          target: [dailyMetrics.day, dailyMetrics.platform, dailyMetrics.metric],
          set: { value: sql`${dailyMetrics.value} + 1` },
        })
    }
    const others = batch.events.length - revoke.length
    if (others > 0) await countRejection(db, 'missing_anon_id', 'batch', others)
    return { accepted: revoke.length > 0 ? 1 : 0, duplicates: 0, rejected: others }
  }

  const rows: Array<typeof events.$inferInsert> = []
  let rejected = 0

  // Uma leitura por lote, e só se algum evento precisar dela.
  const { userId } = context
  const allowed =
    !!userId && batch.events.some((ev) => EVENTS[ev.name]?.requiresAccount) && (await hasConsent(db, userId))

  for (const ev of batch.events) {
    const spec = EVENTS[ev.name]
    if (!spec) {
      rejected++
      await countRejection(db, 'unknown_event', 'unknown')
      continue
    }
    if (spec.serverOnly) {
      rejected++
      await countRejection(db, 'server_only', ev.name)
      continue
    }
    if (spec.requiresAccount && !allowed) {
      rejected++
      await countRejection(db, 'no_consent', ev.name)
      continue
    }
    const props = VALIDATORS.get(ev.name)!.safeParse(ev.props ?? {})
    if (!props.success) {
      rejected++
      await countRejection(db, 'invalid_props', ev.name)
      continue
    }
    if (ev.ts > now + MAX_FUTURE_MS || ev.ts < now - MAX_PAST_MS) {
      rejected++
      await countRejection(db, 'clock_skew', ev.name)
      continue
    }

    rows.push({
      eventId: ev.eventId,
      ts: new Date(ev.ts),
      anonId: batch.anonId,
      userId: context.userId ?? null,
      platform: batch.platform,
      appVersion: batch.appVersion,
      name: ev.name,
      props: props.data,
      schemaVersion: batch.schemaVersion,
    })
  }

  let inserted = 0
  if (rows.length > 0) {
    const result = await db.insert(events).values(rows).onConflictDoNothing().returning({ id: events.eventId })
    inserted = result.length
  }

  return { accepted: inserted, duplicates: rows.length - inserted, rejected }
}

// ------------------------------------------------------------ consentimento

/**
 * Grava a escolha só quando ela muda (valor ou aviso). Repetir a mesma resposta
 * não é um consentimento novo, e cada chamada virava uma linha sem teto.
 */
export async function recordConsent(db: Database, accountId: string, granted: boolean) {
  await db.transaction(async (tx) => {
    // Trava a conta: duas chamadas iguais ao mesmo tempo não gravam duas linhas.
    await tx.select({ id: account.id }).from(account).where(eq(account.id, accountId)).for('no key update')
    const [last] = await tx
      .select({ granted: analyticsConsent.granted, noticeVersion: analyticsConsent.noticeVersion })
      .from(analyticsConsent)
      .where(eq(analyticsConsent.accountId, accountId))
      .orderBy(desc(analyticsConsent.createdAt), desc(analyticsConsent.id))
      .limit(1)
    if (last && last.granted === granted && last.noticeVersion === NOTICE_VERSION) return
    await tx.insert(analyticsConsent).values({ accountId, granted, noticeVersion: NOTICE_VERSION })
  })
}

export async function hasConsent(db: Database, accountId: string): Promise<boolean> {
  const [last] = await db
    .select({ granted: analyticsConsent.granted })
    .from(analyticsConsent)
    .where(eq(analyticsConsent.accountId, accountId))
    .orderBy(desc(analyticsConsent.createdAt), desc(analyticsConsent.id))
    .limit(1)
  // Sem registro, **não**. O compartilhamento vem ligado no app, mas só passa
  // a existir quando a pessoa aceita os termos, e é aí que o app registra.
  return last?.granted === true
}

/**
 * Evento que nasce no servidor (`sync_completed`). Só com consentimento
 * registrado da conta, e atribuído à instalação ligada mais recente.
 */
export async function emitServerEvent(
  db: Database,
  input: { accountId: string; platform: 'ios' | 'android' | 'windows' | 'web'; appVersion?: string; name: string; props: Record<string, unknown> },
): Promise<boolean> {
  const spec = EVENTS[input.name]
  if (!spec?.serverOnly) return false
  if (!(await hasConsent(db, input.accountId))) return false

  const [install] = await db
    .select({ anonId: identities.anonId })
    .from(identities)
    .where(eq(identities.userId, input.accountId))
    .orderBy(desc(identities.linkedAt))
    .limit(1)
  if (!install) return false

  const props = VALIDATORS.get(input.name)!.safeParse(input.props)
  if (!props.success) return false

  await db.insert(events).values({
    eventId: crypto.randomUUID(),
    ts: new Date(),
    anonId: install.anonId,
    userId: input.accountId,
    platform: input.platform,
    appVersion: input.appVersion ?? 'server',
    name: input.name,
    props: props.data,
    schemaVersion: EVENT_SCHEMA_VERSION,
  })
  return true
}

/**
 * "Apagar meus dados de uso" de quem não tem conta: o app manda o próprio
 * `anonId`, que só ele conhece. Apaga os eventos e a ligação.
 */
export async function forgetInstallation(db: Database, anonId: string): Promise<number> {
  return db.transaction(async (tx) => {
    const removed = await tx.delete(events).where(eq(events.anonId, anonId)).returning({ id: events.eventId })
    await tx.delete(identities).where(eq(identities.anonId, anonId))
    return removed.length
  })
}
