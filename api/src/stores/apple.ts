/**
 * App Store: a transação do StoreKit 2 e as notificações v2.
 *
 * O app manda `Transaction.jwsRepresentation` (e, se tiver, o
 * `RenewalInfo.jwsRepresentation`). Não precisamos chamar a Apple para
 * confiar: o JWS é assinado por ela e verificado em `appleJws.ts`. O que muda
 * depois (renovação, cancelamento, reembolso) chega pelas notificações v2.
 *
 * O `appAccountToken` que o app grava na compra é o `storeAccountToken` da
 * conta: é ele que prende a assinatura a uma conta do Pinha.
 */

import { env } from '../env.ts'
import { errors } from '../lib/http.ts'
import type { EntitlementStatus, VerifiedPurchase } from '../modules/entitlements.ts'
import { AppleJwsError, verifyAppleJws } from './appleJws.ts'

type AppleTransaction = {
  transactionId: string
  originalTransactionId: string
  bundleId: string
  productId: string
  type?: string
  expiresDate?: number
  revocationDate?: number
  appAccountToken?: string
  environment: 'Production' | 'Sandbox' | 'Xcode' | 'LocalTesting'
}

type AppleRenewalInfo = {
  originalTransactionId: string
  autoRenewStatus?: 0 | 1
  expirationIntent?: number
  isInBillingRetryPeriod?: boolean
  gracePeriodExpiresDate?: number
}

export type AppleNotification = {
  notificationType: string
  subtype?: string
  notificationUUID: string
  data?: {
    bundleId?: string
    appAppleId?: number
    environment?: string
    signedTransactionInfo?: string
    signedRenewalInfo?: string
  }
}

/** `expirationIntent` da Apple em chave estável, para a tela de assinaturas. */
const CANCEL_REASON: Record<number, string> = {
  1: 'customer_cancelled',
  2: 'billing_error',
  3: 'price_increase',
  4: 'product_unavailable',
  5: 'other',
}

const invalidReceipt = (detail: string) =>
  errors.invalid('RECEIPT_INVALID', `Recibo da App Store inválido: ${detail}`, {
    userMessage: 'Não conseguimos confirmar a compra com a App Store.',
  })

export async function verifyAppleTransaction(
  signedTransaction: string,
  signedRenewalInfo?: string,
  now = new Date(),
): Promise<VerifiedPurchase> {
  if (!env.APPLE_BUNDLE_ID) {
    throw errors.invalid('STORE_NOT_CONFIGURED', 'APPLE_BUNDLE_ID não configurado')
  }

  let tx: AppleTransaction
  let renewal: AppleRenewalInfo | null = null
  try {
    tx = await verifyAppleJws<AppleTransaction>(signedTransaction, now)
    if (signedRenewalInfo) renewal = await verifyAppleJws<AppleRenewalInfo>(signedRenewalInfo, now)
  } catch (e) {
    throw invalidReceipt(e instanceof AppleJwsError ? e.message : 'falha na verificação')
  }

  if (tx.bundleId !== env.APPLE_BUNDLE_ID) throw invalidReceipt('bundle de outro app')
  if (renewal && renewal.originalTransactionId !== tx.originalTransactionId) {
    throw invalidReceipt('renovação de outra assinatura')
  }
  // Ambiente de desenvolvimento local do Xcode não vale em produção.
  if (env.NODE_ENV === 'production' && (tx.environment === 'Xcode' || tx.environment === 'LocalTesting')) {
    throw invalidReceipt('ambiente de teste local')
  }

  const t = now.getTime()
  let status: EntitlementStatus
  if (tx.revocationDate) {
    status = 'refunded'
  } else if (tx.expiresDate && tx.expiresDate > t) {
    status = 'active'
  } else if (renewal?.gracePeriodExpiresDate && renewal.gracePeriodExpiresDate > t) {
    status = 'grace'
  } else if (renewal?.isInBillingRetryPeriod) {
    status = 'on_hold'
  } else {
    status = 'expired'
  }

  const expires =
    status === 'grace' && renewal?.gracePeriodExpiresDate ? renewal.gracePeriodExpiresDate : tx.expiresDate

  return {
    store: 'apple',
    storeRef: tx.originalTransactionId,
    productId: tx.productId,
    status,
    expiresAt: expires ? new Date(expires) : null,
    autoRenew: renewal ? renewal.autoRenewStatus === 1 : status === 'active',
    environment: tx.environment === 'Production' ? 'production' : 'sandbox',
    cancelReason: renewal?.expirationIntent ? (CANCEL_REASON[renewal.expirationIntent] ?? 'other') : null,
    accountToken: tx.appAccountToken?.toLowerCase() ?? null,
  }
}

/**
 * A notificação v2: o corpo é `{ signedPayload }`, também um JWS da Apple.
 * Devolve a compra atualizada, ou `null` quando a notificação não traz
 * transação (o `TEST` que o App Store Connect manda para conferir a URL).
 */
export async function verifyAppleNotification(
  signedPayload: string,
): Promise<{ notification: AppleNotification; purchase: VerifiedPurchase | null }> {
  let notification: AppleNotification
  try {
    notification = await verifyAppleJws<AppleNotification>(signedPayload)
  } catch (e) {
    throw invalidReceipt(e instanceof AppleJwsError ? e.message : 'falha na verificação')
  }

  if (notification.data?.bundleId && notification.data.bundleId !== env.APPLE_BUNDLE_ID) {
    throw invalidReceipt('notificação de outro app')
  }
  if (env.APPLE_APP_ID && notification.data?.appAppleId && notification.data.appAppleId !== env.APPLE_APP_ID) {
    throw invalidReceipt('notificação de outro app')
  }

  const signed = notification.data?.signedTransactionInfo
  if (!signed) return { notification, purchase: null }
  return { notification, purchase: await verifyAppleTransaction(signed, notification.data?.signedRenewalInfo) }
}
