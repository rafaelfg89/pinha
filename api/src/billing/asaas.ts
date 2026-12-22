/**
 * A conversa com o Asaas, que cobra a assinatura vendida no site.
 *
 * **O número do cartão nunca passa por aqui.** No cartão, a pessoa paga numa
 * página do próprio Asaas (`checkout`). No Pix, a tela é nossa: nome e CPF
 * passam por aqui a caminho do Asaas e não ficam em lugar nenhum. O que
 * guardamos são identificadores, datas, valores e os últimos números do cartão.
 *
 * Aqui só tradução de contrato: nenhuma regra de negócio e nada de banco.
 * Quem decide o que um pagamento libera é `modules/billing.ts`.
 */

import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { env } from '../env.ts'
import { DomainError } from '../lib/http.ts'
import { outbound, readJson } from '../lib/outbound.ts'

const API_URL =
  env.ASAAS_API_URL?.replace(/\/$/, '') ??
  (env.ASAAS_ENVIRONMENT === 'production' ? 'https://api.asaas.com' : 'https://api-sandbox.asaas.com')

/** O Asaas exige uma imagem por item. É o símbolo do app, pequeno. */
const ITEM_IMAGE = readFileSync(new URL('./item.png', import.meta.url)).toString('base64')

export const billingConfigured = () => Boolean(env.ASAAS_API_KEY)

export type Period = 'monthly' | 'yearly'
const CYCLE: Record<Period, string> = { monthly: 'MONTHLY', yearly: 'YEARLY' }

/** Só os campos usados. O Asaas avisa que acrescenta campos: o resto é ignorado. */
const paymentShape = z.object({
  id: z.string(),
  value: z.number(),
  status: z.string(),
  dueDate: z.string(),
  billingType: z.string().nullish(),
  subscription: z.string().nullish(),
  checkoutSession: z.string().nullish(),
  externalReference: z.string().nullish(),
  confirmedDate: z.string().nullish(),
  paymentDate: z.string().nullish(),
  invoiceUrl: z.string().nullish(),
  transactionReceiptUrl: z.string().nullish(),
  creditCard: z.object({ creditCardNumber: z.string().nullish() }).nullish(),
  deleted: z.boolean().nullish(),
})
export type AsaasPayment = z.infer<typeof paymentShape>

async function call(method: string, path: string, body?: unknown): Promise<Response> {
  const key = env.ASAAS_API_KEY
  if (!key) {
    throw new DomainError(503, 'BILLING_NOT_CONFIGURED', 'Asaas sem chave', {
      userMessage: 'As assinaturas abrem em breve.',
    })
  }
  return reach(`Asaas: ${method} ${path.split('?')[0]}`, () => outbound(`${API_URL}${path}`, {
    method,
    headers: {
      access_token: key,
      'user-agent': 'pinha-api',
      accept: 'application/json',
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }))
}

/** Rede, tempo-limite e recusa do Asaas viram o mesmo erro, com uma frase que ajuda. */
async function reach<T>(what: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (cause) {
    throw new DomainError(502, 'BILLING_PROVIDER_FAILED', what, {
      userMessage: 'Não conseguimos falar com o pagamento agora. Nada foi cobrado. Tente de novo em instantes.',
      cause,
    })
  }
}

/** O motivo da recusa vai para o log: é texto do Asaas sobre o pedido, sem dado de ninguém. */
const read = <T>(response: Response, what: string): Promise<T> =>
  reach(what, async () => {
    if (response.status >= 400 && response.status < 500) {
      const refusal = z.object({ errors: z.array(z.object({ description: z.string() })) }).safeParse(await response.clone().json().catch(() => null))
      if (refusal.success) throw new Error(`${response.status} ${refusal.data.errors.map((e) => e.description).join(' ').slice(0, 300)}`)
    }
    return readJson<T>(response, what)
  })

export type CheckoutInput = {
  /** O nosso id, que volta em `externalReference`. */
  reference: string
  name: string
  description: string
  amountCents: number
  period: Period
  /** `AAAA-MM-DD`: a primeira cobrança do cartão. */
  firstDueOn: string
  /** Troca de cartão: a volta mostra outra tela. */
  purpose?: 'subscribe' | 'card_change'
}

/** Abre a página de pagamento do cartão, que renova sozinho. */
export async function createCheckout(input: CheckoutInput): Promise<{ id: string; url: string }> {
  const purpose = input.purpose === 'card_change' ? '&purpose=card' : ''
  const back = (result: string) => `${env.ACCOUNT_URL}/payment?subscription=${input.reference}&result=${result}${purpose}`
  const response = await call('POST', '/v3/checkouts', {
    billingTypes: ['CREDIT_CARD'],
    chargeTypes: ['RECURRENT'],
    minutesToExpire: 60,
    externalReference: input.reference,
    callback: { successUrl: back('done'), cancelUrl: back('cancelled'), expiredUrl: back('expired') },
    items: [
      {
        name: input.name.slice(0, 30),
        description: input.description.slice(0, 150),
        quantity: 1,
        value: input.amountCents / 100,
        imageBase64: ITEM_IMAGE,
      },
    ],
    subscription: { cycle: CYCLE[input.period], nextDueDate: input.firstDueOn },
    // Sem `customerData`: o Asaas recusa dados pela metade, e só temos o e-mail. A pessoa preenche lá.
  })
  const checkout = z
    .object({ id: z.string().min(1), link: z.string().url().nullish() })
    .parse(await read(response, 'Asaas: criar checkout'))
  const page = env.ASAAS_ENVIRONMENT === 'production' ? 'https://asaas.com' : 'https://sandbox.asaas.com'
  return { id: checkout.id, url: checkout.link ?? `${page}/checkoutSession/show?id=${checkout.id}` }
}

export type PixInput = {
  /** O nosso id, que volta em `externalReference`. */
  reference: string
  /**
   * O pseudônimo da conta (`account.pseudonym`, o mesmo que o backoffice mostra),
   * para achar o cliente no painel do Asaas. Nunca o id interno: ele não sai daqui.
   * Nada lê este campo de volta; quem liga a cobrança à conta é `reference`.
   */
  customerReference: string
  name: string
  /** Só dígitos, já conferido. Vai para o Asaas e é esquecido aqui. */
  cpf: string
  email: string | null
  description: string
  amountCents: number
  /** `AAAA-MM-DD` */
  dueOn: string
}

/** Cria o pagador e a cobrança Pix. O código para pagar vem de `pixCode`. */
export async function createPixCharge(input: PixInput): Promise<{ id: string }> {
  const customer = z.object({ id: z.string().min(1) }).parse(
    await read(
      await call('POST', '/v3/customers', {
        name: input.name,
        cpfCnpj: input.cpf,
        ...(input.email ? { email: input.email } : {}),
        externalReference: input.customerReference,
        // Os avisos são nossos (`billing/mail.ts`): o Asaas não escreve para a pessoa.
        notificationDisabled: true,
      }),
      'Asaas: criar pagador',
    ),
  )
  const payment = z.object({ id: z.string().min(1) }).parse(
    await read(
      await call('POST', '/v3/payments', {
        customer: customer.id,
        billingType: 'PIX',
        value: input.amountCents / 100,
        dueDate: input.dueOn,
        description: input.description.slice(0, 500),
        externalReference: input.reference,
      }),
      'Asaas: criar cobrança Pix',
    ),
  )
  return { id: payment.id }
}

/** A imagem vai para um `<img>` na tela: só PNG em base64, de tamanho razoável. */
const pixShape = z.object({
  encodedImage: z.string().max(200_000).regex(/^[A-Za-z0-9+/]+=*$/),
  payload: z.string().min(1).max(1000),
  expirationDate: z.string().nullish(),
})
export type PixCode = z.infer<typeof pixShape>

export async function pixCode(paymentId: string): Promise<PixCode> {
  return pixShape.parse(await read(await call('GET', `/v3/payments/${encodeURIComponent(paymentId)}/pixQrCode`), 'Asaas: código Pix'))
}

/** Tira do ar uma cobrança que ninguém pagou. Já removida (404) conta como feita. */
export async function deletePayment(paymentId: string): Promise<void> {
  const response = await call('DELETE', `/v3/payments/${encodeURIComponent(paymentId)}`)
  if (response.status !== 404) await read(response, 'Asaas: remover cobrança')
}

const listShape = z.object({ data: z.array(paymentShape) })

/** Páginas lidas, no máximo, procurando a primeira cobrança de um checkout. */
const SCAN_PAGES = 5

/**
 * Tudo que o Asaas sabe de cobrança desta contratação, sem repetir.
 *
 * `checkoutSince` (`AAAA-MM-DD`, o dia em que a página foi aberta) é para achar
 * a primeira cobrança do cartão: no Sandbox, em 21/12/2026, o filtro
 * `checkoutSession` da documentação voltou vazio para um checkout pago. Então
 * lemos as cobranças de cartão criadas desde aquele dia e conferimos o campo
 * uma a uma. Depois disso, a recorrência é conhecida e o filtro dela funciona.
 */
export async function listPayments(refs: {
  checkout: string | null
  subscription: string | null
  payment?: string | null
  checkoutSince?: string | null
}): Promise<AsaasPayment[]> {
  const queries = [
    ...(refs.checkout ? [`checkoutSession=${encodeURIComponent(refs.checkout)}`] : []),
    ...(refs.subscription ? [`subscription=${encodeURIComponent(refs.subscription)}`] : []),
  ]
  const byId = new Map<string, AsaasPayment>()
  for (const query of queries) {
    const page = listShape.parse(await read<unknown>(await call('GET', `/v3/payments?${query}&limit=100`), 'Asaas: listar cobranças'))
    for (const payment of page.data) {
      // Confiar no filtro sozinho seria perigoso: um filtro ignorado devolveria as cobranças de todo mundo.
      const ours =
        (refs.checkout !== null && payment.checkoutSession === refs.checkout) ||
        (refs.subscription !== null && payment.subscription === refs.subscription)
      if (ours) byId.set(payment.id, payment)
    }
  }
  const checkoutFound = [...byId.values()].some((p) => p.checkoutSession === refs.checkout)
  if (refs.checkout && refs.checkoutSince && !refs.subscription && !checkoutFound) {
    for (let page = 0; page < SCAN_PAGES; page++) {
      const query = `billingType=CREDIT_CARD&dateCreated%5Bge%5D=${encodeURIComponent(refs.checkoutSince)}&limit=100&offset=${page * 100}`
      const list = listShape
        .extend({ hasMore: z.boolean().nullish() })
        .parse(await read<unknown>(await call('GET', `/v3/payments?${query}`), 'Asaas: procurar cobrança do checkout'))
      for (const payment of list.data) if (payment.checkoutSession === refs.checkout) byId.set(payment.id, payment)
      if (!list.hasMore || byId.size > 0) break
    }
  }
  if (refs.payment) {
    const response = await call('GET', `/v3/payments/${encodeURIComponent(refs.payment)}`)
    if (response.status !== 404) {
      const payment = paymentShape.parse(await read<unknown>(response, 'Asaas: ler cobrança'))
      if (payment.id === refs.payment) byId.set(payment.id, payment)
    }
  }
  return [...byId.values()]
}

/** Encerra a recorrência. Já encerrada (404) conta como feita. */
export async function cancelSubscription(ref: string): Promise<void> {
  const response = await call('DELETE', `/v3/subscriptions/${encodeURIComponent(ref)}`)
  if (response.status !== 404) await read(response, 'Asaas: cancelar assinatura')
}

/** A próxima cobrança passa a ter outro valor e outro ciclo. A data não muda. */
export async function changeSubscription(ref: string, plan: { amountCents: number; period: Period }): Promise<void> {
  const response = await call('PUT', `/v3/subscriptions/${encodeURIComponent(ref)}`, {
    value: plan.amountCents / 100,
    cycle: CYCLE[plan.period],
    updatePendingPayments: true,
  })
  await read(response, 'Asaas: trocar plano')
}

export async function refundPayment(id: string): Promise<void> {
  await read(await call('POST', `/v3/payments/${encodeURIComponent(id)}/refund`, {}), 'Asaas: devolver')
}

/** Os avisos que importam. Um por mudança de estado; o resto a conferência diária pega. */
const WEBHOOK_EVENTS = [
  'CHECKOUT_PAID',
  'SUBSCRIPTION_CREATED',
  'SUBSCRIPTION_DELETED',
  'PAYMENT_CONFIRMED',
  'PAYMENT_RECEIVED',
  'PAYMENT_OVERDUE',
  'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED',
  'PAYMENT_REFUNDED',
  'PAYMENT_REFUND_IN_PROGRESS',
  'PAYMENT_CHARGEBACK_REQUESTED',
  'PAYMENT_AWAITING_CHARGEBACK_REVERSAL',
]

/** Cadastra o endereço dos avisos. Só pelo script `asaas:check --webhook`. */
export async function registerWebhook(url: string, authToken: string, email: string): Promise<void> {
  const body = { name: 'Pinha Book', url, email, enabled: true, interrupted: false, apiVersion: 3, authToken, sendType: 'SEQUENTIALLY', events: WEBHOOK_EVENTS }
  await read(await call('POST', '/v3/webhooks', body), 'Asaas: cadastrar avisos')
}

/** O aviso só diz **onde olhar**: o que vale é o que a API responder depois. */
export const webhookShape = z.object({
  event: z.string().max(100),
  payment: z.object({ id: z.string().max(100).nullish(), subscription: z.string().nullish(), checkoutSession: z.string().nullish() }).nullish(),
  checkout: z.object({ id: z.string() }).nullish(),
  subscription: z.object({ id: z.string(), checkoutSession: z.string().nullish() }).nullish(),
})
