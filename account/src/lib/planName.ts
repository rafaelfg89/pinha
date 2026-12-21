import type { Billing } from './billing.ts'

export const PLAN_NAME = 'Pinha Cloud'

export const periodOf = (billing: Billing, productId: string) => billing.plans.find((p) => p.productId === productId)?.period ?? 'yearly'
export const priceOf = (billing: Billing, productId: string) => billing.plans.find((p) => p.productId === productId)?.priceCents ?? null
export const periodLabel = { monthly: 'plano mensal', yearly: 'plano anual' } as const
