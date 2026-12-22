/**
 * O descadastro das ofertas por e-mail. Sem sessão: o link assinado basta.
 *
 *   GET  /v1/mail/unsubscribe?t=…   a página com o botão (abrir o link não descadastra:
 *                                   antivírus e prévias de e-mail abrem links sozinhos)
 *   POST /v1/mail/unsubscribe?t=…   descadastra. É também o "um clique" do Gmail (RFC 8058),
 *                                   que manda `List-Unsubscribe=One-Click` como formulário.
 */

import type { FastifyInstance, FastifyReply } from 'fastify'
import { z } from 'zod'
import { db } from '../db/client.ts'
import { env } from '../env.ts'
import { optOutOfOffers, readUnsubscribeToken } from '../modules/accountMail.ts'

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

function page(reply: FastifyReply, status: number, title: string, text: string, form?: string): FastifyReply {
  const site = new URL(env.ACCOUNT_URL).origin
  const html = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${escape(title)} · Pinha Book</title>
<style>
@font-face{font-family:'Fraunces';src:url('${site}/assets/fonts/Fraunces-Black.woff') format('woff');font-weight:900}
@font-face{font-family:'Shantell Sans';src:url('${site}/assets/fonts/Shantell-Regular.woff') format('woff');font-weight:400}
@font-face{font-family:'Shantell Sans';src:url('${site}/assets/fonts/Shantell-Bold.woff') format('woff');font-weight:700}
body{margin:0;background:#F6EEE3;color:#161513;font-family:'Shantell Sans','Trebuchet MS',Arial,sans-serif;font-size:16px;line-height:24px}
main{max-width:480px;margin:64px auto;padding:0 24px}
.paper{background:#9AAE8E;border-radius:20px;padding:0 8px 8px 0}
.card{background:#FFFCF6;border-radius:20px;padding:40px}
h1{margin:0 0 16px;font-family:'Fraunces',Georgia,serif;font-weight:900;font-size:32px;line-height:36px}
p{margin:0 0 16px}
button{font:inherit;font-weight:700;background:#161513;color:#F6EEE3;border:0;border-radius:4px;padding:16px 28px;cursor:pointer}
a{color:#B04A10}
</style></head>
<body><main><div class="paper"><div class="card">
<h1>${escape(title)}</h1>
<p>${escape(text)}</p>
${form ?? ''}
<p style="margin:0"><a href="${escape(site)}">Voltar ao site</a></p>
</div></div></main></body></html>`
  return reply.status(status).header('cache-control', 'no-store').header('referrer-policy', 'no-referrer').type('text/html; charset=utf-8').send(html)
}

const query = z.object({ t: z.string().max(200) })

const invalid = (reply: FastifyReply) =>
  page(reply, 400, 'Link incompleto', 'Este link de descadastro não está inteiro. Tente abrir de novo pelo e-mail, ou responda o e-mail que a gente tira você da lista.')

export async function mailRoutes(app: FastifyInstance) {
  // O "um clique" chega como formulário, que o servidor já lê (`server.ts`); o corpo não importa.
  app.get('/v1/mail/unsubscribe', async (req, reply) => {
    const parsed = query.safeParse(req.query)
    if (!parsed.success || !readUnsubscribeToken(parsed.data.t)) return invalid(reply)
    const form = `<form method="post" action="?t=${escape(encodeURIComponent(parsed.data.t))}" style="margin:0 0 24px"><button type="submit">Descadastrar</button></form>`
    return page(reply, 200, 'Não quer mais novidades?', 'Com um clique, paramos de mandar ofertas para este e-mail. Os avisos sobre a sua conta e a sua assinatura continuam chegando.', form)
  })

  app.post('/v1/mail/unsubscribe', async (req, reply) => {
    const parsed = query.safeParse(req.query)
    const accountId = parsed.success ? readUnsubscribeToken(parsed.data.t) : null
    if (!accountId) return invalid(reply)
    await optOutOfOffers(db, accountId)
    return page(reply, 200, 'Pronto', 'Você não vai mais receber novidades por e-mail. Os avisos sobre a sua conta e a sua assinatura continuam chegando.')
  })
}
