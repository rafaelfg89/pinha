/**
 * Google Play Billing.
 *
 * Diferente da Apple, o recibo do Google (`purchaseToken`) não é assinado: é
 * um identificador. Confiar nele é **perguntar ao Google** pela Play Developer
 * API (`purchases.subscriptionsv2.get`), com a conta de serviço do projeto.
 * As notificações em tempo real (RTDN) chegam pelo Pub/Sub só com o token —
 * e a resposta é a mesma: perguntar de novo, nunca acreditar no corpo.
 *
 * O `obfuscatedExternalAccountId` gravado pelo app na compra é o
 * `storeAccountToken` da conta, e prende a assinatura a ela.
 */

import { createPrivateKey } from 'node:crypto'
import { SignJWT } from 'jose'
import { env } from '../env.ts'
import { errors } from '../lib/http.ts'
import { outbound, readJson } from '../lib/outbound.ts'
import type { EntitlementStatus, VerifiedPurchase } from '../modules/entitlements.ts'

type SubscriptionV2 = {
  subscriptionState?: string
  linkedPurchaseToken?: string
  acknowledgementState?: string
  testPurchase?: object
  lineItems?: Array<{ productId: string; expiryTime?: string; autoRenewingPlan?: { autoRenewEnabled?: boolean } }>
  externalAccountIdentifiers?: { obfuscatedExternalAccountId?: string }
  canceledStateContext?: {
    userInitiatedCancellation?: { cancelSurveyResult?: { reason?: string } }
    systemInitiatedCancellation?: object
    developerInitiatedCancellation?: object
    replacementCancellation?: object
  }
}

export function isGooglePlayConfigured(): boolean {
  return Boolean(env.GOOGLE_PLAY_PACKAGE_NAME && env.GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL && env.GOOGLE_PLAY_PRIVATE_KEY)
}

let cached: { token: string; expiresAt: number } | null = null

/** Token OAuth da conta de serviço (JWT bearer, RFC 7523), guardado até perto de vencer. */
async function accessToken(): Promise<string> {
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token

  const assertion = await new SignJWT({ scope: 'https://www.googleapis.com/auth/androidpublisher' })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(env.GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL!)
    .setAudience('https://oauth2.googleapis.com/token')
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(createPrivateKey(env.GOOGLE_PLAY_PRIVATE_KEY!))

  const response = await outbound('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  })
  const body = await readJson<{ access_token: string; expires_in: number }>(response, 'Google OAuth')
  cached = { token: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 }
  return body.access_token
}

const base = () =>
  `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(env.GOOGLE_PLAY_PACKAGE_NAME!)}`

const STATE: Record<string, EntitlementStatus> = {
  SUBSCRIPTION_STATE_ACTIVE: 'active',
  // Cancelada pela pessoa, mas paga até o fim do período: continua valendo.
  SUBSCRIPTION_STATE_CANCELED: 'active',
  SUBSCRIPTION_STATE_IN_GRACE_PERIOD: 'grace',
  SUBSCRIPTION_STATE_ON_HOLD: 'on_hold',
  SUBSCRIPTION_STATE_PAUSED: 'on_hold',
  SUBSCRIPTION_STATE_EXPIRED: 'expired',
  SUBSCRIPTION_STATE_PENDING: 'pending',
  SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED: 'expired',
}

function cancelReason(sub: SubscriptionV2): string | null {
  const ctx = sub.canceledStateContext
  if (!ctx) return null
  if (ctx.userInitiatedCancellation) {
    const reason = ctx.userInitiatedCancellation.cancelSurveyResult?.reason
    return reason ? `customer_${reason.replace('CANCEL_SURVEY_REASON_', '').toLowerCase()}` : 'customer_cancelled'
  }
  if (ctx.systemInitiatedCancellation) return 'billing_error'
  if (ctx.developerInitiatedCancellation) return 'developer'
  if (ctx.replacementCancellation) return 'replaced'
  return 'other'
}

export async function verifyGooglePurchase(input: {
  purchaseToken: string
  packageName?: string
}): Promise<VerifiedPurchase & { acknowledged: boolean }> {
  if (!isGooglePlayConfigured()) {
    throw errors.invalid('STORE_NOT_CONFIGURED', 'Google Play não configurado', {
      userMessage: 'A compra pelo Google Play ainda não está disponível.',
    })
  }
  if (input.packageName && input.packageName !== env.GOOGLE_PLAY_PACKAGE_NAME) {
    throw errors.invalid('RECEIPT_INVALID', 'Compra de outro app')
  }

  const response = await outbound(`${base()}/purchases/subscriptionsv2/tokens/${encodeURIComponent(input.purchaseToken)}`, {
    headers: { authorization: `Bearer ${await accessToken()}` },
  })
  if (response.status === 404 || response.status === 410 || response.status === 400) {
    throw errors.invalid('RECEIPT_INVALID', 'O Google não reconhece esta compra', {
      userMessage: 'Não conseguimos confirmar a compra com o Google Play.',
    })
  }
  const sub = await readJson<SubscriptionV2>(response, 'Play Developer API')

  const item = sub.lineItems?.[0]
  if (!item) throw errors.invalid('RECEIPT_INVALID', 'Assinatura sem item')

  let status = STATE[sub.subscriptionState ?? ''] ?? 'expired'
  const expiresAt = item.expiryTime ? new Date(item.expiryTime) : null
  if (status === 'active' && expiresAt && expiresAt < new Date()) status = 'expired'

  return {
    store: 'google',
    storeRef: input.purchaseToken,
    previousStoreRef: sub.linkedPurchaseToken ?? null,
    productId: item.productId,
    status,
    expiresAt,
    autoRenew: item.autoRenewingPlan?.autoRenewEnabled ?? false,
    environment: sub.testPurchase ? 'sandbox' : 'production',
    cancelReason: cancelReason(sub),
    accountToken: sub.externalAccountIdentifiers?.obfuscatedExternalAccountId?.toLowerCase() ?? null,
    acknowledged: sub.acknowledgementState === 'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED',
  }
}

/**
 * Confirma a compra no Google. Sem isto em três dias o Google **reembolsa
 * sozinho** — então só se confirma depois de gravar a entitlement.
 */
export async function acknowledgeGooglePurchase(productId: string, purchaseToken: string): Promise<void> {
  const url = `${base()}/purchases/subscriptions/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`
  const response = await outbound(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${await accessToken()}`, 'content-type': 'application/json' },
    body: '{}',
  })
  if (!response.ok) throw new Error(`acknowledge respondeu ${response.status}`)
}

/** O corpo do push do Pub/Sub, depois de decodificado. */
export type PlayNotification = {
  packageName?: string
  subscriptionNotification?: { notificationType: number; purchaseToken: string; subscriptionId: string }
  testNotification?: object
}

export function decodePubSubMessage(message: { data?: string }): PlayNotification {
  try {
    return JSON.parse(Buffer.from(message.data ?? '', 'base64').toString('utf8')) as PlayNotification
  } catch {
    throw errors.invalid('NOTIFICATION_INVALID', 'Mensagem do Pub/Sub ilegível')
  }
}
