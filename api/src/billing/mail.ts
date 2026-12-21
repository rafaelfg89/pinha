/**
 * Os e-mails de serviço da assinatura, enviados pelo Resend.
 *
 * Só serviço: recibo, renovação, problema no pagamento, cancelamento e
 * devolução. Nada aqui é propaganda, por isso não há descadastro. A venda é só
 * no Brasil por enquanto, então só português.
 */

import { env } from '../env.ts'
import { outbound, readJson } from '../lib/outbound.ts'

export type Mail = { subject: string; lines: string[]; button?: { label: string; path: string } }

const day = (date: Date) => date.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Sao_Paulo' })
const money = (cents: number) => `R$ ${(cents / 100).toFixed(2).replace('.', ',')}`

export const welcomeMail = (until: Date, renews: boolean): Mail => ({
  subject: 'Sua Pinha Cloud está pronta',
  lines: [
    'Que bom ter você aqui.',
    'Entre no Pinha Book com esta mesma conta, no celular e no computador, e seus livros vão junto.',
    renews ? `Sua assinatura renova em ${day(until)}.` : `Sua assinatura vale até ${day(until)}.`,
    'Se mudar de ideia nos próximos 7 dias, devolvemos tudo.',
  ],
  button: { label: 'Ver minha conta', path: '/' },
})

export const renewalMail = (at: Date, amountCents: number, renews: boolean): Mail => ({
  subject: renews ? `Sua Pinha Cloud renova em ${day(at)}` : `Sua Pinha Cloud vai até ${day(at)}`,
  lines: renews
    ? [`No dia ${day(at)}, a renovação de ${money(amountCents)} será cobrada no seu cartão.`, 'Quer trocar de plano ou cancelar? É só entrar na sua conta antes dessa data.']
    : [`O ano que você pagou por Pix termina em ${day(at)}.`, 'Para continuar com seus livros em todos os aparelhos, assine de novo. Os dias que faltam não se perdem.'],
  button: { label: renews ? 'Ver minha assinatura' : 'Continuar na Pinha Cloud', path: '/subscription' },
})

export const paymentFailedMail = (until: Date): Mail => ({
  subject: 'Seu cartão não passou na renovação',
  lines: ['Acontece: pode ser limite, validade ou uma trava do banco.', `Tudo segue funcionando até ${day(until)}. Resolva até lá para não perder nada.`],
  button: { label: 'Resolver agora', path: '/' },
})

export const cancelledMail = (until: Date): Mail => ({
  subject: 'Assinatura cancelada',
  lines: [
    'Este é o seu comprovante: não haverá outra cobrança.',
    `Você continua com tudo até ${day(until)}. Depois, seus livros na nuvem ficam prontos para baixar por mais ${env.CLOUD_GRACE_DAYS} dias.`,
    'Sua conta gratuita continua com você. Boas leituras.',
  ],
  button: { label: 'Ver minha conta', path: '/subscription' },
})

export const refundedMail = (): Mail => ({
  subject: 'Devolução a caminho',
  lines: ['Pedimos a devolução do valor inteiro.', 'No Pix, ele costuma cair no mesmo dia. No cartão, aparece em até duas faturas.', 'Sua conta gratuita continua com você.'],
})

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

export function renderMail(mail: Mail): { html: string; text: string } {
  const url = mail.button ? `${env.ACCOUNT_URL}${mail.button.path}` : null
  const html = `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#F6EEE3;color:#161513;font:17px/1.6 Georgia,serif">
<div style="max-width:520px;margin:0 auto;padding:40px 24px"><p style="font-weight:bold;font-size:20px;margin:0 0 28px">Pinha Book</p>
<h1 style="font-size:28px;line-height:1.2;margin:0 0 20px">${escape(mail.subject)}</h1>
${mail.lines.map((l) => `<p style="margin:0 0 14px">${escape(l)}</p>`).join('\n')}
${url ? `<p style="margin:28px 0"><a href="${escape(url)}" style="display:inline-block;background:#161513;color:#F6EEE3;padding:14px 26px;border-radius:4px;text-decoration:none;font-weight:bold">${escape(mail.button!.label)}</a></p>` : ''}
<p style="margin:32px 0 0;color:#5C564E;font-size:14px">Studio Araucaria. Dúvidas? Responda este e-mail.</p></div></body></html>`
  return { html, text: [mail.subject, '', ...mail.lines, ...(url ? ['', `${mail.button!.label}: ${url}`] : [])].join('\n') }
}

export async function sendMail(to: string, mail: Mail): Promise<void> {
  const response = await outbound('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: env.MAIL_FROM, reply_to: env.MAIL_REPLY_TO, to: [to], subject: mail.subject, ...renderMail(mail) }),
  })
  await readJson(response, 'Resend')
}
