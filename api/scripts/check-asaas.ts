/**
 * Confere a ligação com o Asaas, no ambiente do .env:
 *
 *   npm run asaas:check              a chave funciona? abre uma página de pagamento de exemplo
 *   npm run asaas:check -- --webhook cadastra os avisos (precisa de PUBLIC_API_URL em HTTPS)
 *
 * No Sandbox nada é cobrado. Em produção ele se recusa a criar a página de exemplo.
 */
import { randomUUID } from 'node:crypto'
import { createCheckout, listPayments, registerWebhook } from '../src/billing/asaas.ts'
import { env } from '../src/env.ts'
import { DomainError } from '../src/lib/http.ts'
import { localDay } from '../src/lib/localDay.ts'

try {
  await listPayments({ checkout: randomUUID(), subscription: null })
  console.log(`Chave aceita. Ambiente: ${env.ASAAS_ENVIRONMENT}${env.ASAAS_API_URL ? ' (provedor de mentira)' : ''}.`)

  if (process.argv.includes('--webhook')) {
    if (!env.PUBLIC_API_URL.startsWith('https://') || !env.ASAAS_WEBHOOK_TOKEN) {
      throw new Error('para cadastrar os avisos, PUBLIC_API_URL precisa ser HTTPS e ASAAS_WEBHOOK_TOKEN precisa existir')
    }
    await registerWebhook(`${env.PUBLIC_API_URL}/v1/webhooks/asaas`, env.ASAAS_WEBHOOK_TOKEN, env.MAIL_REPLY_TO)
    console.log(`Avisos cadastrados em ${env.PUBLIC_API_URL}/v1/webhooks/asaas`)
  } else if (env.ASAAS_ENVIRONMENT === 'sandbox') {
    const { url } = await createCheckout({
      reference: randomUUID(),
      name: 'Pinha Cloud',
      description: 'Página de teste',
      amountCents: 5990,
      period: 'yearly',
      firstDueOn: localDay(new Date()),
    })
    console.log(`Página de pagamento de exemplo: ${url}`)
  }
} catch (e) {
  const cause = e instanceof DomainError && e.cause instanceof Error ? `: ${e.cause.message}` : ''
  console.error(`Não deu certo. ${(e as Error).message}${cause}`)
  process.exitCode = 1
}
