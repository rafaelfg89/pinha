/**
 * A assinatura vendida no site.
 *
 *   GET  /v1/billing/plans                      os planos e se a venda está aberta (público)
 *   GET  /v1/billing                            assinatura e pagamentos da conta
 *   POST /v1/billing/checkout  { productId }   cartão → { subscriptionId, url }, a página do Asaas
 *   POST /v1/billing/pix  { productId, name, cpf }  → { subscriptionId }
 *   GET  /v1/billing/pix/:id                    → o código Pix para pagar, ou { status: paid }
 *   GET  /v1/billing/checkout/:id               → { status: paid | waiting }
 *   POST /v1/billing/change-plan { productId }  vale na próxima cobrança
 *   POST /v1/billing/card-change                → { subscriptionId, url }, a página do Asaas para o cartão novo
 *   POST /v1/billing/cancel                     para de renovar
 *   POST /v1/billing/refund                     desiste em até 7 dias
 *
 *   POST /v1/webhooks/asaas                     avisos do provedor
 */

import type { FastifyInstance } from 'fastify'
import rateLimit from '@fastify/rate-limit'
import { z } from 'zod'
import { db } from '../db/client.ts'
import { currentAccount, requireAccount } from '../auth/guard.ts'
import { billingConfigured, webhookShape } from '../billing/asaas.ts'
import { env } from '../env.ts'
import { safeEqual } from '../lib/crypto.ts'
import { errors, ok } from '../lib/http.ts'
import {
  billingSummary,
  cancelRenewal,
  changePlan,
  checkoutStatus,
  listPlans,
  pixToPay,
  refund,
  startCardChange,
  startCheckout,
  startPix,
  syncByReference,
} from '../modules/billing.ts'

const productId = z.string().min(1).max(100)

export async function billingRoutes(app: FastifyInstance) {
  app.get('/v1/billing/plans', async () => {
    const plans = await listPlans(db)
    return ok({ open: billingConfigured() && plans.length > 0, plans })
  })

  await app.register(async (authed) => {
    authed.addHook('preHandler', requireAccount)

    authed.get('/v1/billing', async (req) => ok(await billingSummary(db, currentAccount(req).id)))

    // As duas falam com o Asaas, cuja chave é uma só para todo o serviço: teto por conta.
    await authed.register(async (waiting) => {
      await waiting.register(rateLimit, {
        max: 30,
        timeWindow: '1 minute',
        hook: 'preHandler',
        keyGenerator: (req) => `billing-read:${req.account?.id ?? req.ip}`,
      })

      waiting.get('/v1/billing/checkout/:id', async (req) => {
        const { id } = z.object({ id: z.string().uuid() }).parse(req.params)
        return ok({ status: await checkoutStatus(db, currentAccount(req).id, id) })
      })

      waiting.get('/v1/billing/pix/:id', async (req) => {
        const { id } = z.object({ id: z.string().uuid() }).parse(req.params)
        return ok(await pixToPay(db, currentAccount(req).id, id))
      })
    })

    // Cada uma destas fala com o provedor e mexe em dinheiro: teto próprio, por conta.
    await authed.register(async (paying) => {
      await paying.register(rateLimit, {
        max: 10,
        timeWindow: '1 minute',
        hook: 'preHandler',
        keyGenerator: (req) => `billing:${req.account?.id ?? req.ip}`,
      })
      paying.post('/v1/billing/checkout', async (req) => {
        const body = z.object({ productId }).parse(req.body)
        return ok(await startCheckout(db, currentAccount(req).id, body))
      })
      // O CPF passa daqui direto para o Asaas: nunca em log, nunca no banco.
      paying.post('/v1/billing/pix', async (req) => {
        const body = z.object({ productId, name: z.string().max(120), cpf: z.string().max(20) }).parse(req.body)
        return ok(await startPix(db, currentAccount(req).id, body))
      })
      paying.post('/v1/billing/change-plan', async (req) => {
        const { id } = currentAccount(req)
        await changePlan(db, id, z.object({ productId }).parse(req.body).productId)
        return ok(await billingSummary(db, id))
      })
      // O cartão novo é digitado na página do Asaas: o corpo daqui não leva nada.
      paying.post('/v1/billing/card-change', async (req) => ok(await startCardChange(db, currentAccount(req).id)))
      paying.post('/v1/billing/cancel', async (req) => {
        const { id } = currentAccount(req)
        await cancelRenewal(db, id)
        return ok(await billingSummary(db, id))
      })
      paying.post('/v1/billing/refund', async (req) => {
        const { id } = currentAccount(req)
        await refund(db, id)
        return ok(await billingSummary(db, id))
      })
    })
  })

  /**
   * O Asaas manda o segredo que nós cadastramos. O corpo só diz de qual
   * contratação se trata: o valor e o estado vêm da API deles, perguntados na
   * hora. Falhou? O erro faz o Asaas reenviar, e repetir não muda nada.
   */
  app.post('/v1/webhooks/asaas', async (req, reply) => {
    const token = req.headers['asaas-access-token']
    if (!env.ASAAS_WEBHOOK_TOKEN || typeof token !== 'string' || !safeEqual(token, env.ASAAS_WEBHOOK_TOKEN)) {
      throw errors.forbidden('WEBHOOK_TOKEN_INVALID', 'Aviso sem o segredo combinado')
    }
    const { payment, checkout, subscription } = webhookShape.parse(req.body)
    await syncByReference(db, {
      checkout: payment?.checkoutSession ?? subscription?.checkoutSession ?? checkout?.id,
      subscription: payment?.subscription ?? subscription?.id,
      payment: payment?.id,
    })
    return reply.status(204).send()
  })
}
