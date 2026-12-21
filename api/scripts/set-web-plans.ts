/**
 * Grava os planos vendidos no site. Preço é dado: mudou aqui, rode de novo.
 * Quem já assina no cartão continua pagando o preço antigo até trocar de plano.
 *
 *   npm run plans:set
 *
 * Os valores são os aprovados em docs/SITE-E-ASSINATURA.md, e os mesmos de
 * site/config.mjs, que os mostra antes de a pessoa entrar.
 */
import { closeConnection, db } from '../src/db/client.ts'
import { storeProduct } from '../src/db/schema.ts'

const PLANS = [
  { productId: 'pinha_cloud_yearly', period: 'yearly' as const, priceCents: 5990 },
  { productId: 'pinha_cloud_monthly', period: 'monthly' as const, priceCents: 790 },
]

for (const plan of PLANS) {
  await db
    .insert(storeProduct)
    .values({ store: 'web', currency: 'BRL', active: true, ...plan })
    .onConflictDoUpdate({ target: [storeProduct.store, storeProduct.productId], set: { priceCents: plan.priceCents, period: plan.period, active: true } })
}
console.log(PLANS.map((p) => `${p.productId}: R$ ${(p.priceCents / 100).toFixed(2)}`).join('\n'))
await closeConnection()
