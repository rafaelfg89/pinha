/**
 * Os e-mails de serviço da assinatura, enviados pelo Resend.
 *
 * Só serviço: recibo, renovação, problema no pagamento, cancelamento e
 * devolução. Nada aqui é propaganda, por isso não há descadastro. A venda é só
 * no Brasil por enquanto, então só português.
 *
 * O desenho está no Figma, página "Site e assinatura", seção "E-mails". O HTML
 * é de tabela com estilo em linha porque o Gmail e o Outlook ignoram quase todo
 * o resto. Fraunces e Shantell Sans vêm do site; onde a fonte não carrega
 * (Gmail), ficam Georgia e Arial. Logo e colinas são PNG em `site/assets/email/`.
 */

import { env } from '../env.ts'
import { outbound, readJson } from '../lib/outbound.ts'

/** A cor do papel atrás do cartão: sálvia quando está tudo certo, manteiga para lembrete, rosa para atenção. */
export type Paper = 'sage' | 'butter' | 'rose'
/** O selo no topo do cartão, como `v2/Site/Selo`. */
export type Badge = { tone: 'active' | 'attention' | 'closed'; label: string }

export type Mail = {
  subject: string
  /** O título grande. Sem ele, vale o assunto. */
  title?: string
  badge?: Badge
  paper: Paper
  lines: string[]
  /** O resumo em linhas: rótulo à esquerda, valor à direita. */
  rows?: Array<[string, string]>
  /** Texto menor, depois do resumo. */
  note?: string
  button?: { label: string; path: string }
}

export type Period = 'monthly' | 'yearly'
export type Method = 'card' | 'pix'

const DAY = 86_400_000

const day = (date: Date) => date.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Sao_Paulo' })
const money = (cents: number) => `R$ ${(cents / 100).toFixed(2).replace('.', ',')}`
const planName = (period: Period) => (period === 'yearly' ? 'Anual' : 'Mensal')
const paidWith = (method: Method, cardLastDigits: string | null) =>
  method === 'pix' ? 'Pix' : cardLastDigits ? `Cartão final ${cardLastDigits}` : 'Cartão'

export type WelcomeFacts = { until: Date; renews: boolean; period: Period | null; amountCents: number | null; method: Method; cardLastDigits: string | null }

export const welcomeMail = (f: WelcomeFacts): Mail => ({
  subject: 'Sua Pinha Cloud está pronta',
  badge: { tone: 'active', label: 'Ativa' },
  paper: 'sage',
  lines: ['Que bom ter você aqui. Entre no Pinha Book com esta mesma conta, no celular e no computador, e seus livros vão junto.'],
  rows: [
    ...(f.period ? [['Plano', planName(f.period)] as [string, string]] : []),
    ...(f.amountCents !== null ? [['Valor', money(f.amountCents)] as [string, string]] : []),
    ['Pagamento', paidWith(f.method, f.cardLastDigits)],
    [f.renews ? 'Renova em' : 'Vale até', day(f.until)],
  ],
  note: 'Se mudar de ideia nos próximos 7 dias, devolvemos tudo.',
  button: { label: 'Ver minha conta', path: '/' },
})

export type RenewalFacts = { at: Date; daysLeft: number; renews: boolean; period: Period; amountCents: number; cardLastDigits: string | null }

export const renewalMail = (f: RenewalFacts): Mail =>
  f.renews
    ? {
        subject: `Sua Pinha Cloud renova em ${day(f.at)}`,
        badge: { tone: 'active', label: `Renova em ${f.daysLeft} dias` },
        paper: 'butter',
        lines: ['Nesse dia, a renovação será cobrada no seu cartão. Você não precisa fazer nada.'],
        rows: [
          ['Plano', planName(f.period)],
          ['Valor', money(f.amountCents)],
          ['Cartão', f.cardLastDigits ? `Final ${f.cardLastDigits}` : 'O mesmo da assinatura'],
        ],
        note: 'Quer trocar de plano ou cancelar? É só entrar na sua conta antes dessa data.',
        button: { label: 'Ver minha assinatura', path: '/subscription' },
      }
    : {
        subject: `Sua Pinha Cloud vai até ${day(f.at)}`,
        badge: { tone: 'attention', label: `Termina em ${f.daysLeft} dias` },
        paper: 'butter',
        lines: ['O ano que você pagou por Pix termina nessa data.', 'Para continuar com seus livros na nuvem, é só assinar de novo. Os dias que faltam não se perdem.'],
        button: { label: 'Continuar na Pinha Cloud', path: '/subscription' },
      }

export const paymentFailedMail = (until: Date): Mail => ({
  subject: 'Seu cartão não passou na renovação',
  badge: { tone: 'attention', label: 'Pagamento pendente' },
  paper: 'rose',
  lines: ['Acontece: pode ser limite, validade ou uma trava do banco.', `Tudo segue funcionando até ${day(until)}. Até lá, tente de novo no mesmo cartão ou troque por outro na sua conta.`],
  button: { label: 'Resolver agora', path: '/' },
})

export type CardChangedFacts = { cardLastDigits: string | null; nextChargeOn: Date; period: Period | null; amountCents: number | null }

/** Também é um aviso de segurança: se não foi a pessoa, ela fica sabendo na hora. */
export const cardChangedMail = (f: CardChangedFacts): Mail => ({
  subject: 'Cartão trocado',
  badge: { tone: 'active', label: 'Cartão novo' },
  paper: 'sage',
  lines: ['Pronto. As próximas cobranças da Pinha Cloud vão para o cartão novo, e o anterior não será mais cobrado.'],
  rows: [
    ['Cartão', f.cardLastDigits ? `Final ${f.cardLastDigits}` : 'O novo'],
    ...(f.period ? [['Plano', planName(f.period)] as [string, string]] : []),
    ...(f.amountCents !== null ? [['Valor', money(f.amountCents)] as [string, string]] : []),
    ['Próxima cobrança', day(f.nextChargeOn)],
  ],
  note: 'Não foi você? Responda este e-mail e a gente ajuda.',
  button: { label: 'Ver minha assinatura', path: '/subscription' },
})

export const cancelledMail = (until: Date): Mail => ({
  subject: 'Assinatura cancelada',
  badge: { tone: 'closed', label: 'Cancelada' },
  paper: 'sage',
  lines: ['Este é o seu comprovante: não haverá outra cobrança.'],
  rows: [
    ['Tudo continua até', day(until)],
    ['Livros para baixar até', day(new Date(until.getTime() + env.CLOUD_GRACE_DAYS * DAY))],
  ],
  note: 'Sua conta gratuita continua com você.',
  button: { label: 'Ver minha conta', path: '/subscription' },
})

export const refundedMail = (amountCents: number | null, method: Method): Mail => ({
  subject: 'Devolução a caminho',
  badge: { tone: 'closed', label: 'Devolução pedida' },
  paper: 'sage',
  lines: ['Pedimos a devolução do valor inteiro.'],
  rows: [...(amountCents !== null ? [['Valor', money(amountCents)] as [string, string]] : []), ['Forma', method === 'pix' ? 'Pix' : 'Cartão']],
  note:
    method === 'pix'
      ? 'No Pix, costuma cair no mesmo dia. Sua conta gratuita continua com você.'
      : 'No cartão, aparece em até duas faturas. Sua conta gratuita continua com você.',
})

// -------------------------------------------------------------------- HTML

/** As cores de `Pinha v2 · Cores`, no modo claro. */
const color = {
  paper: '#F6EEE3',
  card: '#FFFCF6',
  ink: '#161513',
  muted: '#5C564E',
  line: '#E2D7C6',
  ember: '#B04A10',
  forest: '#223D31',
  onForest: '#F6EEE3',
  // A legenda do rodapé é o creme a 80% sobre a floresta, já misturado: opacidade falha em vários clientes.
  onForestSoft: '#CCCBBF',
  butter: '#F3C969',
}
const papers: Record<Paper, string> = { sage: '#9AAE8E', butter: '#F3C969', rose: '#F4B3B6' }
const badges: Record<Badge['tone'], string> = { active: '#9AAE8E', attention: '#F9D98A', closed: '#EDE3D4' }

const serif = `'Fraunces', Georgia, 'Times New Roman', serif`
const sans = `'Shantell Sans', 'Trebuchet MS', Arial, sans-serif`

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** O site, onde moram as fontes e as imagens. A área da conta é uma pasta dele. */
const siteUrl = () => new URL(env.ACCOUNT_URL).origin

function fontFaces(site: string): string {
  const face = (family: string, file: string, weight: number) =>
    `@font-face{font-family:'${family}';src:url('${site}/assets/fonts/${file}.woff') format('woff');font-weight:${weight};font-style:normal}`
  return [face('Fraunces', 'Fraunces-Black', 900), face('Fraunces', 'Fraunces-Bold', 700), face('Shantell Sans', 'Shantell-Regular', 400), face('Shantell Sans', 'Shantell-Bold', 700)].join('')
}

const paragraph = (text: string, tone: 'ink' | 'muted' = 'ink') =>
  `<p style="margin:0 0 16px;font-family:${sans};font-size:16px;line-height:24px;color:${color[tone]}">${escape(text)}</p>`

function summary(rows: Array<[string, string]>): string {
  const row = ([label, value]: [string, string]) => `<tr>
<td style="padding:12px 16px 12px 0;border-bottom:1px solid ${color.line};font-family:${sans};font-size:14px;line-height:20px;color:${color.muted}">${escape(label)}</td>
<td align="right" style="padding:12px 0;border-bottom:1px solid ${color.line};font-family:${sans};font-size:16px;line-height:24px;font-weight:bold;color:${color.ink}">${escape(value)}</td>
</tr>`
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px">${rows.map(row).join('')}</table>`
}

function button(label: string, url: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px"><tr>
<td bgcolor="${color.ink}" style="border-radius:4px"><a href="${escape(url)}" style="display:inline-block;padding:16px 28px;font-family:${sans};font-size:16px;line-height:20px;font-weight:bold;color:${color.paper};text-decoration:none;border-radius:4px">${escape(label)}</a></td>
</tr></table>`
}

export function renderMail(mail: Mail): { html: string; text: string } {
  const site = siteUrl()
  const url = mail.button ? `${env.ACCOUNT_URL}${mail.button.path}` : null
  const title = mail.title ?? mail.subject
  const badge = mail.badge
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px"><tr><td bgcolor="${badges[mail.badge.tone]}" style="border-radius:999px;padding:4px 12px;font-family:${sans};font-size:14px;line-height:20px;color:${color.ink}">${escape(mail.badge.label)}</td></tr></table>`
    : ''
  // O papel colorido atrás do cartão: um bloco da cor do papel, com o cartão encostado no canto de cima à esquerda.
  const card = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td bgcolor="${papers[mail.paper]}" style="border-radius:20px;padding:0 8px 8px 0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td class="card" bgcolor="${color.card}" style="border-radius:20px;padding:40px">
${badge}<h1 class="title" style="margin:0 0 16px;font-family:${serif};font-size:32px;line-height:36px;font-weight:900;color:${color.ink}">${escape(title)}</h1>
${mail.lines.map((l) => paragraph(l)).join('\n')}
${mail.rows?.length ? summary(mail.rows) : ''}
${mail.note ? paragraph(mail.note, 'muted') : ''}
${url ? button(mail.button!.label, url) : ''}
<p style="margin:0;font-family:${sans};font-size:18px;line-height:24px;font-weight:bold;color:${color.ember}">Boas leituras,<br>equipe Pinha Book</p>
</td></tr></table>
</td></tr></table>`

  const html = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<title>${escape(mail.subject)}</title>
<style>${fontFaces(site)}@media (max-width:480px){.card{padding:28px 24px!important}.title{font-size:28px!important;line-height:32px!important}}</style>
</head>
<body style="margin:0;padding:0;background:${color.paper}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escape(mail.lines[0] ?? '')}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${color.paper}"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px">
<tr><td style="padding:32px 40px 24px"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td style="padding-right:10px"><img src="${site}/assets/email/logo.png" width="38" height="36" alt="" style="display:block;border:0"></td>
<td style="font-family:${serif};font-size:18px;line-height:24px;font-weight:700;color:${color.ink}">Pinha Book</td>
</tr></table></td></tr>
<tr><td style="padding:0 24px">${card}</td></tr>
<tr><td style="padding-top:32px"><img src="${site}/assets/email/hills.png" width="600" alt="" style="display:block;width:100%;height:auto;border:0"></td></tr>
<tr><td bgcolor="${color.forest}" style="padding:28px 40px 40px">
<p style="margin:0 0 8px;font-family:${serif};font-size:18px;line-height:24px;font-weight:700;color:${color.onForest}">Pinha Book</p>
<p style="margin:0 0 8px;font-family:${sans};font-size:16px;line-height:24px;color:${color.onForest}">Dúvidas? É só responder este e-mail, a gente lê todos.</p>
<p style="margin:0 0 8px;font-family:${sans};font-size:14px;line-height:20px"><a href="${site}" style="color:${color.butter};text-decoration:none">${escape(new URL(site).host)}</a></p>
<p style="margin:0;font-family:${sans};font-size:13px;line-height:18px;color:${color.onForestSoft}">Este é um aviso sobre a sua conta e a sua assinatura. Studio Araucária.</p>
</td></tr>
</table>
</td></tr></table>
</body></html>`

  const text = [
    mail.subject,
    '',
    ...mail.lines,
    ...(mail.rows?.length ? ['', ...mail.rows.map(([label, value]) => `${label}: ${value}`)] : []),
    ...(mail.note ? ['', mail.note] : []),
    ...(url ? ['', `${mail.button!.label}: ${url}`] : []),
    '',
    'Boas leituras,',
    'equipe Pinha Book',
    '',
    'Dúvidas? É só responder este e-mail.',
  ].join('\n')
  return { html, text }
}

export async function sendMail(to: string, mail: Mail): Promise<void> {
  const response = await outbound('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: env.MAIL_FROM, reply_to: env.MAIL_REPLY_TO, to: [to], subject: mail.subject, ...renderMail(mail) }),
  })
  await readJson(response, 'Resend')
}
