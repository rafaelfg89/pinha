/**
 * Os e-mails da assinatura: o que vai em cada um e o que nunca pode escapar
 * para o HTML sem tratamento.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { env } from '../env.ts'
import { accountWelcomeMail, cancelledMail, cardChangedMail, cloudLeavingMail, paymentFailedMail, refundedMail, renderMail, renewalMail, welcomeMail, type Mail } from './mail.ts'

const until = new Date('2027-12-22T15:00:00Z')
const site = new URL(env.ACCOUNT_URL).origin

describe('e-mails da assinatura', () => {
  it('boas-vindas traz o recibo: plano, valor, cartão e renovação', () => {
    const mail = welcomeMail({ until, renews: true, period: 'yearly', amountCents: 5990, method: 'card', cardLastDigits: '4821' })
    assert.deepEqual(mail.rows, [
      ['Plano', 'Anual'],
      ['Valor', 'R$ 59,90'],
      ['Pagamento', 'Cartão final 4821'],
      ['Renova em', '22 de dezembro de 2027'],
    ])
    const { html, text } = renderMail(mail)
    assert.match(html, /Cartão final 4821/)
    assert.match(text, /Valor: R\$ 59,90/)
    assert.match(text, new RegExp(`Ver minha conta: ${env.ACCOUNT_URL}/`))
  })

  it('no Pix, a boas-vindas diz até quando vale, sem cartão', () => {
    const mail = welcomeMail({ until, renews: false, period: null, amountCents: null, method: 'pix', cardLastDigits: null })
    assert.deepEqual(mail.rows, [
      ['Pagamento', 'Pix'],
      ['Vale até', '22 de dezembro de 2027'],
    ])
  })

  it('renovação no cartão e fim do ano no Pix têm textos diferentes', () => {
    const card = renewalMail({ at: until, daysLeft: 7, renews: true, period: 'yearly', amountCents: 5990, cardLastDigits: '4821' })
    const pix = renewalMail({ at: until, daysLeft: 30, renews: false, period: 'yearly', amountCents: 5990, cardLastDigits: null })
    assert.equal(card.subject, 'Sua Pinha Cloud renova em 22 de dezembro de 2027')
    assert.equal(card.badge?.label, 'Renova em 7 dias')
    assert.ok(card.rows?.some(([, v]) => v === 'Final 4821'))
    assert.equal(pix.subject, 'Sua Pinha Cloud vai até 22 de dezembro de 2027')
    assert.equal(pix.badge?.label, 'Termina em 30 dias')
    assert.equal(pix.rows, undefined)
  })

  it('troca de cartão confirma o cartão novo e a próxima cobrança', () => {
    const mail = cardChangedMail({ cardLastDigits: '1111', nextChargeOn: until, period: 'yearly', amountCents: 5990 })
    assert.equal(mail.subject, 'Cartão trocado')
    assert.deepEqual(mail.rows, [
      ['Cartão', 'Final 1111'],
      ['Plano', 'Anual'],
      ['Valor', 'R$ 59,90'],
      ['Próxima cobrança', '22 de dezembro de 2027'],
    ])
    assert.match(renderMail(mail).text, /Não foi você\?/)
  })

  it('cancelamento diz até quando os livros ficam para baixar', () => {
    const mail = cancelledMail(until)
    const graceEnd = new Date(until.getTime() + env.CLOUD_GRACE_DAYS * 86_400_000)
    assert.deepEqual(mail.rows?.[1], ['Livros para baixar até', graceEnd.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Sao_Paulo' })])
  })

  it('devolução no Pix e no cartão avisa o prazo certo, e sem botão', () => {
    assert.match(refundedMail(5990, 'pix').note!, /mesmo dia/)
    assert.match(refundedMail(5990, 'card').note!, /duas faturas/)
    assert.equal(refundedMail(null, 'card').rows?.length, 1)
    assert.doesNotMatch(renderMail(refundedMail(5990, 'pix')).html, /<a href="[^"]*\/conta/)
  })

  it('cartão recusado leva para resolver na conta', () => {
    const { html } = renderMail(paymentFailedMail(until))
    assert.match(html, /Resolver agora/)
    assert.ok(html.includes(`href="${env.ACCOUNT_URL}/"`))
  })

  it('logo, colinas e fontes vêm do próprio site', () => {
    const { html } = renderMail(paymentFailedMail(until))
    assert.ok(html.includes(`src="${site}/assets/email/logo.png"`))
    assert.ok(html.includes(`src="${site}/assets/email/hills.png"`))
    assert.ok(html.includes(`url('${site}/assets/fonts/Fraunces-Black.woff')`))
  })

  it('nenhum texto entra no HTML sem escapar', () => {
    const evil: Mail = {
      subject: '<script>alert(1)</script>',
      paper: 'rose',
      badge: { tone: 'attention', label: '"><img src=x onerror=alert(1)>' },
      lines: ['<b>negrito</b>'],
      rows: [['<i>', "O'Neil & <cia>"]],
      note: '</p><p>',
      button: { label: '<a>', path: '/"onmouseover="alert(1)' },
    }
    const { html } = renderMail(evil)
    assert.doesNotMatch(html, /<script|<img src=x|<b>negrito|<i>|<cia>|"onmouseover=/)
    assert.match(html, /&lt;script&gt;/)
    assert.match(html, /O&#39;Neil &amp; &lt;cia&gt;/)
  })

  it('boas-vindas da conta: o que é de graça, e a oferta com descadastro no rodapé', () => {
    const mail = accountWelcomeMail({ yearlyCents: 5990 })
    assert.equal(mail.subject, 'Que bom ter você no Pinha Book')
    assert.deepEqual(mail.rows?.map(([label]) => label), ['Ler', 'Dicionário', 'Hábito', 'Aparelhos'])
    const unsubscribeUrl = 'https://api.exemplo.test/v1/mail/unsubscribe?t=abc.def'
    const { html, text } = renderMail(mail, { unsubscribeUrl })
    assert.match(html, /Quando quiser mais/)
    assert.match(html, /R\$ 59,90 por ano/)
    assert.ok(html.includes(`href="${site}/planos/"`), 'a oferta leva aos planos do site')
    assert.ok(html.includes(`href="${unsubscribeUrl}"`))
    assert.match(html, /Descadastrar/)
    assert.match(html, /porque criou uma conta no Pinha Book/)
    assert.match(text, new RegExp(`Conhecer a Pinha Cloud: ${site}/planos/`))
    assert.ok(text.includes(unsubscribeUrl))
  })

  it('oferta sem link de descadastro não é montada', () => {
    assert.throws(() => renderMail(accountWelcomeMail({ yearlyCents: 5990 })), /descadastro/)
  })

  it('sem plano à venda, as boas-vindas não oferecem nada nem pedem descadastro', () => {
    const { html, text } = renderMail(accountWelcomeMail(null))
    assert.doesNotMatch(html, /Pinha Cloud|Descadastrar|R\$/)
    assert.doesNotMatch(text, /Pinha Cloud|escadastr/)
    assert.match(html, /porque criou uma conta no Pinha Book/)
  })

  it('livros saindo da nuvem: data, dias que faltam e o caminho para baixar', () => {
    const at = new Date('2028-03-21T15:00:00Z')
    const mail = cloudLeavingMail(at, 7)
    assert.equal(mail.subject, 'Seus livros saem da nuvem em 21 de março de 2028')
    assert.deepEqual(mail.badge, { tone: 'attention', label: 'Faltam 7 dias' })
    assert.equal(cloudLeavingMail(at, 1).badge?.label, 'Falta 1 dia')
    const { html } = renderMail(mail)
    assert.match(html, /entre no Pinha Book com esta conta/)
    assert.ok(html.includes(`href="${env.ACCOUNT_URL}/subscription"`))
    assert.match(html, /aviso sobre a sua conta e a sua assinatura/)
    assert.doesNotMatch(html, /Descadastrar/, 'aviso de serviço não tem descadastro')
  })
})
