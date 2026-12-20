/**
 * Microsoft Store (o Pinha no Windows).
 *
 * O fluxo da Microsoft para validar compra no servidor tem três passos:
 *
 * 1. O servidor pede ao Entra ID (Azure AD) um token com a audience
 *    `…/b2b/keys/create/collections` e o entrega ao app (`/v1/store/microsoft/ticket`).
 * 2. O app chama `StoreContext.GetCustomerCollectionsIdAsync(token, publisherUserId)`
 *    e recebe a "chave de ID da Microsoft Store", que manda para cá.
 * 3. O servidor consulta a Collections API com essa chave e um token próprio
 *    (audience `https://onestore.microsoft.com`).
 *
 * O `publisherUserId` é o `storeAccountToken` da conta, e volta em
 * `localTicketReference`: é o que prende a compra à conta.
 *
 * A Microsoft não manda notificação de renovação. A entitlement guarda o
 * `endDate`, e o app do Windows revalida ao abrir — ver o README.
 */

import { env } from '../env.ts'
import { errors } from '../lib/http.ts'
import { outbound, readJson } from '../lib/outbound.ts'
import type { VerifiedPurchase } from '../modules/entitlements.ts'

export function isMicrosoftStoreConfigured(): boolean {
  return Boolean(env.MS_TENANT_ID && env.MS_CLIENT_ID && env.MS_CLIENT_SECRET)
}

const notConfigured = () =>
  errors.invalid('STORE_NOT_CONFIGURED', 'Microsoft Store não configurada', {
    userMessage: 'A compra pela Microsoft Store ainda não está disponível.',
  })

async function entraToken(resource: string): Promise<string> {
  const response = await outbound(
    `https://login.microsoftonline.com/${encodeURIComponent(env.MS_TENANT_ID!)}/oauth2/token`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: env.MS_CLIENT_ID!,
        client_secret: env.MS_CLIENT_SECRET!,
        resource,
      }),
    },
  )
  return (await readJson<{ access_token: string }>(response, 'Entra ID')).access_token
}

/** O token que o app usa para criar a chave de coleções. Só serve para isso. */
export async function microsoftServiceTicket(): Promise<string> {
  if (!isMicrosoftStoreConfigured()) throw notConfigured()
  return entraToken('https://onestore.microsoft.com/b2b/keys/create/collections')
}

type CollectionItem = {
  productId: string
  status?: string
  endDate?: string
  recurrenceId?: string
  id?: string
  transactionId?: string
  localTicketReference?: string
  isTrial?: boolean
}

export async function verifyMicrosoftPurchase(input: {
  storeIdKey: string
  publisherUserId: string
  productId: string
}): Promise<VerifiedPurchase> {
  if (!isMicrosoftStoreConfigured()) throw notConfigured()

  const response = await outbound('https://collections.mp.microsoft.com/v8.0/collections/query', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${await entraToken('https://onestore.microsoft.com')}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      beneficiaries: [{ identityType: 'b2b', identityValue: input.storeIdKey, localTicketReference: input.publisherUserId }],
      productTypes: ['Durable'],
      validityType: 'All',
    }),
  })
  const body = await readJson<{ items?: CollectionItem[] }>(response, 'Microsoft Collections')

  const item = (body.items ?? []).find((i) => i.productId === input.productId)
  if (!item) {
    throw errors.invalid('RECEIPT_INVALID', 'A Microsoft não tem esta compra para a conta', {
      userMessage: 'Não conseguimos confirmar a compra com a Microsoft Store.',
    })
  }

  const expiresAt = item.endDate ? new Date(item.endDate) : null
  const status =
    item.status === 'Revoked' || item.status === 'Banned'
      ? 'revoked'
      : item.status === 'Active' && (!expiresAt || expiresAt > new Date())
        ? 'active'
        : 'expired'

  return {
    store: 'microsoft',
    storeRef: item.recurrenceId ?? item.id ?? item.transactionId ?? `${input.publisherUserId}:${item.productId}`,
    productId: item.productId,
    status,
    expiresAt,
    autoRenew: status === 'active',
    environment: 'production',
    accountToken: item.localTicketReference?.toLowerCase() ?? input.publisherUserId.toLowerCase(),
  }
}
