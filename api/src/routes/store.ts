/**
 * Assinatura pelas lojas. O app compra na loja e manda o recibo para cá; o
 * servidor valida com a loja e grava em `entitlement`.
 *
 *   GET  /v1/store/products                            os planos à venda (público)
 *   POST /v1/store/apple      { signedTransaction, signedRenewalInfo? }
 *   POST /v1/store/google     { purchaseToken, packageName? }
 *   GET  /v1/store/microsoft/ticket                    → { serviceTicket, publisherUserId }
 *   POST /v1/store/microsoft  { storeIdKey, productId }
 *
 *   POST /v1/webhooks/apple   { signedPayload }        App Store Server Notifications v2
 *   POST /v1/webhooks/google  (push do Pub/Sub)        Real-time developer notifications
 *
 * Toda rota de compra devolve o estado da nuvem depois da validação — o app
 * não precisa de uma segunda chamada para saber se liberou.
 */

import type { FastifyInstance } from 'fastify'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '../db/client.ts'
import { account, storeEvent, storeProduct } from '../db/schema.ts'
import { bearer, currentAccount, requireAccount } from '../auth/guard.ts'
import { verifyGooglePushToken } from '../auth/providers.ts'
import { unwrapDbError } from '../lib/dbErrors.ts'
import { errors, ok } from '../lib/http.ts'
import { applyPurchase, cloudAccess, type VerifiedPurchase } from '../modules/entitlements.ts'
import { verifyAppleNotification, verifyAppleTransaction } from '../stores/apple.ts'
import { acknowledgeGooglePurchase, decodePubSubMessage, verifyGooglePurchase } from '../stores/google.ts'
import { microsoftServiceTicket, verifyMicrosoftPurchase } from '../stores/microsoft.ts'

const jws = z.string().min(20).max(32_768)

async function storeAccountToken(accountId: string): Promise<string> {
  const [row] = await db
    .select({ token: account.storeAccountToken })
    .from(account)
    .where(eq(account.id, accountId))
    .limit(1)
  if (!row) throw errors.unauthenticated()
  return row.token
}

/**
 * A notificação já foi processada? Grava e responde numa instrução só: a
 * loja reenvia até receber 200, e o reenvio não pode aplicar duas vezes.
 */
async function firstDelivery(store: 'apple' | 'google', notificationId: string, type: string): Promise<boolean> {
  const inserted = await db
    .insert(storeEvent)
    .values({ store, notificationId, type, result: 'received' })
    .onConflictDoNothing()
    .returning({ id: storeEvent.id })
  return inserted.length > 0
}

async function markResult(store: 'apple' | 'google', notificationId: string, result: string) {
  await db
    .update(storeEvent)
    .set({ result })
    .where(and(eq(storeEvent.store, store), eq(storeEvent.notificationId, notificationId)))
}

export async function storeRoutes(app: FastifyInstance) {
  app.get('/v1/store/products', async () => {
    const rows = await db
      .select({ store: storeProduct.store, productId: storeProduct.productId, period: storeProduct.period })
      .from(storeProduct)
      .where(eq(storeProduct.active, true))
    return ok(rows)
  })

  await app.register(async (authed) => {
    authed.addHook('preHandler', requireAccount)

    const finish = async (accountId: string, purchase: VerifiedPurchase) => {
      await applyPurchase(db, accountId, purchase)
      return ok({ cloud: await cloudAccess(db, accountId) })
    }

    authed.post('/v1/store/apple', async (req) => {
      const body = z.object({ signedTransaction: jws, signedRenewalInfo: jws.optional() }).parse(req.body)
      const purchase = await verifyAppleTransaction(body.signedTransaction, body.signedRenewalInfo)
      return finish(currentAccount(req).id, purchase)
    })

    authed.post('/v1/store/google', async (req) => {
      const body = z
        .object({ purchaseToken: z.string().min(10).max(4096), packageName: z.string().max(200).optional() })
        .parse(req.body)
      const { acknowledged, ...purchase } = await verifyGooglePurchase(body)
      const { id } = currentAccount(req)
      const response = await finish(id, purchase)

      // Confirma depois de gravar: se a confirmação falhar, o laço de hora em
      // hora não tenta de novo, mas o próximo recibo (ou a RTDN) sim — e o
      // Google dá três dias.
      if (!acknowledged && (purchase.status === 'active' || purchase.status === 'grace')) {
        await acknowledgeGooglePurchase(purchase.productId, body.purchaseToken).catch((e: Error) =>
          req.log.warn({ reason: e.message }, 'acknowledge do Google falhou'),
        )
      }
      return response
    })

    authed.get('/v1/store/microsoft/ticket', async (req) => {
      const publisherUserId = await storeAccountToken(currentAccount(req).id)
      return ok({ serviceTicket: await microsoftServiceTicket(), publisherUserId })
    })

    authed.post('/v1/store/microsoft', async (req) => {
      const body = z
        .object({ storeIdKey: z.string().min(20).max(8192), productId: z.string().min(1).max(100) })
        .parse(req.body)
      const { id } = currentAccount(req)
      const purchase = await verifyMicrosoftPurchase({ ...body, publisherUserId: await storeAccountToken(id) })
      return finish(id, purchase)
    })
  })

  // ------------------------------------------------------------ notificações

  app.post('/v1/webhooks/apple', async (req, reply) => {
    const { signedPayload } = z.object({ signedPayload: jws }).parse(req.body)
    const { notification, purchase } = await verifyAppleNotification(signedPayload)

    if (!(await firstDelivery('apple', notification.notificationUUID, notification.notificationType))) {
      return reply.status(200).send()
    }
    if (purchase) {
      await applyPurchase(db, null, purchase)
        .then(() => markResult('apple', notification.notificationUUID, 'applied'))
        .catch(async (e: Error) => {
          // Produto desconhecido ou recibo de outra conta: registra e responde
          // 200 mesmo assim. Devolver erro faria a Apple reenviar para sempre.
          await markResult('apple', notification.notificationUUID, `ignored: ${unwrapDbError(e).message.slice(0, 80)}`)
        })
    } else {
      await markResult('apple', notification.notificationUUID, 'no_transaction')
    }
    return reply.status(200).send()
  })

  app.post('/v1/webhooks/google', async (req, reply) => {
    const token = bearer(req)
    if (!token) throw errors.forbidden('PUBSUB_TOKEN_MISSING', 'Push sem token')
    await verifyGooglePushToken(token)

    const body = z
      .object({ message: z.object({ data: z.string().max(65_536).optional(), messageId: z.string().max(200) }) })
      .parse(req.body)
    if (!(await firstDelivery('google', body.message.messageId, 'rtdn'))) return reply.status(204).send()

    const notification = decodePubSubMessage(body.message)
    const sub = notification.subscriptionNotification
    if (!sub) {
      await markResult('google', body.message.messageId, 'no_subscription')
      return reply.status(204).send()
    }

    // Nunca acreditar no corpo: o token serve só para perguntar ao Google.
    try {
      const { acknowledged: _ack, ...purchase } = await verifyGooglePurchase({
        purchaseToken: sub.purchaseToken,
        packageName: notification.packageName,
      })
      await applyPurchase(db, null, purchase)
      await markResult('google', body.message.messageId, 'applied')
    } catch (e) {
      await markResult('google', body.message.messageId, `ignored: ${unwrapDbError(e).message.slice(0, 80)}`)
    }
    return reply.status(204).send()
  })
}
