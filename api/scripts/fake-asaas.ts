/**
 * Um Asaas de mentira, com página de pagamento, para ver a assinatura inteira
 * no navegador sem conta nem dinheiro:
 *
 *   npm run fake:asaas            (na pasta api)
 *
 * No .env da API: ASAAS_API_KEY e ASAAS_WEBHOOK_TOKEN com qualquer valor de
 * mentira, e ASAAS_API_URL=http://127.0.0.1:3350. A API recusa esse endereço em
 * produção. Não substitui o teste no Sandbox do Asaas.
 */
import { createServer } from 'node:http'
import { FakeAsaas } from '../src/test/fakeAsaas.ts'

const PORT = 3350
const origin = `http://127.0.0.1:${PORT}`
const asaas = new FakeAsaas(origin)

const page = (body: string) => `<!doctype html><meta charset="utf-8"><title>Pagamento de mentira</title><body style="font:18px/1.6 system-ui;max-width:420px;margin:80px auto;padding:0 20px"><p style="color:#c03a25"><b>Ambiente de teste.</b> Nada é cobrado.</p>${body}`
const button = (action: string, label: string) => `<form method="post" action="${action}"><button style="font:inherit;padding:12px 24px;margin:6px 0">${label}</button></form>`

createServer((req, res) => {
  const url = new URL(req.url ?? '/', origin)
  const chunks: Buffer[] = []
  req.on('data', (c: Buffer) => chunks.push(c))
  req.on('end', () => {
    const go = (to: string) => res.writeHead(303, { location: to }).end()
    const show = /^\/checkoutSession\/show\/([\w-]+)$/.exec(url.pathname)
    const act = /^\/checkoutSession\/(pay|cancel)\/([\w-]+)$/.exec(url.pathname)
    const checkout = asaas.checkouts.get(show?.[1] ?? act?.[2] ?? '')
    if (show && checkout) {
      const how = checkout.method === 'PIX' ? 'Pix' : 'cartão final 4821'
      return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(
        page(`<h1>${checkout.name}</h1><p>R$ ${checkout.value.toFixed(2).replace('.', ',')} · ${how}</p>${button(`/checkoutSession/pay/${checkout.id}`, 'Pagar')}${button(`/checkoutSession/cancel/${checkout.id}`, 'Desistir')}`),
      )
    }
    if (act && checkout && req.method === 'POST') {
      if (act[1] === 'cancel') return go(checkout.cancelUrl)
      if (!checkout.paid) asaas.pay(checkout.id)
      return go(checkout.successUrl)
    }
    // O Pix é pago na tela do Pinha Book; aqui fica o "app do banco" de mentira.
    const payPix = /^\/pix\/pay\/([\w-]+)$/.exec(url.pathname)
    if (payPix && req.method === 'POST') {
      const p = asaas.payments.get(payPix[1]!)
      if (p && !p.deleted && p.status === 'PENDING') asaas.payPix(p.id)
      return go('/')
    }
    if (url.pathname === '/') {
      const open = [...asaas.payments.values()].filter((p) => p.billingType === 'PIX' && p.status === 'PENDING' && !p.deleted)
      const list = open.map((p) => `<p>Pix de R$ ${p.value.toFixed(2).replace('.', ',')}</p>${button(`/pix/pay/${p.id}`, 'Pagar este Pix')}`).join('')
      return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page(`<h1>App do banco de mentira</h1>${list || '<p>Nenhum Pix esperando.</p>'}`))
    }
    if (url.pathname.startsWith('/v3/')) {
      const text = Buffer.concat(chunks).toString('utf8')
      const { status, json } = asaas.handle(req.method ?? 'GET', url, text ? JSON.parse(text) : null)
      return res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(json))
    }
    return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page('<h1>Recibo de mentira</h1>'))
  })
}).listen(PORT, '127.0.0.1', () => console.log(`Asaas de mentira em ${origin}`))
