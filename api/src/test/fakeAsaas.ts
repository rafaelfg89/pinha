/**
 * Um Asaas de mentira, na memória: o bastante do contrato deles para exercitar
 * a assinatura inteira sem conta nem dinheiro. Usado pelos testes e pelo
 * servidor local `scripts/fake-asaas.ts`.
 *
 * Imita o que lemos em docs.asaas.com. Não substitui o teste no Sandbox deles.
 */

import { randomUUID } from 'node:crypto'

export type FakePayment = {
  id: string
  value: number
  status: string
  dueDate: string
  billingType: 'CREDIT_CARD' | 'PIX'
  subscription: string | null
  checkoutSession: string | null
  externalReference: string | null
  customer: string | null
  confirmedDate: string | null
  invoiceUrl: string
  transactionReceiptUrl: string | null
  creditCard: { creditCardNumber: string } | null
  deleted: boolean
  dateCreated: string
}
export type FakeCheckout = { id: string; method: 'CREDIT_CARD' | 'PIX'; value: number; cycle: string | null; dueDate: string; successUrl: string; cancelUrl: string; name: string; paid: boolean }
export type FakeSubscription = { id: string; checkout: string; value: number; cycle: string; deleted: boolean }

export class FakeAsaas {
  checkouts = new Map<string, FakeCheckout>()
  payments = new Map<string, FakePayment>()
  subscriptions = new Map<string, FakeSubscription>()
  customers = new Map<string, { name: string; cpfCnpj: string; email: string | null; notificationDisabled: boolean; externalReference: string | null }>()
  calls: string[] = []
  /** Liga para simular o provedor fora do ar. */
  down = false
  /** Desliga para simular a conta sem chave Pix: o Sandbox então recusa o código. */
  pixKey = true
  origin: string

  constructor(origin = 'https://www.asaas.com') {
    this.origin = origin
  }

  handle(method: string, url: URL, body: Record<string, any> | null): { status: number; json: unknown } {
    this.calls.push(`${method} ${url.pathname}`)
    if (this.down) return { status: 503, json: { errors: [] } }

    if (method === 'POST' && url.pathname === '/v3/checkouts') {
      // Visto no Sandbox: dados do cliente vão completos ou não vão.
      if (body!.customerData && !body!.customerData.cpfCnpj) {
        return { status: 400, json: { errors: [{ code: 'invalid_object', description: 'O campo cpfCnpj deve ser informado.' }] } }
      }
      const id = randomUUID()
      this.checkouts.set(id, {
        id,
        method: body!.billingTypes[0],
        value: body!.items[0].value,
        cycle: body!.subscription?.cycle ?? null,
        dueDate: body!.subscription?.nextDueDate ?? new Date().toISOString().slice(0, 10),
        successUrl: body!.callback.successUrl,
        cancelUrl: body!.callback.cancelUrl,
        name: body!.items[0].name,
        paid: false,
      })
      return { status: 200, json: { id, link: `${this.origin}/checkoutSession/show/${id}`, status: 'ACTIVE' } }
    }
    if (method === 'POST' && url.pathname === '/v3/customers') {
      if (!body!.name || !body!.cpfCnpj) return { status: 400, json: { errors: [{ code: 'invalid_object', description: 'O campo cpfCnpj deve ser informado.' }] } }
      const id = `cus_${randomUUID().slice(0, 12)}`
      this.customers.set(id, { name: body!.name, cpfCnpj: body!.cpfCnpj, email: body!.email ?? null, notificationDisabled: body!.notificationDisabled === true, externalReference: body!.externalReference ?? null })
      return { status: 200, json: { object: 'customer', id } }
    }
    if (method === 'POST' && url.pathname === '/v3/payments') {
      if (!this.customers.has(body!.customer)) return { status: 400, json: { errors: [{ code: 'invalid_customer', description: 'Cliente inexistente.' }] } }
      const payment = this.charge({ value: body!.value, method: body!.billingType, subscription: null, checkoutSession: null, on: body!.dueDate, status: 'PENDING' })
      payment.externalReference = body!.externalReference ?? null
      payment.customer = body!.customer
      return { status: 200, json: payment }
    }
    const one = /^\/v3\/payments\/([^/]+)(\/pixQrCode)?$/.exec(url.pathname)
    if (one) {
      const payment = this.payments.get(one[1]!)
      if (!payment || (payment.deleted && method !== 'GET')) return { status: 404, json: { errors: [] } }
      if (method === 'GET' && one[2] && !this.pixKey) {
        return { status: 400, json: { errors: [{ code: 'invalid_action', description: 'Você não possui uma chave Pix cadastrada para recebimentos de cobranças via Pix.' }] } }
      }
      if (method === 'GET' && one[2]) {
        // 1x1 transparente: o bastante para a tela mostrar algo.
        const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
        return { status: 200, json: { encodedImage: png, payload: `00020126580014br.gov.bcb.pix0136${payment.id}5204000053039865406${payment.value.toFixed(2)}5802BR6304ABCD`, expirationDate: `${payment.dueDate} 23:59:59`, success: true } }
      }
      if (method === 'GET') return { status: 200, json: payment }
      if (method === 'DELETE') {
        if (payment.status !== 'PENDING' && payment.status !== 'OVERDUE') return { status: 400, json: { errors: [{ code: 'invalid_action', description: 'Cobrança já paga não pode ser removida.' }] } }
        payment.deleted = true
        return { status: 200, json: { deleted: true, id: payment.id } }
      }
    }
    if (method === 'GET' && url.pathname === '/v3/payments') {
      const q = url.searchParams
      // Visto no Sandbox em 21/12/2026: o filtro `checkoutSession`, que está na documentação, volta vazio.
      if (q.has('checkoutSession')) return { status: 200, json: { object: 'list', hasMore: false, totalCount: 0, data: [] } }
      const since = q.get('dateCreated[ge]')
      const all = [...this.payments.values()].filter(
        (p) =>
          (!q.has('subscription') || p.subscription === q.get('subscription')) &&
          (!q.has('billingType') || p.billingType === q.get('billingType')) &&
          (!since || p.dateCreated >= since),
      )
      const offset = Number(q.get('offset') ?? 0)
      const limit = Number(q.get('limit') ?? 10)
      const data = all.slice(offset, offset + limit)
      return { status: 200, json: { object: 'list', hasMore: offset + limit < all.length, totalCount: all.length, data } }
    }
    const refund = /^\/v3\/payments\/([^/]+)\/refund$/.exec(url.pathname)
    if (method === 'POST' && refund) {
      const payment = this.payments.get(refund[1]!)
      if (!payment) return { status: 404, json: { errors: [] } }
      payment.status = 'REFUNDED'
      return { status: 200, json: payment }
    }
    const sub = /^\/v3\/subscriptions\/([^/]+)$/.exec(url.pathname)
    const found = sub && this.subscriptions.get(sub[1]!)
    if (!found || found.deleted) return { status: 404, json: { errors: [] } }
    if (method === 'DELETE') {
      found.deleted = true
      for (const p of this.payments.values()) if (p.subscription === found.id && p.status === 'PENDING') p.deleted = true
      return { status: 200, json: { deleted: true, id: found.id } }
    }
    if (method === 'PUT') {
      found.value = body!.value
      found.cycle = body!.cycle
      for (const p of this.payments.values()) if (p.subscription === found.id && p.status === 'PENDING') p.value = found.value
      return { status: 200, json: found }
    }
    return { status: 404, json: { errors: [] } }
  }

  /** O que a pessoa faz na página de pagamento. */
  pay(checkoutId: string, options: { on?: string; card?: string } = {}): FakePayment {
    const checkout = this.checkouts.get(checkoutId)!
    checkout.paid = true
    let subscription: string | null = null
    if (checkout.method === 'CREDIT_CARD') {
      subscription = `sub_${randomUUID().slice(0, 12)}`
      this.subscriptions.set(subscription, { id: subscription, checkout: checkoutId, value: checkout.value, cycle: checkout.cycle!, deleted: false })
    }
    const on = options.on ?? new Date().toISOString().slice(0, 10)
    // Primeira cobrança marcada para depois: a recorrência nasce, e o pagamento fica pendente.
    const later = checkout.method === 'CREDIT_CARD' && checkout.dueDate > new Date().toISOString().slice(0, 10)
    return this.charge({
      value: checkout.value,
      method: checkout.method,
      subscription,
      checkoutSession: checkoutId,
      on: later ? checkout.dueDate : on,
      card: options.card,
      ...(later ? { status: 'PENDING' } : {}),
    })
  }

  /** A pessoa pagou o Pix gerado na nossa tela. */
  payPix(paymentId: string, on = new Date().toISOString().slice(0, 10)): FakePayment {
    const payment = this.payments.get(paymentId)!
    if (payment.deleted) throw new Error('Pix removido não pode ser pago')
    Object.assign(payment, { status: 'RECEIVED', confirmedDate: on, transactionReceiptUrl: `${this.origin}/comprovantes/${payment.id}` })
    return payment
  }

  /** Uma renovação, no estado pedido. */
  renew(subscriptionId: string, on: string, status = 'CONFIRMED'): FakePayment {
    const subscription = this.subscriptions.get(subscriptionId)!
    return this.charge({ value: subscription.value, method: 'CREDIT_CARD', subscription: subscriptionId, checkoutSession: null, on, status })
  }

  private charge(input: { value: number; method: 'CREDIT_CARD' | 'PIX'; subscription: string | null; checkoutSession: string | null; on: string; card?: string; status?: string }): FakePayment {
    const id = `pay_${randomUUID().slice(0, 12)}`
    const status = input.status ?? (input.method === 'PIX' ? 'RECEIVED' : 'CONFIRMED')
    const settled = status === 'CONFIRMED' || status === 'RECEIVED'
    const payment: FakePayment = {
      id,
      value: input.value,
      status,
      dueDate: input.on,
      billingType: input.method,
      subscription: input.subscription,
      checkoutSession: input.checkoutSession,
      externalReference: null,
      customer: null,
      confirmedDate: settled ? input.on : null,
      invoiceUrl: `${this.origin}/i/${id}`,
      transactionReceiptUrl: settled ? `${this.origin}/comprovantes/${id}` : null,
      creditCard: input.method === 'CREDIT_CARD' ? { creditCardNumber: input.card ?? '4821' } : null,
      deleted: false,
      dateCreated: new Date().toISOString().slice(0, 10),
    }
    this.payments.set(id, payment)
    return payment
  }

  /** Encaixa em `replaceOutbound`: atende o Asaas e o Resend, e recusa o resto. */
  fetch(mails: Array<{ to: string[]; subject: string }> = []) {
    return async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const url = new URL(String(input))
      const body = init?.body ? JSON.parse(String(init.body)) : null
      if (url.hostname === 'api.resend.com') {
        mails.push(body)
        return Response.json({ id: 'mail' })
      }
      if (url.hostname !== 'api-sandbox.asaas.com') throw new Error(`destino inesperado: ${url.hostname}`)
      const { status, json } = this.handle(init?.method ?? 'GET', url, body)
      return Response.json(json, { status })
    }
  }
}
