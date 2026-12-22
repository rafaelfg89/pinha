/** A assinatura do site: o que libera, o que encerra e o que nunca pode acontecer. */
import { after, before, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { eq, inArray } from 'drizzle-orm'
import { closeConnection, db } from '../db/client.ts'
import { account, entitlement, storeProduct, webPayment, webSubscription } from '../db/schema.ts'
import { DomainError } from '../lib/http.ts'
import { encrypt } from '../lib/crypto.ts'
import { localDay } from '../lib/localDay.ts'
import { replaceOutbound } from '../lib/outbound.ts'
import { createServer } from '../server.ts'
import { testCpf } from '../test/cpf.ts'
import { FakeAsaas } from '../test/fakeAsaas.ts'
import { cleanupAccounts, deleteAccountRow, googleToken, installProviderKeys, makeAccount, trackAccount } from '../test/helpers.ts'
import { deleteAccount } from './account.ts'
import {
  addPeriod,
  billingSummary,
  cancelRenewal,
  changePlan,
  checkoutStatus,
  coverageEnd,
  pixToPay,
  reconcileBilling,
  refund,
  sendRenewalNotices,
  startCardChange,
  startCheckout,
  startPix,
  syncByReference,
  syncSubscription,
} from './billing.ts'
import { cloudAccess } from './entitlements.ts'

const YEARLY = 'pinha_cloud_yearly'
const MONTHLY = 'pinha_cloud_monthly'
const DAY = 86_400_000
const code = (c: string) => (e: unknown) => e instanceof DomainError && e.code === c
const daysAgo = (n: number) => localDay(new Date(Date.now() - n * DAY))
const subs: string[] = []

let asaas: FakeAsaas
let mails: Array<{ to: string[]; subject: string }>
let restore: typeof fetch

async function buyer(): Promise<string> {
  const id = await makeAccount()
  await db.update(account).set({ emailEncrypted: encrypt('ana@exemplo.test') }).where(eq(account.id, id))
  return id
}

async function checkout(accountId: string, productId = YEARLY) {
  const { subscriptionId } = await startCheckout(db, accountId, { productId })
  subs.push(subscriptionId)
  const [row] = await db.select().from(webSubscription).where(eq(webSubscription.id, subscriptionId))
  return { id: subscriptionId, checkoutRef: row!.checkoutRef! }
}

async function pixOrder(accountId: string, productId = YEARLY) {
  const { subscriptionId } = await startPix(db, accountId, { productId, name: '  Ana   Souza ', cpf: testCpf() })
  subs.push(subscriptionId)
  const [row] = await db.select().from(webSubscription).where(eq(webSubscription.id, subscriptionId))
  return { id: subscriptionId, paymentRef: row!.paymentRef! }
}

/** Contrata e paga em `on`. */
async function subscribed(productId = YEARLY, method: 'card' | 'pix' = 'card', on = daysAgo(0)) {
  const accountId = await buyer()
  if (method === 'pix') {
    const order = await pixOrder(accountId, productId)
    const payment = asaas.payPix(order.paymentRef, on)
    await syncSubscription(db, order.id)
    return { accountId, id: order.id, payment, providerRef: '' }
  }
  const order = await checkout(accountId, productId)
  const payment = asaas.pay(order.checkoutRef, { on })
  const sub = await syncSubscription(db, order.id)
  return { accountId, ...order, payment, providerRef: sub!.providerRef! }
}

before(async () => {
  await db
    .insert(storeProduct)
    .values([
      { store: 'web', productId: YEARLY, period: 'yearly', priceCents: 5990 },
      { store: 'web', productId: MONTHLY, period: 'monthly', priceCents: 790 },
    ])
    .onConflictDoUpdate({ target: [storeProduct.store, storeProduct.productId], set: { active: true } })
})

beforeEach(() => {
  asaas = new FakeAsaas()
  mails = []
  const previous = replaceOutbound(asaas.fetch(mails) as typeof fetch)
  restore ??= previous
})

after(async () => {
  replaceOutbound(restore)
  if (subs.length) {
    await db.delete(entitlement).where(inArray(entitlement.storeRef, subs))
    await db.delete(webSubscription).where(inArray(webSubscription.id, subs))
  }
  await cleanupAccounts()
  await closeConnection()
})

describe('contas de data', () => {
  it('31 de janeiro mais um mês é o fim de fevereiro', () => {
    assert.equal(addPeriod(new Date('2027-01-31T15:00:00Z'), 'monthly').toISOString().slice(0, 10), '2027-02-28')
    assert.equal(addPeriod(new Date('2028-02-29T15:00:00Z'), 'yearly').toISOString().slice(0, 10), '2029-02-28')
  })

  it('atraso dentro da tolerância não ganha dias; depois dela recomeça', () => {
    const at = (d: string) => ({ paidAt: new Date(`${d}T15:00:00Z`), period: 'monthly' as const })
    assert.equal(coverageEnd([at('2027-01-10'), at('2027-02-14')], null)!.toISOString().slice(0, 10), '2027-03-10')
    assert.equal(coverageEnd([at('2027-01-10'), at('2027-04-20')], null)!.toISOString().slice(0, 10), '2027-05-20')
  })
})

describe('contratar', () => {
  it('abrir a página de pagamento não libera nada; pagar libera', async () => {
    const accountId = await buyer()
    const order = await checkout(accountId)
    assert.equal(await checkoutStatus(db, accountId, order.id), 'waiting')
    assert.equal((await cloudAccess(db, accountId)).mode, 'none')

    asaas.pay(order.checkoutRef)
    assert.equal(await checkoutStatus(db, accountId, order.id), 'paid')
    assert.equal((await cloudAccess(db, accountId)).mode, 'full')

    const summary = await billingSummary(db, accountId)
    assert.equal(summary.state, 'active')
    assert.equal(summary.subscription!.renews, true)
    assert.equal(summary.subscription!.cardLastDigits, '4821')
    assert.equal(summary.subscription!.paidUntil.slice(0, 10), addPeriod(new Date(), 'yearly').toISOString().slice(0, 10))
    assert.equal(summary.payments.length, 1)
  })

  it('conferir de novo não soma tempo nem repete o e-mail', async () => {
    const { accountId, id } = await subscribed()
    const first = (await billingSummary(db, accountId)).subscription!.paidUntil
    await syncSubscription(db, id)
    await syncSubscription(db, id)
    assert.equal((await billingSummary(db, accountId)).subscription!.paidUntil, first)
    assert.deepEqual(mails.map((m) => m.subject), ['Sua Pinha Cloud está pronta'])
  })

  it('Pix vale um ano, não renova e não aceita plano mensal', async () => {
    const { accountId } = await subscribed(YEARLY, 'pix')
    const summary = await billingSummary(db, accountId)
    assert.equal(summary.subscription!.renews, false)
    await assert.rejects(startPix(db, await buyer(), { productId: MONTHLY, name: 'Ana Souza', cpf: testCpf() }), code('PIX_YEARLY_ONLY'))
  })

  it('quem está em dia não contrata duas vezes', async () => {
    const { accountId } = await subscribed()
    await assert.rejects(startCheckout(db, accountId, { productId: YEARLY }), code('ALREADY_SUBSCRIBED'))
  })

  it('uma conta não consulta a contratação de outra', async () => {
    const { id } = await subscribed()
    await assert.rejects(checkoutStatus(db, await buyer(), id), code('CHECKOUT_NOT_FOUND'))
  })

  it('filtro ignorado pelo provedor não traz cobrança alheia', async () => {
    const accountId = await buyer()
    const order = await checkout(accountId)
    const other = await subscribed()
    const real = asaas.handle.bind(asaas)
    asaas.handle = (method, url, body) =>
      method === 'GET' ? { status: 200, json: { data: [...asaas.payments.values()] } } : real(method, url, body)
    assert.equal(await checkoutStatus(db, accountId, order.id), 'waiting')
    assert.ok(other.id)
  })
})

describe('renovar', () => {
  it('cobrança paga soma um período; recusada dá 7 dias; depois disso acaba', async () => {
    const paid = await subscribed(MONTHLY, 'card', daysAgo(31))
    asaas.renew(paid.providerRef, daysAgo(0))
    await syncByReference(db, { subscription: paid.providerRef })
    assert.equal((await billingSummary(db, paid.accountId)).state, 'active')

    const late = await subscribed(MONTHLY, 'card', daysAgo(33))
    asaas.renew(late.providerRef, daysAgo(2), 'OVERDUE')
    await syncByReference(db, { subscription: late.providerRef })
    const summary = await billingSummary(db, late.accountId)
    assert.equal(summary.state, 'past_due')
    assert.match(summary.subscription!.payUrl!, /^https:\/\/www\.asaas\.com\/i\//)
    assert.equal((await cloudAccess(db, late.accountId)).mode, 'full')
    assert.ok(mails.some((m) => m.subject.includes('não passou')))

    const lost = await subscribed(MONTHLY, 'card', daysAgo(45))
    assert.equal((await billingSummary(db, lost.accountId)).state, 'ended')
    assert.equal((await cloudAccess(db, lost.accountId)).mode, 'read_only')
  })

  it('troca de plano vale na próxima cobrança, sem cobrar agora', async () => {
    const { accountId, providerRef } = await subscribed(MONTHLY, 'card', daysAgo(31))
    await changePlan(db, accountId, YEARLY)
    const before = await billingSummary(db, accountId)
    assert.equal(before.subscription!.productId, MONTHLY)
    assert.equal(before.subscription!.nextProductId, YEARLY)
    assert.equal(before.payments.length, 1)

    asaas.renew(providerRef, daysAgo(0))
    await syncByReference(db, { subscription: providerRef })
    const later = await billingSummary(db, accountId)
    assert.equal(later.subscription!.productId, YEARLY)
    assert.equal(later.subscription!.nextProductId, null)
    assert.ok(new Date(later.subscription!.paidUntil).getTime() > Date.now() + 360 * DAY)
  })

  it('avisa antes de renovar o anual, uma vez só', async () => {
    const { accountId } = await subscribed(YEARLY, 'card', daysAgo(340))
    mails.length = 0
    await sendRenewalNotices(db)
    await sendRenewalNotices(db)
    assert.equal(mails.filter((m) => m.subject.includes('renova em')).length, 1)
    assert.ok(accountId)
  })
})

describe('cancelar e devolver', () => {
  it('cancelou: não renova, usa até o fim e pode assinar de novo sem perder dias', async () => {
    const { accountId, providerRef } = await subscribed()
    await cancelRenewal(db, accountId)
    assert.equal(asaas.subscriptions.get(providerRef)!.deleted, true)
    const summary = await billingSummary(db, accountId)
    assert.equal(summary.state, 'cancelled')
    assert.equal((await cloudAccess(db, accountId)).mode, 'full')

    // No cartão, a primeira cobrança espera o período pago acabar.
    const again = await checkout(accountId)
    const charge = asaas.pay(again.checkoutRef)
    assert.equal(charge.status, 'PENDING')
    assert.equal(charge.dueDate, localDay(new Date(summary.subscription!.paidUntil)))
    assert.equal(await checkoutStatus(db, accountId, again.id), 'paid')
    const next = await billingSummary(db, accountId)
    assert.equal(next.state, 'active')
    assert.equal(next.subscription!.renews, true)
    assert.equal(next.subscription!.paidUntil, summary.subscription!.paidUntil)
    assert.equal(next.payments.length, 1)

    // Cancelar de novo, antes dessa cobrança, também vale na hora.
    await cancelRenewal(db, accountId)
    assert.equal((await billingSummary(db, accountId)).state, 'cancelled')
    assert.equal((await cloudAccess(db, accountId)).mode, 'full')
  })

  it('no Pix, quem volta paga agora e soma um ano', async () => {
    const { accountId } = await subscribed()
    await cancelRenewal(db, accountId)
    const again = await pixOrder(accountId)
    asaas.payPix(again.paymentRef)
    await syncByReference(db, { payment: again.paymentRef })
    const next = await billingSummary(db, accountId)
    assert.equal(next.state, 'active')
    assert.ok(new Date(next.subscription!.paidUntil).getTime() > Date.now() + 725 * DAY)
  })

  it('cancelar vale com o provedor fora do ar, e o laço insiste', async () => {
    const { accountId, providerRef } = await subscribed()
    asaas.down = true
    await cancelRenewal(db, accountId)
    assert.equal((await billingSummary(db, accountId)).state, 'cancelled')
    assert.equal(asaas.subscriptions.get(providerRef)!.deleted, false)
    asaas.down = false
    await reconcileBilling(db)
    assert.equal(asaas.subscriptions.get(providerRef)!.deleted, true)
  })

  it('cobrança que escapa depois do cancelamento é devolvida e não estende', async () => {
    const { accountId, id, providerRef } = await subscribed(MONTHLY, 'card', daysAgo(31))
    await db.update(webSubscription).set({ cancelledAt: new Date(Date.now() - 5 * DAY) }).where(eq(webSubscription.id, id))
    const extra = asaas.renew(providerRef, daysAgo(0))
    await syncByReference(db, { subscription: providerRef })
    assert.equal(asaas.payments.get(extra.id)!.status, 'REFUNDED')
    assert.equal((await billingSummary(db, accountId)).state, 'ended')
  })

  it('devolve em até 7 dias e encerra; depois do prazo, recusa', async () => {
    const { accountId, payment, providerRef } = await subscribed()
    await refund(db, accountId)
    assert.equal(asaas.payments.get(payment.id)!.status, 'REFUNDED')
    assert.equal(asaas.subscriptions.get(providerRef)!.deleted, true)
    assert.equal((await billingSummary(db, accountId)).state, 'refunded')
    assert.notEqual((await cloudAccess(db, accountId)).mode, 'full')

    const old = await subscribed(YEARLY, 'card', daysAgo(9))
    await assert.rejects(refund(db, old.accountId), code('REFUND_WINDOW_CLOSED'))
  })

  it('devolução que falha não tira o acesso', async () => {
    const { accountId } = await subscribed()
    asaas.down = true
    await assert.rejects(refund(db, accountId), code('REFUND_FAILED'))
    assert.equal((await cloudAccess(db, accountId)).mode, 'full')
  })

  it('devolução feita no painel do Asaas também encerra', async () => {
    const { accountId, id, payment } = await subscribed()
    asaas.payments.get(payment.id)!.status = 'REFUNDED'
    await syncSubscription(db, id)
    assert.equal((await billingSummary(db, accountId)).state, 'refunded')
  })

  it('contestação no cartão suspende', async () => {
    const { accountId, id, payment } = await subscribed()
    asaas.payments.get(payment.id)!.status = 'CHARGEBACK_REQUESTED'
    await syncSubscription(db, id)
    assert.notEqual((await cloudAccess(db, accountId)).mode, 'full')
  })
})

describe('trocar o cartão', () => {
  /** Abre a página do cartão novo e devolve a contratação nova. */
  async function cardChange(accountId: string) {
    const { subscriptionId, url } = await startCardChange(db, accountId)
    if (!subs.includes(subscriptionId)) subs.push(subscriptionId)
    const [row] = await db.select().from(webSubscription).where(eq(webSubscription.id, subscriptionId))
    return { id: subscriptionId, url, checkoutRef: row!.checkoutRef! }
  }

  it('o cartão novo só cobra quando o período pago acabar; a recorrência antiga para', async () => {
    const { accountId, providerRef } = await subscribed()
    const before = await billingSummary(db, accountId)
    mails.length = 0

    const change = await cardChange(accountId)
    // Clicar de novo devolve a mesma página: uma recorrência nova por vez.
    assert.deepEqual(await cardChange(accountId), change)
    assert.equal(asaas.checkouts.size, 2)
    assert.match(change.url, /^https:\/\/www\.asaas\.com\//)
    assert.match(asaas.checkouts.get(change.checkoutRef)!.successUrl, /purpose=card/)

    // Página aberta e não paga: nada muda.
    assert.equal(await checkoutStatus(db, accountId, change.id), 'waiting')
    assert.equal(asaas.subscriptions.get(providerRef)!.deleted, false)
    assert.equal((await billingSummary(db, accountId)).subscription!.cardLastDigits, '4821')

    const charge = asaas.pay(change.checkoutRef, { card: '1111' })
    assert.equal(charge.status, 'PENDING')
    assert.equal(charge.dueDate, localDay(new Date(before.subscription!.paidUntil)))
    assert.equal(await checkoutStatus(db, accountId, change.id), 'paid')

    assert.equal(asaas.subscriptions.get(providerRef)!.deleted, true)
    const after = await billingSummary(db, accountId)
    assert.equal(after.state, 'active')
    assert.equal(after.subscription!.renews, true)
    assert.equal(after.subscription!.cardLastDigits, '1111')
    assert.equal(after.subscription!.paidUntil, before.subscription!.paidUntil)
    assert.equal(after.subscription!.startedAt, before.subscription!.startedAt)
    assert.ok(after.subscription!.refundableUntil, 'trocar o cartão não tira o direito de desistir')
    assert.equal(after.payments.length, 1)
    assert.equal((await cloudAccess(db, accountId)).mode, 'full')

    // Conferir de novo não repete nada.
    await syncSubscription(db, change.id)
    await syncByReference(db, { checkout: change.checkoutRef })
    assert.deepEqual(mails.map((m) => m.subject), ['Cartão trocado'])
    await assert.rejects(startCheckout(db, accountId, { productId: YEARLY }), code('ALREADY_SUBSCRIBED'))
  })

  it('renovação recusada: o cartão novo paga agora, emenda no período, e a cobrança antiga sai do ar', async () => {
    const late = await subscribed(MONTHLY, 'card', daysAgo(33))
    const overdue = asaas.renew(late.providerRef, daysAgo(2), 'OVERDUE')
    await syncByReference(db, { subscription: late.providerRef })
    const before = await billingSummary(db, late.accountId)
    assert.equal(before.state, 'past_due')

    const change = await cardChange(late.accountId)
    const charge = asaas.pay(change.checkoutRef, { card: '2222' })
    assert.equal(charge.status, 'CONFIRMED')
    await syncByReference(db, { checkout: change.checkoutRef })

    assert.equal(asaas.payments.get(overdue.id)!.deleted, true)
    assert.equal(asaas.subscriptions.get(late.providerRef)!.deleted, true)
    const after = await billingSummary(db, late.accountId)
    assert.equal(after.state, 'active')
    assert.equal(after.subscription!.payUrl, null)
    assert.equal(after.subscription!.paidUntil.slice(0, 10), addPeriod(new Date(before.subscription!.paidUntil), 'monthly').toISOString().slice(0, 10))
  })

  it('a renovação antiga paga no meio da troca volta, e o período não conta duas vezes', async () => {
    const late = await subscribed(MONTHLY, 'card', daysAgo(33))
    const overdue = asaas.renew(late.providerRef, daysAgo(2), 'OVERDUE')
    await syncByReference(db, { subscription: late.providerRef })
    const before = await billingSummary(db, late.accountId)

    const change = await cardChange(late.accountId)
    // Pagou a fatura antiga em outra aba, e o cartão novo também, antes de qualquer aviso.
    Object.assign(asaas.payments.get(overdue.id)!, { status: 'RECEIVED', confirmedDate: daysAgo(0) })
    asaas.pay(change.checkoutRef)
    await syncByReference(db, { checkout: change.checkoutRef })

    assert.equal(asaas.payments.get(overdue.id)!.status, 'REFUNDED')
    const after = await billingSummary(db, late.accountId)
    assert.equal(after.subscription!.paidUntil.slice(0, 10), addPeriod(new Date(before.subscription!.paidUntil), 'monthly').toISOString().slice(0, 10))
  })

  it('só uma troca vale; a que chega depois é desfeita e não cobra', async () => {
    const { accountId, providerRef } = await subscribed()
    const first = await cardChange(accountId)
    // A primeira página venceu sem aviso; a pessoa abriu outra e pagou as duas.
    await db.update(webSubscription).set({ createdAt: new Date(Date.now() - 70 * 60_000) }).where(eq(webSubscription.id, first.id))
    const second = await cardChange(accountId)
    assert.notEqual(second.id, first.id)
    asaas.pay(first.checkoutRef, { card: '1111' })
    asaas.pay(second.checkoutRef, { card: '3333' })

    await syncByReference(db, { checkout: first.checkoutRef })
    await syncByReference(db, { checkout: second.checkoutRef })
    const row = async (id: string) => (await db.select().from(webSubscription).where(eq(webSubscription.id, id)))[0]!
    const [a, b] = [await row(first.id), await row(second.id)]
    assert.equal(asaas.subscriptions.get(providerRef)!.deleted, true)
    assert.equal(asaas.subscriptions.get(a.providerRef!)!.deleted, false)
    assert.equal(asaas.subscriptions.get(b.providerRef!)!.deleted, true)
    const live = [...asaas.payments.values()].filter((p) => !p.deleted && p.subscription && [a.providerRef, b.providerRef].includes(p.subscription))
    assert.deepEqual(live.map((p) => p.subscription), [a.providerRef])
    assert.equal((await billingSummary(db, accountId)).subscription!.cardLastDigits, '1111')
  })

  it('a troca que cobrou na hora e chegou depois tem o valor devolvido', async () => {
    const late = await subscribed(MONTHLY, 'card', daysAgo(33))
    asaas.renew(late.providerRef, daysAgo(2), 'OVERDUE')
    await syncByReference(db, { subscription: late.providerRef })
    const first = await cardChange(late.accountId)
    await db.update(webSubscription).set({ createdAt: new Date(Date.now() - 70 * 60_000) }).where(eq(webSubscription.id, first.id))
    const second = await cardChange(late.accountId)
    asaas.pay(first.checkoutRef)
    const extra = asaas.pay(second.checkoutRef)
    await syncByReference(db, { checkout: first.checkoutRef })
    await syncByReference(db, { checkout: second.checkoutRef })
    assert.equal(asaas.payments.get(extra.id)!.status, 'REFUNDED')
    assert.equal((await billingSummary(db, late.accountId)).state, 'active')
    assert.equal((await cloudAccess(db, late.accountId)).mode, 'full')
  })

  it('desistir em 7 dias depois da troca devolve o primeiro pagamento e encerra tudo', async () => {
    const { accountId, payment, providerRef } = await subscribed()
    const change = await cardChange(accountId)
    asaas.pay(change.checkoutRef, { card: '1111' })
    await checkoutStatus(db, accountId, change.id)
    await refund(db, accountId)
    assert.equal(asaas.payments.get(payment.id)!.status, 'REFUNDED')
    const [row] = await db.select().from(webSubscription).where(eq(webSubscription.id, change.id))
    assert.equal(asaas.subscriptions.get(providerRef)!.deleted, true)
    assert.equal(asaas.subscriptions.get(row!.providerRef!)!.deleted, true)
    assert.equal((await billingSummary(db, accountId)).state, 'refunded')
    assert.notEqual((await cloudAccess(db, accountId)).mode, 'full')
  })

  it('Pix, cancelada ou sem assinatura: não há cartão para trocar', async () => {
    const pix = await subscribed(YEARLY, 'pix')
    await assert.rejects(startCardChange(db, pix.accountId), code('CARD_CHANGE_UNAVAILABLE'))
    const card = await subscribed()
    await cancelRenewal(db, card.accountId)
    await assert.rejects(startCardChange(db, card.accountId), code('CARD_CHANGE_UNAVAILABLE'))
    await assert.rejects(startCardChange(db, await buyer()), code('SUBSCRIPTION_NOT_FOUND'))
    assert.equal([...asaas.checkouts.values()].filter((c) => c.successUrl.includes('purpose=card')).length, 0)
  })
})

describe('excluir a conta', () => {
  it('cancela a cobrança junto, e o registro fica sem dono', async () => {
    const { accountId, id, providerRef } = await subscribed()
    await deleteAccount(db, accountId, 'app')
    assert.equal(asaas.subscriptions.get(providerRef)!.deleted, true)
    const [row] = await db.select().from(webSubscription).where(eq(webSubscription.id, id))
    assert.equal(row!.accountId, null)
    assert.equal((await db.select().from(webPayment).where(eq(webPayment.subscriptionId, id))).length, 1)
  })

  it('pagar numa página aberta por conta já excluída devolve o dinheiro', async () => {
    const accountId = await buyer()
    const order = await checkout(accountId)
    await deleteAccount(db, accountId, 'app')
    const payment = asaas.pay(order.checkoutRef)
    await syncByReference(db, { checkout: order.checkoutRef })
    assert.equal(asaas.payments.get(payment.id)!.status, 'REFUNDED')
    await deleteAccountRow(accountId)
  })

  it('Pix gerado e não pago sai do ar; com o Asaas fora, quem pagar depois recebe de volta', async () => {
    const first = await buyer()
    const open = await pixOrder(first)
    await deleteAccount(db, first, 'app')
    assert.equal(asaas.payments.get(open.paymentRef)!.deleted, true)
    await deleteAccountRow(first)

    const second = await buyer()
    const late = await pixOrder(second)
    asaas.down = true
    await deleteAccount(db, second, 'app')
    asaas.down = false
    asaas.payPix(late.paymentRef)
    await syncByReference(db, { payment: late.paymentRef })
    assert.equal(asaas.payments.get(late.paymentRef)!.status, 'REFUNDED')
    await deleteAccountRow(second)
  })
})

describe('Pix na nossa tela', () => {
  it('o código é só da própria conta, e o CPF fica só no Asaas', async () => {
    const accountId = await buyer()
    const order = await pixOrder(accountId)
    const toPay = await pixToPay(db, accountId, order.id)
    assert.equal(toPay.status, 'waiting')
    if (toPay.status === 'waiting') {
      assert.equal(toPay.amountCents, 5990)
      assert.ok(toPay.code.startsWith('000201'))
      assert.ok(toPay.image.length > 0)
    }
    await assert.rejects(pixToPay(db, await buyer(), order.id), code('PIX_NOT_FOUND'))

    const [customer] = [...asaas.customers.values()]
    const [owner] = await db.select({ pseudonym: account.pseudonym }).from(account).where(eq(account.id, accountId))
    // O Asaas guarda o pseudônimo, que o backoffice também mostra; o id interno não sai daqui.
    assert.deepEqual(customer, { name: 'Ana Souza', cpfCnpj: testCpf(), email: 'ana@exemplo.test', notificationDisabled: true, externalReference: owner!.pseudonym })
    assert.ok(!JSON.stringify([...asaas.customers.values()]).includes(accountId), 'o id interno da conta não vai para o Asaas')
    assert.equal(asaas.payments.get(order.paymentRef)!.externalReference, order.id)
    const [row] = await db.select().from(webSubscription).where(eq(webSubscription.id, order.id))
    assert.ok(!JSON.stringify(row).includes(testCpf()), 'o CPF não pode ficar no banco')

    asaas.payPix(order.paymentRef)
    assert.equal(await checkoutStatus(db, accountId, order.id), 'paid')
    assert.deepEqual(await pixToPay(db, accountId, order.id), { status: 'paid' })
    assert.equal((await cloudAccess(db, accountId)).mode, 'full')
  })

  it('CPF que não fecha a conta nem chega ao Asaas', async () => {
    const accountId = await buyer()
    const wrong = testCpf().slice(0, 10) + ((Number(testCpf()[10]) + 1) % 10)
    await assert.rejects(startPix(db, accountId, { productId: YEARLY, name: 'Ana Souza', cpf: wrong }), code('CPF_INVALID'))
    await assert.rejects(startPix(db, accountId, { productId: YEARLY, name: ' A ', cpf: testCpf() }), code('NAME_INVALID'))
    assert.deepEqual(asaas.calls, [])
  })

  it('gerar outro Pix tira do ar o anterior; se o anterior já foi pago, não cobra de novo', async () => {
    const accountId = await buyer()
    const first = await pixOrder(accountId)
    const second = await pixOrder(accountId)
    assert.equal(asaas.payments.get(first.paymentRef)!.deleted, true)
    await assert.rejects(pixToPay(db, accountId, first.id), code('PIX_NOT_FOUND'))

    // Pagou o segundo, o aviso ainda não chegou, e pediu um terceiro.
    asaas.payPix(second.paymentRef)
    await assert.rejects(startPix(db, accountId, { productId: YEARLY, name: 'Ana Souza', cpf: testCpf() }), code('ALREADY_SUBSCRIBED'))
    assert.equal((await billingSummary(db, accountId)).state, 'active')
  })

  it('sem código Pix, o Pix nem começa e nada fica aberto para pagar', async () => {
    const accountId = await buyer()
    asaas.pixKey = false
    await assert.rejects(startPix(db, accountId, { productId: YEARLY, name: 'Ana Souza', cpf: testCpf() }), code('PIX_UNAVAILABLE'))
    const open = [...asaas.payments.values()].filter((p) => p.billingType === 'PIX' && !p.deleted)
    assert.deepEqual(open, [])
    const rows = await db.select().from(webSubscription).where(eq(webSubscription.accountId, accountId))
    subs.push(...rows.map((r) => r.id))
    assert.ok(rows.every((r) => r.cancelledAt !== null))
  })

  it('o aviso do Asaas acha a contratação pela cobrança', async () => {
    const accountId = await buyer()
    const order = await pixOrder(accountId)
    asaas.payPix(order.paymentRef)
    assert.equal(await syncByReference(db, { payment: order.paymentRef }), true)
    assert.equal((await billingSummary(db, accountId)).state, 'active')
    assert.equal(await syncByReference(db, { payment: 'pay_de_outra_coisa' }), false)
  })
})

describe('rotas', () => {
  const origin = 'https://web.pinha.test'
  const deviceId = 'web-test-device-0001'

  /** O nonce que a página pede antes de desenhar o botão do Google, com o cookie que o acompanha. */
  async function signInNonce(app: Awaited<ReturnType<typeof createServer>>) {
    const response = await app.inject({ method: 'POST', url: '/v1/web/sign-in/nonce', headers: { origin } })
    assert.equal(response.statusCode, 200, response.body)
    assert.match(String(response.headers['set-cookie']), /HttpOnly; SameSite=Strict; Max-Age=600/)
    return { nonce: response.json().data.nonce as string, cookie: String(response.headers['set-cookie']).split(';')[0]! }
  }

  async function signedIn(app: Awaited<ReturnType<typeof createServer>>, sub: string) {
    const { nonce, cookie: nonceCookie } = await signInNonce(app)
    const response = await app.inject({
      method: 'POST',
      url: '/v1/web/sign-in',
      headers: { origin, cookie: nonceCookie },
      payload: { idToken: await googleToken({ sub, email: `${sub}@exemplo.test`, email_verified: true, nonce }), deviceId },
    })
    assert.equal(response.statusCode, 200, response.body)
    trackAccount(response.json().data.account.id)
    return { response, cookie: String(response.headers['set-cookie']).split(';')[0]!, token: response.json().data.accessToken as string }
  }

  before(installProviderKeys)

  it('o cookie é HttpOnly e Strict, e o refresh não vai no corpo', async () => {
    const app = await createServer()
    const { response, cookie } = await signedIn(app, `web-${Date.now()}-a`)
    assert.match(String(response.headers['set-cookie']), /HttpOnly; SameSite=Strict/)
    assert.equal(response.json().data.refreshToken, undefined)

    // Duas abas usando o mesmo cookie não derrubam a sessão.
    for (let i = 0; i < 2; i++) {
      const again = await app.inject({ method: 'POST', url: '/v1/web/session', headers: { origin, cookie } })
      assert.equal(again.statusCode, 200)
    }
    const out = await app.inject({ method: 'POST', url: '/v1/web/sign-out', headers: { origin, cookie } })
    assert.equal(out.statusCode, 204)
    assert.equal((await app.inject({ method: 'POST', url: '/v1/web/session', headers: { origin, cookie } })).statusCode, 401)
    await app.close()
  })

  it('a entrada no site exige o nonce sorteado aqui, no mesmo navegador, uma vez só', async () => {
    const app = await createServer()
    const sub = `web-${Date.now()}-n`
    const attempt = async (claims: { nonce?: string }, cookie?: string) =>
      (
        await app.inject({
          method: 'POST',
          url: '/v1/web/sign-in',
          headers: { origin, ...(cookie ? { cookie } : {}) },
          payload: { idToken: await googleToken({ sub, email_verified: true, ...claims }), deviceId },
        })
      ).json().error.code

    // Token sem nonce, ou com um nonce que a API não sorteou.
    assert.equal(await attempt({}), 'SIGN_IN_NONCE_INVALID')
    const first = await signInNonce(app)
    assert.equal(await attempt({}, first.cookie), 'SOCIAL_TOKEN_INVALID')
    // O nonce foi gasto na tentativa errada: nem o token certo entra com ele.
    assert.equal(await attempt({ nonce: first.nonce }, first.cookie), 'SIGN_IN_NONCE_INVALID')

    // Token com o nonce de outro navegador.
    const mine = await signInNonce(app)
    const theirs = await signInNonce(app)
    assert.equal(await attempt({ nonce: theirs.nonce }, mine.cookie), 'SOCIAL_TOKEN_INVALID')

    // Cookie inventado com o nonce lido de um token vazado: não foi sorteado aqui.
    const forged = 'Abcdefghijklmnopqrstuvwxyz0123456789_-abcd'
    assert.equal(await attempt({ nonce: forged }, `pinha_nonce=${forged}`), 'SIGN_IN_NONCE_INVALID')

    // O certo entra uma vez; o mesmo token, de novo, não.
    const right = await signInNonce(app)
    const token = await googleToken({ sub, email_verified: true, nonce: right.nonce })
    const send = () => app.inject({ method: 'POST', url: '/v1/web/sign-in', headers: { origin, cookie: right.cookie }, payload: { idToken: token, deviceId } })
    const ok = await send()
    assert.equal(ok.statusCode, 200, ok.body)
    trackAccount(ok.json().data.account.id)
    assert.match(String(ok.headers['set-cookie']), /pinha_nonce=; Path=\/; HttpOnly; SameSite=Strict; Max-Age=0/)
    assert.equal((await send()).json().error.code, 'SIGN_IN_NONCE_INVALID')
    await app.close()
  })

  it('outra origem, ou nenhuma, não usa a sessão do site', async () => {
    const app = await createServer()
    const { cookie } = await signedIn(app, `web-${Date.now()}-b`)
    for (const headers of [{ cookie }, { cookie, origin: 'https://exemplo.test' }]) {
      const response = await app.inject({ method: 'POST', url: '/v1/web/session', headers })
      assert.equal(response.statusCode, 403)
    }
    await app.close()
  })

  it('aviso sem o segredo é recusado; com ele, confere no provedor', async () => {
    const app = await createServer()
    const { token } = await signedIn(app, `web-${Date.now()}-c`)
    const auth = { authorization: `Bearer ${token}` }
    const started = await app.inject({ method: 'POST', url: '/v1/billing/checkout', headers: auth, payload: { productId: YEARLY, method: 'card' } })
    assert.equal(started.statusCode, 200, started.body)
    const { subscriptionId, url } = started.json().data
    subs.push(subscriptionId)
    const checkoutId = url.split('/').at(-1)
    const notice = (headers: Record<string, string>) =>
      app.inject({ method: 'POST', url: '/v1/webhooks/asaas', headers, payload: { id: 'evt_1', event: 'CHECKOUT_PAID', checkout: { id: checkoutId } } })

    assert.equal((await notice({})).statusCode, 403)
    assert.equal((await notice({ 'asaas-access-token': 'errado-errado-errado-errado-errado-errado' })).statusCode, 403)

    // O aviso diz "pago", mas o provedor não tem pagamento nenhum: nada muda.
    const secret = { 'asaas-access-token': 'test-webhook-token-with-32-characters' }
    assert.equal((await notice(secret)).statusCode, 204)
    assert.equal((await app.inject({ url: '/v1/billing', headers: auth })).json().data.state, 'none')

    asaas.pay(checkoutId)
    assert.equal((await notice(secret)).statusCode, 204)
    assert.equal((await app.inject({ url: '/v1/billing', headers: auth })).json().data.state, 'active')
    await app.close()
  })

  it('sem entrar, ninguém vê nem mexe na assinatura', async () => {
    const app = await createServer()
    for (const [method, url] of [['GET', '/v1/billing'], ['POST', '/v1/billing/checkout'], ['POST', '/v1/billing/card-change'], ['POST', '/v1/billing/cancel'], ['POST', '/v1/billing/refund'], ['GET', '/v1/me/devices']] as const) {
      assert.equal((await app.inject({ method, url, payload: method === 'POST' ? {} : undefined })).statusCode, 401, url)
    }
    assert.equal((await app.inject({ url: '/v1/billing/plans' })).json().data.open, true)
    await app.close()
  })

  it('tira só um aparelho da própria conta', async () => {
    const app = await createServer()
    const mine = await signedIn(app, `web-${Date.now()}-d`)
    const other = await signedIn(app, `web-${Date.now()}-e`)
    const list = async (token: string) => (await app.inject({ url: '/v1/me/devices', headers: { authorization: `Bearer ${token}` } })).json().data
    const [device] = await list(mine.token)
    assert.equal(device.current, true)
    const attempt = (token: string) => app.inject({ method: 'DELETE', url: `/v1/me/devices/${device.id}`, headers: { authorization: `Bearer ${token}` } })
    assert.equal((await attempt(other.token)).statusCode, 404)
    assert.equal((await attempt(mine.token)).statusCode, 204)
    assert.equal((await list(mine.token)).length, 0)
    await app.close()
  })
})
