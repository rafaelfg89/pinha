/** A assinatura, como a API a descreve (`api/src/modules/billing.ts`). Mudou lá, muda aqui. */
import { call, callPublic } from './api.ts'
import { pathId } from './ids.ts'

export type Plan = { productId: string; period: 'monthly' | 'yearly'; priceCents: number }
export type BillingState = 'none' | 'active' | 'past_due' | 'cancelled' | 'ended' | 'refunded'

export type Subscription = {
  productId: string
  nextProductId: string | null
  method: 'card' | 'pix'
  cardLastDigits: string | null
  startedAt: string | null
  paidUntil: string
  renews: boolean
  graceUntil: string | null
  payUrl: string | null
  refundableUntil: string | null
  cloudReadableUntil: string
}

export type Payment = {
  id: string
  productId: string
  amountCents: number
  status: 'paid' | 'refunding' | 'refunded' | 'disputed'
  paidAt: string | null
  receiptUrl: string | null
}

export type Billing = {
  /** A venda está aberta? Fechada, as telas dizem "em breve". */
  open: boolean
  plans: Plan[]
  state: BillingState
  subscription: Subscription | null
  payments: Payment[]
}

export const loadPlans = () => callPublic<{ open: boolean; plans: Plan[] }>('GET', '/v1/billing/plans')
export const loadBilling = () => call<Billing>('GET', '/v1/billing')
/** Cartão: a página do Asaas. */
export const startCheckout = (productId: string) => call<{ subscriptionId: string; url: string }>('POST', '/v1/billing/checkout', { productId })
/** Pix: o código é mostrado aqui mesmo, na tela `/pix/:id`. */
export const startPix = (productId: string, name: string, cpf: string) =>
  call<{ subscriptionId: string }>('POST', '/v1/billing/pix', { productId, name, cpf })
export type PixToPay =
  | { status: 'paid' }
  | { status: 'waiting'; image: string; code: string; expiresAt: string | null; amountCents: number; productId: string }
export const pixToPay = async (id: string) => call<PixToPay>('GET', `/v1/billing/pix/${pathId(id)}`)
export const checkoutStatus = async (id: string) => call<{ status: 'paid' | 'waiting' }>('GET', `/v1/billing/checkout/${pathId(id)}`)
/** Cartão novo: também na página do Asaas. A volta cai em `/payment?purpose=card`. */
export const startCardChange = () => call<{ subscriptionId: string; url: string }>('POST', '/v1/billing/card-change', {})
export const changePlan = (productId: string) => call<Billing>('POST', '/v1/billing/change-plan', { productId })
export const cancelSubscription = () => call<Billing>('POST', '/v1/billing/cancel', {})
export const requestRefund = () => call<Billing>('POST', '/v1/billing/refund', {})
