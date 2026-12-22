/**
 * Os e-mails da conta: boas-vindas e o aviso de que os livros vão sair da
 * nuvem. Os da assinatura moram em `billing.ts`.
 *
 * As boas-vindas saem quando a pessoa aceita os termos pela primeira vez: é o
 * momento em que a conta fica pronta no app. A rota manda na hora; o laço
 * cobre o envio que falhou, olhando só quem aceitou nos últimos dois dias
 * (ninguém antigo recebe boas-vindas de repente).
 *
 * O aviso da nuvem sai uma vez, nos últimos 7 dias da leitura de 90, antes de
 * `purgeLapsedClouds` apagar os arquivos.
 *
 * Descadastro: o link leva o id da conta e uma assinatura dele (`purposeMac`),
 * sem e-mail nem segredo no endereço. Só tira das ofertas; os avisos de
 * serviço continuam, porque são sobre a conta e o dinheiro da pessoa.
 */

import { and, eq, isNull, sql } from 'drizzle-orm'
import type { Database } from '../db/client.ts'
import { account, accountNotice } from '../db/schema.ts'
import { accountWelcomeMail, cloudLeavingMail, sendMail, type Mail, type MailOptions } from '../billing/mail.ts'
import { env } from '../env.ts'
import { purposeMac, safeEqual } from '../lib/crypto.ts'
import { localDay } from '../lib/localDay.ts'
import { emailOf, listPlans } from './billing.ts'
import { cloudAccess } from './entitlements.ts'

const DAY = 86_400_000
const LEAVING_NOTICE_DAYS = 7
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

// ---------------------------------------------------------------- descadastro

export function unsubscribeToken(accountId: string): string {
  return `${accountId}.${purposeMac('unsubscribe', accountId)}`
}

export const unsubscribeUrl = (accountId: string) => `${env.PUBLIC_API_URL}/v1/mail/unsubscribe?t=${unsubscribeToken(accountId)}`

/** O id da conta de um link de descadastro, ou null se a assinatura não confere. */
export function readUnsubscribeToken(token: string): string | null {
  const [id, mac] = token.split('.')
  if (!id || !mac || !UUID.test(id)) return null
  return safeEqual(mac, purposeMac('unsubscribe', id)) ? id : null
}

/** Tira das ofertas. Repetir não muda a data do primeiro pedido; conta que não existe mais não é erro. */
export async function optOutOfOffers(db: Database, accountId: string): Promise<void> {
  await db.update(account).set({ offersOptedOutAt: new Date() }).where(and(eq(account.id, accountId), isNull(account.offersOptedOutAt)))
}

// -------------------------------------------------------------------- envio

/** Manda uma vez só. A marca vem antes do envio e sai se ele falhar, como em `billing.ts`. */
async function sendAccountNotice(db: Database, accountId: string, kind: string, mail: Mail, options: MailOptions = {}): Promise<boolean> {
  if (!env.RESEND_API_KEY) return false
  const to = await emailOf(db, accountId)
  if (!to) return false
  const [fresh] = await db.insert(accountNotice).values({ accountId, kind }).onConflictDoNothing().returning()
  if (!fresh) return false
  try {
    await sendMail(to, mail, options)
    return true
  } catch {
    await db.delete(accountNotice).where(and(eq(accountNotice.accountId, accountId), eq(accountNotice.kind, kind)))
    return false
  }
}

export async function sendAccountWelcome(db: Database, accountId: string): Promise<boolean> {
  if (!env.RESEND_API_KEY) return false
  const [row] = await db.select({ optedOut: account.offersOptedOutAt }).from(account).where(eq(account.id, accountId)).limit(1)
  if (!row) return false
  const yearly = row.optedOut ? undefined : (await listPlans(db)).find((p) => p.period === 'yearly')
  const mail = accountWelcomeMail(yearly ? { yearlyCents: yearly.priceCents } : null)
  return sendAccountNotice(db, accountId, 'welcome', mail, mail.offer ? { unsubscribeUrl: unsubscribeUrl(accountId) } : {})
}

/** O laço: boas-vindas que falharam e livros perto de sair da nuvem. */
export async function sendAccountNotices(db: Database): Promise<number> {
  if (!env.RESEND_API_KEY) return 0
  let sent = 0

  const welcomes = await db.execute<{ id: string }>(sql`
    select a.id from account a
     where a.email_encrypted is not null
       and not exists (select 1 from account_notice n where n.account_id = a.id and n.kind = 'welcome')
       and (select min(t.accepted_at) from terms_acceptance t where t.account_id = a.id) > now() - interval '2 days'
     limit 200
  `)
  for (const { id } of welcomes) {
    if (await sendAccountWelcome(db, id)) sent++
  }

  // As mesmas candidatas de `purgeLapsedClouds`: livros na nuvem e nenhuma assinatura viva.
  const lapsed = await db.execute<{ id: string }>(sql`
    select a.id from account a
     where a.email_encrypted is not null
       and exists (select 1 from cloud_file f where f.account_id = a.id)
       and not exists (
         select 1 from entitlement e
          where e.account_id = a.id and e.status in ('active', 'grace')
            and (e.expires_at is null or e.expires_at > now()))
     limit 200
  `)
  for (const { id } of lapsed) {
    const access = await cloudAccess(db, id)
    if (access.mode !== 'read_only' || !access.readOnlyUntil) continue
    const until = new Date(access.readOnlyUntil)
    const left = until.getTime() - Date.now()
    if (left <= 0 || left > LEAVING_NOTICE_DAYS * DAY) continue
    if (await sendAccountNotice(db, id, `cloud_leaving:${localDay(until)}`, cloudLeavingMail(until, Math.ceil(left / DAY)))) sent++
  }
  return sent
}
