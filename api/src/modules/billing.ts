/**
 * A assinatura vendida no site: contratar, trocar de plano, cancelar, devolver.
 *
 * As regras são de `docs/SITE-E-ASSINATURA.md`. Três ideias sustentam o resto:
 *
 * 1. **O provedor é a verdade, e a leitura é sempre a mesma.** Aviso, volta da
 *    página de pagamento e laço de hora em hora chamam `syncSubscription`, que
 *    pergunta ao Asaas e recalcula tudo do zero. O aviso só diz onde olhar.
 *    Repetir não muda nada.
 * 2. **Cada pagamento soma um período ao fim do anterior.** Quem assina de novo
 *    antes de acabar não perde dias.
 * 3. **Cancelar sempre funciona.** Vale aqui na hora; se o Asaas estiver fora do
 *    ar, o laço insiste, e uma cobrança que escape é devolvida.
 * 4. **Uma recorrência por vez.** Trocar o cartão abre outra contratação, que
 *    só passa a valer quando o Asaas a confirma; aí a anterior para de renovar.
 */

import { and, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import type { Database } from '../db/client.ts'
import { account, billingNotice, storeProduct, webPayment, webSubscription } from '../db/schema.ts'
import {
  billingConfigured,
  cancelSubscription,
  changeSubscription,
  createCheckout,
  createPixCharge,
  deletePayment,
  listPayments,
  pixCode,
  refundPayment,
  type AsaasPayment,
  type Period,
} from '../billing/asaas.ts'
import { cancelledMail, cardChangedMail, paymentFailedMail, refundedMail, renewalMail, sendMail, welcomeMail, type Mail } from '../billing/mail.ts'
import { env } from '../env.ts'
import { cleanCpf } from '../lib/cpf.ts'
import { decrypt } from '../lib/crypto.ts'
import { DomainError, errors } from '../lib/http.ts'
import { localDay } from '../lib/localDay.ts'
import { applyPurchase, type EntitlementStatus } from './entitlements.ts'

export type WebSubscription = typeof webSubscription.$inferSelect
export type WebPayment = typeof webPayment.$inferSelect
export type Plan = { productId: string; period: Period; priceCents: number }

const DAY = 86_400_000
/** Cartão recusado na renovação: tudo segue funcionando por mais estes dias. */
export const GRACE_DAYS = 7
/** Direito de arrependimento (Código de Defesa do Consumidor, art. 49). */
export const REFUND_DAYS = 7
/** Quem pagou por Pix pode pagar o ano seguinte a partir daqui. */
const EARLY_RENEWAL_DAYS = 30

// -------------------------------------------------------------------- planos

export async function listPlans(db: Database): Promise<Plan[]> {
  const rows = await db
    .select({ productId: storeProduct.productId, period: storeProduct.period, priceCents: storeProduct.priceCents })
    .from(storeProduct)
    .where(and(eq(storeProduct.store, 'web'), eq(storeProduct.active, true)))
  return rows.sort((a, b) => b.priceCents - a.priceCents)
}

async function findPlan(db: Database, productId: string): Promise<Plan> {
  const plan = (await listPlans(db)).find((p) => p.productId === productId)
  if (!plan) throw errors.invalid('PLAN_UNKNOWN', `Plano fora de venda: ${productId}`, { userMessage: 'Este plano não está disponível.' })
  return plan
}

// -------------------------------------------------------------------- contas

/** O Asaas só diz o dia. Meio-dia de São Paulo não muda de dia em fuso nenhum daqui. */
const fromDay = (day: string) => new Date(`${day.slice(0, 10)}T15:00:00Z`)

/** Soma um mês ou um ano. 31 de janeiro mais um mês é o último dia de fevereiro. */
export function addPeriod(start: Date, period: Period): Date {
  const end = new Date(start)
  const day = end.getUTCDate()
  end.setUTCDate(1)
  end.setUTCMonth(end.getUTCMonth() + (period === 'yearly' ? 12 : 1))
  const last = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).getUTCDate()
  end.setUTCDate(Math.min(day, last))
  return end
}

export function paymentStatus(raw: string): WebPayment['status'] {
  if (raw === 'CONFIRMED' || raw === 'RECEIVED' || raw === 'RECEIVED_IN_CASH') return 'paid'
  if (raw === 'OVERDUE') return 'overdue'
  if (raw === 'REFUNDED') return 'refunded'
  if (raw === 'REFUND_REQUESTED' || raw === 'REFUND_IN_PROGRESS') return 'refunding'
  if (raw.startsWith('CHARGEBACK') || raw === 'AWAITING_CHARGEBACK_REVERSAL') return 'disputed'
  return 'pending'
}

type Paid = { paidAt: Date; period: Period }

/** Até quando está pago. Atraso dentro da tolerância emenda no período anterior; depois dela, recomeça. */
export function coverageEnd(payments: Paid[], startsAfter: Date | null): Date | null {
  let end: Date | null = null
  for (const { paidAt, period } of [...payments].sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime())) {
    const previous: Date | null = end ?? startsAfter
    const continues = previous !== null && paidAt.getTime() <= previous.getTime() + GRACE_DAYS * DAY
    end = addPeriod(continues ? previous : paidAt, period)
  }
  return end
}

// ---------------------------------------------------------------- contratar

export async function emailOf(db: Database, accountId: string): Promise<string | null> {
  const [row] = await db.select({ sealed: account.emailEncrypted }).from(account).where(eq(account.id, accountId)).limit(1)
  try {
    return row?.sealed ? decrypt(row.sealed) : null
  } catch {
    return null
  }
}

/** O que o Asaas guarda para achar a pessoa no painel dele: o mesmo pseudônimo do backoffice. */
async function pseudonymOf(db: Database, accountId: string): Promise<string> {
  const [row] = await db.select({ pseudonym: account.pseudonym }).from(account).where(eq(account.id, accountId)).limit(1)
  if (!row) throw errors.notFound('Conta', 'ACCOUNT_NOT_FOUND')
  return row.pseudonym
}

const autoRenews = (s: WebSubscription) => s.method === 'card' && !s.cancelledAt && !s.refundedAt

/** A contratação que conta para a pessoa: a paga até mais tarde. */
async function currentSubscription(db: Database, accountId: string): Promise<WebSubscription | null> {
  const [row] = await db
    .select()
    .from(webSubscription)
    .where(and(eq(webSubscription.accountId, accountId), isNotNull(webSubscription.paidUntil)))
    .orderBy(sql`${webSubscription.refundedAt} is not null`, desc(webSubscription.paidUntil), sql`${webSubscription.cancelledAt} is not null`)
    .limit(1)
  return row ?? null
}

/** Pode contratar agora? E, se ainda há período pago, de onde o novo começa. */
async function openingFor(db: Database, accountId: string): Promise<{ running: boolean; paidUntil: Date | null }> {
  const current = await currentSubscription(db, accountId)
  const paidUntil = current && !current.refundedAt ? current.paidUntil : null
  const running = paidUntil !== null && paidUntil.getTime() + (current && autoRenews(current) ? GRACE_DAYS * DAY : 0) > Date.now()
  if (current && running) {
    const canExtend = !autoRenews(current) && (current.cancelledAt !== null || paidUntil!.getTime() - Date.now() < EARLY_RENEWAL_DAYS * DAY)
    if (!canExtend) {
      throw errors.conflict('ALREADY_SUBSCRIBED', 'Já existe uma assinatura em dia', {
        userMessage: 'Você já assina a Pinha Cloud. Está tudo em dia.',
      })
    }
  }
  return { running, paidUntil }
}

const description = (plan: Plan) => (plan.period === 'yearly' ? 'Assinatura anual do Pinha Book' : 'Assinatura mensal do Pinha Book')

/** Cartão: abre a página de pagamento do Asaas, que cria a recorrência. */
export async function startCheckout(db: Database, accountId: string, input: { productId: string }): Promise<{ subscriptionId: string; url: string }> {
  const plan = await findPlan(db, input.productId)
  const { running, paidUntil } = await openingFor(db, accountId)

  // A linha nasce antes da página: se a resposta do Asaas se perder, o pagamento ainda acha dono.
  const [row] = await db
    .insert(webSubscription)
    .values({ accountId, productId: plan.productId, method: 'card', startsAfter: running ? paidUntil : null })
    .returning()

  const checkout = await createCheckout({
    reference: row!.id,
    name: 'Pinha Cloud',
    description: description(plan),
    amountCents: plan.priceCents,
    period: plan.period,
    // Voltou antes de acabar: o cartão só é cobrado quando o período pago terminar.
    firstDueOn: localDay(running ? paidUntil! : new Date()),
  })
  await db
    .update(webSubscription)
    .set({ checkoutRef: checkout.id, checkoutUrl: checkout.url, updatedAt: new Date() })
    .where(eq(webSubscription.id, row!.id))
  return { subscriptionId: row!.id, url: checkout.url }
}

/**
 * Pix, pago na nossa tela. Nome e CPF seguem direto para o Asaas e não são
 * gravados aqui. Um Pix novo tira do ar o que a pessoa gerou antes e não
 * pagou: assim ninguém paga dois.
 */
export async function startPix(
  db: Database,
  accountId: string,
  input: { productId: string; name: string; cpf: string },
): Promise<{ subscriptionId: string }> {
  const plan = await findPlan(db, input.productId)
  if (plan.period !== 'yearly') {
    throw errors.invalid('PIX_YEARLY_ONLY', 'Pix só no plano anual', { userMessage: 'O Pix vale para o plano anual.' })
  }
  const cpf = cleanCpf(input.cpf)
  if (!cpf) throw errors.invalid('CPF_INVALID', 'CPF não fecha a conta', { userMessage: 'Confira o CPF: algum número não bate.' })
  const name = input.name.trim().replace(/\s+/g, ' ')
  if (name.length < 3) throw errors.invalid('NAME_INVALID', 'Nome curto demais', { userMessage: 'Escreva o nome completo.' })

  await dropUnpaidPix(db, accountId)
  const { running, paidUntil } = await openingFor(db, accountId)

  const [row] = await db
    .insert(webSubscription)
    .values({ accountId, productId: plan.productId, method: 'pix', startsAfter: running ? paidUntil : null })
    .returning()
  const charge = await createPixCharge({
    reference: row!.id,
    customerReference: await pseudonymOf(db, accountId),
    name,
    cpf,
    email: await emailOf(db, accountId),
    description: description(plan),
    amountCents: plan.priceCents,
    dueOn: localDay(new Date()),
  })
  await db.update(webSubscription).set({ paymentRef: charge.id, updatedAt: new Date() }).where(eq(webSubscription.id, row!.id))

  // A cobrança existe, mas o código pode não vir (no Sandbox, sem chave Pix cadastrada, não vem).
  // Sem código não há como pagar: tira do ar aqui, e a pessoa fica na tela de assinar.
  try {
    await pixCode(charge.id)
  } catch (cause) {
    await deletePayment(charge.id).catch(() => undefined)
    await db.update(webSubscription).set({ cancelledAt: new Date(), updatedAt: new Date() }).where(eq(webSubscription.id, row!.id))
    throw new DomainError(502, 'PIX_UNAVAILABLE', 'Asaas não entregou o código Pix', {
      userMessage: 'O Pix não está disponível agora. Nada foi cobrado. Tente mais tarde ou pague com cartão.',
      cause,
    })
  }
  return { subscriptionId: row!.id }
}

/** Confere antes de tirar do ar: se já foi pago, vale, e quem decide o resto é `openingFor`. */
async function dropUnpaidPix(db: Database, accountId: string): Promise<void> {
  const open = await db
    .select()
    .from(webSubscription)
    .where(
      and(
        eq(webSubscription.accountId, accountId),
        eq(webSubscription.method, 'pix'),
        isNotNull(webSubscription.paymentRef),
        isNull(webSubscription.paidUntil),
        isNull(webSubscription.cancelledAt),
      ),
    )
  for (const sub of open) {
    const seen = await syncSubscription(db, sub.id)
    if (seen?.paidUntil) continue
    await deletePayment(sub.paymentRef!)
    await db.update(webSubscription).set({ cancelledAt: new Date(), updatedAt: new Date() }).where(eq(webSubscription.id, sub.id))
  }
}

/** O código para pagar, pedido na hora ao Asaas. Pago, não há mais código a mostrar. */
export async function pixToPay(
  db: Database,
  accountId: string,
  id: string,
): Promise<{ status: 'paid' } | { status: 'waiting'; image: string; code: string; expiresAt: string | null; amountCents: number; productId: string }> {
  const [sub] = await db
    .select()
    .from(webSubscription)
    .where(and(eq(webSubscription.id, id), eq(webSubscription.accountId, accountId), eq(webSubscription.method, 'pix')))
    .limit(1)
  if (!sub?.paymentRef || sub.cancelledAt) throw errors.notFound('Pix', 'PIX_NOT_FOUND', { userMessage: 'Este Pix não está mais valendo. Gere outro.' })
  if (sub.paidUntil) return { status: 'paid' }
  const [plan, code] = [await findPlan(db, sub.productId), await pixCode(sub.paymentRef)]
  return {
    status: 'waiting',
    image: code.encodedImage,
    code: code.payload,
    expiresAt: code.expirationDate ?? null,
    amountCents: plan.priceCents,
    productId: plan.productId,
  }
}

// ---------------------------------------------------------------- conferir

/**
 * Pergunta ao Asaas e refaz tudo: cobranças, até quando está pago e o direito
 * de uso. É o único caminho por onde um pagamento libera alguma coisa.
 */
export async function syncSubscription(db: Database, id: string): Promise<WebSubscription | null> {
  const [seen] = await db.select().from(webSubscription).where(eq(webSubscription.id, id)).limit(1)
  if (!seen || (!seen.checkoutRef && !seen.providerRef && !seen.paymentRef)) return seen ?? null

  let found = await listPayments({
    checkout: seen.checkoutRef,
    subscription: seen.providerRef,
    payment: seen.paymentRef,
    checkoutSince: localDay(new Date(seen.createdAt.getTime() - DAY)),
  })
  const providerRef = seen.providerRef ?? found.find((p) => p.subscription)?.subscription ?? null
  if (providerRef && !seen.providerRef) {
    // Primeira vez que a recorrência aparece: as renovações só vêm por ela.
    found = await listPayments({ checkout: seen.checkoutRef, subscription: providerRef, payment: seen.paymentRef })
  }
  found = found.filter((p) => !p.deleted)
  await refundEscapedCharges(seen, found)

  const plans = await listPlans(db)
  const updated = await db.transaction(async (tx) => {
    const [sub] = await tx.select().from(webSubscription).where(eq(webSubscription.id, id)).limit(1).for('update')
    const known = new Map(
      (await tx.select().from(webPayment).where(eq(webPayment.subscriptionId, id))).map((p) => [p.id, p]),
    )

    let productId = sub!.productId
    let nextProductId = sub!.nextProductId
    const paid: Paid[] = []
    for (const p of [...found].sort((a, b) => a.dueDate.localeCompare(b.dueDate))) {
      const status = paymentStatus(p.status)
      const amountCents = Math.round(p.value * 100)
      let paymentProduct = known.get(p.id)?.productId ?? productId
      // A troca de plano passa a valer na primeira cobrança com o preço novo.
      const next = plans.find((plan) => plan.productId === nextProductId)
      if (next && status !== 'overdue' && amountCents === next.priceCents && paymentProduct !== next.productId) {
        paymentProduct = next.productId
        if (status === 'paid') {
          productId = next.productId
          nextProductId = null
        }
      }
      const day = p.confirmedDate ?? p.paymentDate ?? (status === 'paid' ? p.dueDate : null)
      const values = {
        productId: paymentProduct,
        amountCents,
        status,
        dueOn: p.dueDate.slice(0, 10),
        paidAt: day ? fromDay(day) : null,
        payUrl: safeUrl(p.invoiceUrl),
        receiptUrl: safeUrl(p.transactionReceiptUrl),
        updatedAt: new Date(),
      }
      await tx
        .insert(webPayment)
        .values({ id: p.id, subscriptionId: id, ...values })
        .onConflictDoUpdate({ target: webPayment.id, set: values })
      if (status === 'paid' && !escaped(sub!, p)) {
        paid.push({ paidAt: values.paidAt!, period: plans.find((plan) => plan.productId === paymentProduct)?.period ?? 'monthly' })
      }
    }

    const statuses = found.map((p) => paymentStatus(p.status))
    // Voltou a assinar no cartão com período pago: a recorrência existe, e a primeira cobrança é futura.
    const authorized = paid.length === 0 && sub!.method === 'card' && providerRef !== null && sub!.startsAfter !== null
    const covered = paid.length > 0 || authorized
    // Devolvido pelo painel do Asaas, e não por aqui: a tela precisa saber do mesmo jeito.
    const refundedOutside = paid.length === 0 && sub!.paidUntil !== null && statuses.some((s) => s === 'refunded' || s === 'refunding')
    const card = found.map((p) => p.creditCard?.creditCardNumber).filter(Boolean).at(-1)
    const [row] = await tx
      .update(webSubscription)
      .set({
        productId,
        nextProductId,
        providerRef,
        paidUntil: coverageEnd(paid, sub!.startsAfter) ?? (authorized ? sub!.startsAfter : sub!.paidUntil),
        refundedAt: sub!.refundedAt ?? (refundedOutside ? new Date() : null),
        cardLastDigits: card ? card.slice(-4) : sub!.cardLastDigits,
        lastSyncedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(webSubscription.id, id))
      .returning()
    return { sub: row!, covered, statuses }
  })

  const right = entitlementFor(updated.sub, updated.covered, updated.statuses)
  if (right) {
    await applyPurchase(db, updated.sub.accountId, {
      store: 'web',
      storeRef: updated.sub.id,
      productId: updated.sub.productId,
      autoRenew: autoRenews(updated.sub),
      environment: env.ASAAS_ENVIRONMENT,
      ...right,
    })
  }

  // Troca de cartão confirmada: a recorrência antiga para aqui, uma vez só.
  if (updated.sub.replacesId && updated.sub.paidUntil && !updated.sub.refundedAt) await finishCardChange(db, updated.sub)

  await notify(db, updated.sub, updated.covered)
  return updated.sub
}

/** O que esta contratação libera agora. Null: nunca foi paga, então nem existe para o app. */
export function entitlementFor(
  sub: WebSubscription,
  /** Há pagamento valendo, ou período herdado de uma contratação anterior. */
  covered: boolean,
  statuses: WebPayment['status'][],
): { status: EntitlementStatus; expiresAt: Date | null; cancelReason: string | null } | null {
  if (sub.refundedAt || (!covered && statuses.some((s) => s === 'refunded' || s === 'refunding'))) {
    return { status: 'refunded', expiresAt: sub.refundedAt ?? new Date(), cancelReason: 'customer_refunded' }
  }
  if (statuses.includes('disputed')) return { status: 'revoked', expiresAt: new Date(), cancelReason: 'disputed' }
  if (!covered || !sub.paidUntil) return null

  // Quem renova no cartão tem a tolerância; quem cancelou ou pagou por Pix vai até o último dia pago.
  const expiresAt = new Date(sub.paidUntil.getTime() + (autoRenews(sub) ? GRACE_DAYS * DAY : 0))
  const now = Date.now()
  const status = expiresAt.getTime() <= now ? 'expired' : sub.paidUntil.getTime() <= now ? 'grace' : 'active'
  return { status, expiresAt, cancelReason: sub.cancelledAt ? 'customer_cancelled' : status === 'expired' ? 'billing_error' : null }
}

/**
 * Cobrança que não devia existir: venceu depois do cancelamento (o Asaas não
 * soube a tempo), foi paga numa página aberta por uma conta já excluída, ou é
 * a renovação atrasada do cartão antigo, paga depois de o cartão novo já ter
 * pago o mesmo período.
 */
function escaped(sub: WebSubscription, p: AsaasPayment): boolean {
  if (sub.cancelledAt === null) return false
  if (sub.paidUntil === null) return sub.accountId === null
  if (p.dueDate.slice(0, 10) > localDay(sub.cancelledAt)) return true
  const paidOn = (p.confirmedDate ?? p.paymentDate)?.slice(0, 10)
  return sub.replacedById !== null && paidOn !== undefined && paidOn > p.dueDate.slice(0, 10) && paidOn >= localDay(sub.cancelledAt)
}

async function refundEscapedCharges(sub: WebSubscription, payments: AsaasPayment[]) {
  for (const p of payments) {
    if (escaped(sub, p) && paymentStatus(p.status) === 'paid') await refundPayment(p.id)
  }
}

/** O endereço vai para um link na tela: só HTTPS do próprio Asaas (ou a máquina de quem desenvolve). */
function safeUrl(value: string | null | undefined): string | null {
  if (!value) return null
  try {
    const url = new URL(value)
    const asaas = url.protocol === 'https:' && (url.hostname === 'asaas.com' || url.hostname.endsWith('.asaas.com'))
    const local = env.ASAAS_API_URL !== undefined && url.origin === new URL(env.ASAAS_API_URL).origin
    return asaas || local ? value : null
  } catch {
    return null
  }
}

// ------------------------------------------------------- o que a pessoa faz

async function ownCurrent(db: Database, accountId: string): Promise<WebSubscription> {
  const sub = await currentSubscription(db, accountId)
  const graceEnd = sub?.paidUntil ? sub.paidUntil.getTime() + (autoRenews(sub) ? GRACE_DAYS * DAY : 0) : 0
  if (!sub || sub.refundedAt || graceEnd <= Date.now()) {
    throw errors.notFound('Assinatura', 'SUBSCRIPTION_NOT_FOUND', { userMessage: 'Você não tem uma assinatura em andamento.' })
  }
  return sub
}

/** Encerra no provedor. Falhou? Fica marcado, e o laço tenta de novo. */
async function stopRenewal(db: Database, sub: WebSubscription): Promise<void> {
  if (sub.providerCancelledAt || sub.method !== 'card') return
  // A pessoa pode excluir a conta logo depois de pagar, antes de a recorrência aparecer.
  const ref = sub.providerRef ?? (await syncSubscription(db, sub.id))?.providerRef
  if (!ref) return
  await cancelSubscription(ref)
  await db.update(webSubscription).set({ providerCancelledAt: new Date() }).where(eq(webSubscription.id, sub.id))
}

export async function cancelRenewal(db: Database, accountId: string): Promise<void> {
  const sub = await ownCurrent(db, accountId)
  if (sub.method === 'pix' || sub.cancelledAt) return
  const [marked] = await db
    .update(webSubscription)
    .set({ cancelledAt: new Date(), nextProductId: null, updatedAt: new Date() })
    .where(eq(webSubscription.id, sub.id))
    .returning()
  await writeRight(db, marked!)
  await stopRenewal(db, marked!).catch(() => undefined)
  await sendNotice(db, marked!, 'cancelled', cancelledMail(marked!.paidUntil!))
}

/** Regrava o direito sem perguntar ao provedor: cancelar tem de valer mesmo com ele fora do ar. */
async function writeRight(db: Database, sub: WebSubscription): Promise<void> {
  const payments = await db.select().from(webPayment).where(eq(webPayment.subscriptionId, sub.id))
  const inherited = sub.startsAfter !== null && sub.paidUntil?.getTime() === sub.startsAfter.getTime()
  const right = entitlementFor(sub, inherited || payments.some((p) => p.status === 'paid'), payments.map((p) => p.status))
  if (!right) return
  await applyPurchase(db, sub.accountId, {
    store: 'web',
    storeRef: sub.id,
    productId: sub.productId,
    autoRenew: autoRenews(sub),
    environment: env.ASAAS_ENVIRONMENT,
    ...right,
  })
}

/** Mensal ↔ anual. O preço novo vale na próxima cobrança; nada é cobrado agora. */
export async function changePlan(db: Database, accountId: string, productId: string): Promise<void> {
  const [plan, sub] = [await findPlan(db, productId), await ownCurrent(db, accountId)]
  if (!autoRenews(sub) || !sub.providerRef) {
    throw errors.conflict('PLAN_CHANGE_UNAVAILABLE', 'Só troca de plano quem renova no cartão', {
      userMessage: 'Esta assinatura não renova sozinha. Quando ela acabar, você escolhe o plano de novo.',
    })
  }
  const next = plan.productId === sub.productId ? null : plan.productId
  if (next === sub.nextProductId) return
  await changeSubscription(sub.providerRef, { amountCents: plan.priceCents, period: plan.period })
  await db.update(webSubscription).set({ nextProductId: next, updatedAt: new Date() }).where(eq(webSubscription.id, sub.id))
}

// ------------------------------------------------------------ trocar o cartão

/** Quanto tempo a página de pagamento do Asaas vale (`minutesToExpire`), com folga. */
const CHECKOUT_REUSE_MS = 55 * 60_000
/** Página pedida há pouco e ainda sem endereço: outro clique está abrindo a mesma. */
const CHECKOUT_OPENING_MS = 60_000

/**
 * Trocar o cartão de quem renova no cartão.
 *
 * O Asaas só troca o cartão de uma recorrência recebendo o número (ou um token
 * feito com ele) pelo nosso servidor, e **o número nunca passa por aqui**. Então
 * a troca é uma contratação nova, numa página do Asaas, do mesmo plano, que só
 * cobra quando o período pago acabar (`startsAfter`): nenhum dia se perde e
 * nada é cobrado antes da hora. Se a renovação já falhou, a primeira cobrança é
 * hoje, no cartão novo, e o período emenda no anterior.
 *
 * A antiga continua valendo até o Asaas confirmar a nova (`finishCardChange`).
 * Clicar de novo devolve a mesma página enquanto ela vale.
 */
export async function startCardChange(db: Database, accountId: string): Promise<{ subscriptionId: string; url: string }> {
  const sub = await ownCurrent(db, accountId)
  if (!autoRenews(sub) || !sub.providerRef) {
    throw errors.conflict('CARD_CHANGE_UNAVAILABLE', 'Só troca o cartão quem renova no cartão', {
      userMessage: 'Esta assinatura não renova no cartão. Quando ela acabar, você escolhe como pagar.',
    })
  }

  // Uma página aberta e paga, cujo aviso ainda não chegou, já fez a troca.
  const recent = await db
    .select()
    .from(webSubscription)
    .where(
      and(
        eq(webSubscription.replacesId, sub.id),
        isNull(webSubscription.paidUntil),
        isNull(webSubscription.cancelledAt),
        sql`${webSubscription.createdAt} > now() - interval '2 hours'`,
      ),
    )
    .orderBy(desc(webSubscription.createdAt))
  for (const row of recent) {
    if (row.checkoutRef && (await syncSubscription(db, row.id))?.paidUntil) {
      throw errors.conflict('CARD_ALREADY_CHANGED', 'A troca de cartão já foi confirmada', {
        userMessage: 'Seu cartão novo já está valendo. Está tudo certo.',
      })
    }
  }
  const age = (row: WebSubscription) => Date.now() - row.createdAt.getTime()
  const reusable = recent.find((row) => row.checkoutUrl && age(row) < CHECKOUT_REUSE_MS)
  if (reusable) return { subscriptionId: reusable.id, url: reusable.checkoutUrl! }
  if (recent.some((row) => !row.checkoutUrl && age(row) < CHECKOUT_OPENING_MS)) {
    throw errors.conflict('CARD_CHANGE_OPENING', 'Outra página de troca está sendo aberta', {
      userMessage: 'Já estamos abrindo a página do cartão. Tente de novo em instantes.',
    })
  }

  // A próxima cobrança é a do plano que vem: se a troca de plano estava marcada, ela segue.
  const plan = await findPlan(db, sub.nextProductId ?? sub.productId)
  const firstDue = new Date(Math.max(sub.paidUntil!.getTime(), Date.now()))
  // A linha nasce antes da página: se a resposta do Asaas se perder, o pagamento ainda acha dono.
  const [row] = await db
    .insert(webSubscription)
    .values({ accountId, productId: sub.productId, nextProductId: sub.nextProductId, method: 'card', startsAfter: sub.paidUntil, replacesId: sub.id })
    .returning()
  const checkout = await createCheckout({
    reference: row!.id,
    name: 'Pinha Cloud',
    description: `Cartão novo para a ${plan.period === 'yearly' ? 'assinatura anual' : 'assinatura mensal'} do Pinha Book. A cobrança começa em ${firstDue.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}.`,
    amountCents: plan.priceCents,
    period: plan.period,
    firstDueOn: localDay(firstDue),
    purpose: 'card_change',
  })
  await db
    .update(webSubscription)
    .set({ checkoutRef: checkout.id, checkoutUrl: checkout.url, updatedAt: new Date() })
    .where(eq(webSubscription.id, row!.id))
  return { subscriptionId: row!.id, url: checkout.url }
}

/**
 * O cartão novo foi confirmado: a recorrência antiga para de renovar, e o que
 * ela ainda tinha em aberto sai do ar. Repetir não muda nada. Se outra troca da
 * mesma assinatura chegou antes, esta é desfeita e o que ela cobrou volta.
 */
async function finishCardChange(db: Database, fresh: WebSubscription): Promise<void> {
  const outcome = await db.transaction(async (tx) => {
    const [old] = await tx.select().from(webSubscription).where(eq(webSubscription.id, fresh.replacesId!)).limit(1).for('update')
    if (!old || old.replacedById === fresh.id) return null
    if (old.replacedById !== null) return { duplicate: true as const }
    const [replaced] = await tx
      .update(webSubscription)
      .set({ replacedById: fresh.id, cancelledAt: old.cancelledAt ?? new Date(), nextProductId: null, updatedAt: new Date() })
      .where(eq(webSubscription.id, old.id))
      .returning()
    return { duplicate: false as const, replaced: replaced! }
  })
  if (!outcome) return

  if (outcome.duplicate) {
    if (fresh.cancelledAt) return
    const paid = await db.select().from(webPayment).where(and(eq(webPayment.subscriptionId, fresh.id), eq(webPayment.status, 'paid')))
    for (const p of paid) await refundPayment(p.id)
    const [undone] = await db
      .update(webSubscription)
      .set({ cancelledAt: new Date(), nextProductId: null, refundedAt: paid.length ? new Date() : null, updatedAt: new Date() })
      .where(eq(webSubscription.id, fresh.id))
      .returning()
    if (paid.length) await db.update(webPayment).set({ status: 'refunding' }).where(and(eq(webPayment.subscriptionId, fresh.id), eq(webPayment.status, 'paid')))
    await writeRight(db, undone!)
    await stopRenewal(db, undone!).catch(() => undefined)
    return
  }

  const { replaced } = outcome
  await writeRight(db, replaced)
  // Asaas fora do ar: o laço insiste em encerrar, e cobrança que escapar volta (`escaped`).
  await stopRenewal(db, replaced).catch(() => undefined)
  const open = await db
    .select({ id: webPayment.id })
    .from(webPayment)
    .where(and(eq(webPayment.subscriptionId, replaced.id), inArray(webPayment.status, ['pending', 'overdue'])))
  for (const p of open) await deletePayment(p.id).catch(() => undefined)
  // Confere a antiga já encerrada: a renovação atrasada paga no meio da troca é devolvida aqui.
  await syncSubscription(db, replaced.id).catch(() => undefined)

  const plan = (await listPlans(db)).find((p) => p.productId === (fresh.nextProductId ?? fresh.productId))
  await sendNotice(
    db,
    fresh,
    'card_changed',
    cardChangedMail({ cardLastDigits: fresh.cardLastDigits, nextChargeOn: fresh.paidUntil!, period: plan?.period ?? null, amountCents: plan?.priceCents ?? null }),
  )
}

/** A contratação e as que ela substituiu por troca de cartão, da mais nova à mais antiga. */
async function lineage(db: Database, sub: WebSubscription): Promise<WebSubscription[]> {
  const chain = [sub]
  for (let at = sub; at.replacesId && chain.length < 50; ) {
    const [previous] = await db.select().from(webSubscription).where(eq(webSubscription.id, at.replacesId)).limit(1)
    if (!previous || previous.accountId !== sub.accountId) break
    chain.push(previous)
    at = previous
  }
  return chain
}

const paymentsOf = async (db: Database, subs: WebSubscription[]) =>
  db.select().from(webPayment).where(inArray(webPayment.subscriptionId, subs.map((s) => s.id)))

function refundableUntil(sub: WebSubscription, payments: WebPayment[]): Date | null {
  const paid = payments.filter((p) => p.paidAt && p.status !== 'pending').sort((a, b) => a.paidAt!.getTime() - b.paidAt!.getTime())
  const first = paid[0]
  if (!first || first.status !== 'paid' || sub.refundedAt) return null
  const until = new Date(first.paidAt!.getTime() + REFUND_DAYS * DAY)
  return until.getTime() > Date.now() ? until : null
}

/** Desistência em até 7 dias da contratação: devolve tudo e encerra na hora. */
export async function refund(db: Database, accountId: string): Promise<void> {
  const sub = await ownCurrent(db, accountId)
  // Trocar o cartão não encurta o prazo: conta o primeiro pagamento da assinatura, em qualquer cartão.
  const chain = await lineage(db, sub)
  const payments = await paymentsOf(db, chain)
  if (!refundableUntil(sub, payments)) {
    throw errors.conflict('REFUND_WINDOW_CLOSED', 'Passou do prazo de arrependimento', {
      userMessage: 'O prazo de 7 dias já passou. Você pode cancelar e usar até o fim do período pago.',
    })
  }
  // O dinheiro primeiro: se a devolução falhar, a assinatura continua valendo.
  try {
    for (const p of payments.filter((x) => x.status === 'paid')) await refundPayment(p.id)
  } catch (cause) {
    // Visto no Sandbox: no Pix, o Asaas devolve do saldo da conta, que tem o valor menos a taxa. Sem saldo, recusa.
    throw new DomainError(502, 'REFUND_FAILED', 'Asaas recusou a devolução', {
      userMessage: 'Não conseguimos fazer a devolução agora. Sua assinatura continua valendo. Tente de novo mais tarde ou escreva para a gente.',
      cause,
    })
  }
  const ids = chain.map((s) => s.id)
  await db.update(webPayment).set({ status: 'refunding' }).where(and(inArray(webPayment.subscriptionId, ids), eq(webPayment.status, 'paid')))
  const rows = await db
    .update(webSubscription)
    .set({ refundedAt: new Date(), cancelledAt: sql`coalesce(${webSubscription.cancelledAt}, now())`, nextProductId: null, updatedAt: new Date() })
    .where(inArray(webSubscription.id, ids))
    .returning()
  for (const row of rows) {
    await writeRight(db, row)
    await stopRenewal(db, row).catch(() => undefined)
  }
  const marked = rows.find((row) => row.id === sub.id)
  const refundedCents = payments.filter((p) => p.status === 'paid').reduce((sum, p) => sum + p.amountCents, 0)
  await sendNotice(db, marked!, 'refunded', refundedMail(refundedCents || null, marked!.method))
}

/** Antes de a conta sumir: nenhuma cobrança nova depois disso, mesmo que o Asaas esteja fora do ar agora. */
export async function cancelAllForAccount(db: Database, accountId: string): Promise<void> {
  const rows = await db
    .update(webSubscription)
    .set({ cancelledAt: sql`coalesce(${webSubscription.cancelledAt}, now())`, nextProductId: null })
    .where(and(eq(webSubscription.accountId, accountId), isNull(webSubscription.providerCancelledAt)))
    .returning()
  for (const sub of rows) {
    await stopRenewal(db, sub).catch(() => undefined)
    // Pix gerado e não pago: sai do ar. Se o Asaas estiver fora, quem pagar depois recebe de volta (`escaped`).
    if (sub.paymentRef && !sub.paidUntil) await deletePayment(sub.paymentRef).catch(() => undefined)
  }
}

// ------------------------------------------------------------------- a tela

export type BillingState = 'none' | 'active' | 'past_due' | 'cancelled' | 'ended' | 'refunded'

export async function billingSummary(db: Database, accountId: string) {
  const sub = await currentSubscription(db, accountId)
  const all = await db.select({ id: webSubscription.id }).from(webSubscription).where(eq(webSubscription.accountId, accountId))
  const payments = all.length
    ? await db
        .select()
        .from(webPayment)
        .where(inArray(webPayment.subscriptionId, all.map((s) => s.id)))
        .orderBy(desc(webPayment.dueOn))
    : []
  const plans = await listPlans(db)
  const open = billingConfigured() && plans.length > 0
  const history = payments
    .filter((p) => p.status !== 'pending' && p.status !== 'overdue')
    .map((p) => ({
      id: p.id,
      productId: p.productId,
      amountCents: p.amountCents,
      status: p.status,
      paidAt: p.paidAt?.toISOString() ?? null,
      receiptUrl: p.receiptUrl,
    }))
  if (!sub || !sub.paidUntil) return { open, plans, state: 'none' as BillingState, subscription: null, payments: history }

  const mine = payments.filter((p) => p.subscriptionId === sub.id)
  // Depois de trocar o cartão, a assinatura é a mesma: começo e prazo de devolução vêm de toda a cadeia.
  const chainIds = new Set((await lineage(db, sub)).map((s) => s.id))
  const whole = payments.filter((p) => chainIds.has(p.subscriptionId))
  const overdue = mine.find((p) => p.status === 'overdue')
  const now = Date.now()
  const renews = autoRenews(sub)
  const state: BillingState = sub.refundedAt
    ? 'refunded'
    : mine.some((p) => p.status === 'disputed') || sub.paidUntil.getTime() + (renews ? GRACE_DAYS * DAY : 0) <= now
      ? 'ended'
      : renews && (overdue || sub.paidUntil.getTime() <= now)
        ? 'past_due'
        : sub.cancelledAt
          ? 'cancelled'
          : 'active'
  return {
    open,
    plans,
    state,
    subscription: {
      productId: sub.productId,
      nextProductId: sub.nextProductId,
      method: sub.method,
      cardLastDigits: sub.cardLastDigits,
      startedAt: whole.map((p) => p.paidAt).filter(Boolean).sort((a, b) => a!.getTime() - b!.getTime())[0]?.toISOString() ?? null,
      paidUntil: sub.paidUntil.toISOString(),
      renews,
      /** Fim da tolerância, quando a renovação falhou. */
      graceUntil: state === 'past_due' ? new Date(sub.paidUntil.getTime() + GRACE_DAYS * DAY).toISOString() : null,
      payUrl: state === 'past_due' ? (overdue?.payUrl ?? null) : null,
      refundableUntil: refundableUntil(sub, whole)?.toISOString() ?? null,
      cloudReadableUntil: new Date(sub.paidUntil.getTime() + env.CLOUD_GRACE_DAYS * DAY).toISOString(),
    },
    payments: history,
  }
}

/** A volta da página de pagamento: confere na hora, sem esperar o aviso. */
export async function checkoutStatus(db: Database, accountId: string, id: string): Promise<'paid' | 'waiting'> {
  const [own] = await db
    .select({ id: webSubscription.id })
    .from(webSubscription)
    .where(and(eq(webSubscription.id, id), eq(webSubscription.accountId, accountId)))
    .limit(1)
  if (!own) throw errors.notFound('Contratação', 'CHECKOUT_NOT_FOUND')
  const sub = await syncSubscription(db, id)
  return sub?.paidUntil ? 'paid' : 'waiting'
}

/** Um aviso do Asaas: acha de quem é e confere. Aviso de outra coisa é ignorado. */
export async function syncByReference(
  db: Database,
  refs: { checkout?: string | null; subscription?: string | null; payment?: string | null },
): Promise<boolean> {
  for (const [column, value] of [
    [webSubscription.providerRef, refs.subscription],
    [webSubscription.checkoutRef, refs.checkout],
    [webSubscription.paymentRef, refs.payment],
  ] as const) {
    if (!value) continue
    const [row] = await db.select({ id: webSubscription.id }).from(webSubscription).where(eq(column, value)).limit(1)
    if (row) {
      await syncSubscription(db, row.id)
      return true
    }
  }
  return false
}

// -------------------------------------------------------------------- avisos

/** Manda uma vez só. A marca vem antes do envio e sai se ele falhar. */
async function sendNotice(db: Database, sub: WebSubscription, kind: string, mail: Mail): Promise<void> {
  if (!env.RESEND_API_KEY || !sub.accountId) return
  const to = await emailOf(db, sub.accountId)
  if (!to) return
  const [fresh] = await db.insert(billingNotice).values({ subscriptionId: sub.id, kind }).onConflictDoNothing().returning()
  if (!fresh) return
  try {
    await sendMail(to, mail)
  } catch {
    await db.delete(billingNotice).where(and(eq(billingNotice.subscriptionId, sub.id), eq(billingNotice.kind, kind)))
  }
}

async function notify(db: Database, sub: WebSubscription, covered: boolean): Promise<void> {
  if (!covered || !sub.paidUntil || sub.refundedAt) return
  // Quem só trocou o cartão já recebeu as boas-vindas: o aviso dela é `card_changed`.
  if (!sub.replacesId) await sendNotice(db, sub, 'activated', await welcomeFor(db, sub))
  const [overdue] = await db
    .select()
    .from(webPayment)
    .where(and(eq(webPayment.subscriptionId, sub.id), eq(webPayment.status, 'overdue')))
    .limit(1)
  if (overdue && autoRenews(sub)) {
    await sendNotice(db, sub, `payment_failed:${overdue.id}`, paymentFailedMail(new Date(sub.paidUntil.getTime() + GRACE_DAYS * DAY)))
  }
}

/** O recibo do e-mail de boas-vindas: o plano e o último valor pago. */
async function welcomeFor(db: Database, sub: WebSubscription): Promise<Mail> {
  const plan = (await listPlans(db)).find((p) => p.productId === sub.productId)
  const [paid] = await db
    .select({ amountCents: webPayment.amountCents })
    .from(webPayment)
    .where(and(eq(webPayment.subscriptionId, sub.id), eq(webPayment.status, 'paid')))
    .orderBy(desc(webPayment.paidAt))
    .limit(1)
  return welcomeMail({
    until: sub.paidUntil!,
    renews: autoRenews(sub),
    period: plan?.period ?? null,
    amountCents: paid?.amountCents ?? plan?.priceCents ?? null,
    method: sub.method,
    cardLastDigits: sub.cardLastDigits,
  })
}

/** Anual: avisa 30 e 7 dias antes de renovar (cartão) ou de acabar (Pix). */
export async function sendRenewalNotices(db: Database): Promise<number> {
  if (!env.RESEND_API_KEY) return 0
  const plans = await listPlans(db)
  const yearly = plans.filter((p) => p.period === 'yearly').map((p) => p.productId)
  if (yearly.length === 0) return 0
  const due = await db
    .select()
    .from(webSubscription)
    .where(
      and(
        inArray(webSubscription.productId, yearly),
        isNull(webSubscription.cancelledAt),
        sql`${webSubscription.paidUntil} between now() and now() + interval '30 days'`,
      ),
    )
  for (const sub of due) {
    const days = (sub.paidUntil!.getTime() - Date.now()) / DAY <= 7 ? 7 : 30
    const next = plans.find((p) => p.productId === (sub.nextProductId ?? sub.productId))!
    await sendNotice(db, sub, `renewal_${days}:${localDay(sub.paidUntil!)}`, renewalMail({ at: sub.paidUntil!, daysLeft: days, renews: autoRenews(sub), period: next.period, amountCents: next.priceCents, cardLastDigits: sub.cardLastDigits }))
  }
  return due.length
}

/** O laço: insiste nos cancelamentos e confere o que não é visto há um dia. */
export async function reconcileBilling(db: Database): Promise<number> {
  if (!billingConfigured()) return 0
  const pendingCancels = await db
    .select()
    .from(webSubscription)
    .where(and(isNotNull(webSubscription.cancelledAt), isNull(webSubscription.providerCancelledAt), eq(webSubscription.method, 'card'), isNotNull(webSubscription.checkoutRef)))
    .limit(100)
  let done = 0
  for (const sub of pendingCancels) {
    await stopRenewal(db, sub).then(() => done++, () => undefined)
  }

  const stale = await db
    .select({ id: webSubscription.id })
    .from(webSubscription)
    .where(
      sql`(${webSubscription.checkoutRef} is not null or ${webSubscription.paymentRef} is not null)
          and (${webSubscription.lastSyncedAt} is null or ${webSubscription.lastSyncedAt} < now() - interval '20 hours')
          and (${webSubscription.paidUntil} > now() - interval '30 days'
               or (${webSubscription.paidUntil} is null and ${webSubscription.createdAt} > now() - interval '3 days'))`,
    )
    .limit(200)
  for (const sub of stale) {
    await syncSubscription(db, sub.id).then(() => done++, () => undefined)
  }
  return done
}
