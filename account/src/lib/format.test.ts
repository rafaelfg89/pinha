import assert from 'node:assert/strict'
import { it } from 'node:test'
import { longDay, money, pixDeadline, relativeDay } from './format.ts'
import { isCpf, maskCpf } from './cpf.ts'

it('dinheiro com vírgula', () => assert.equal(money(5990), 'R$ 59,90'))
it('data no fuso de São Paulo, e não no do navegador', () => assert.equal(longDay('2027-12-22T01:00:00Z'), '21 de dezembro de 2027'))
it('ontem é o dia anterior em São Paulo', () => {
  const now = new Date('2026-12-21T12:00:00Z')
  assert.equal(relativeDay('2026-12-21T03:30:00Z', now), 'hoje')
  assert.equal(relativeDay('2026-12-21T02:30:00Z', now), 'ontem')
})
it('prazo do Pix: hoje, ou a data', () => {
  const now = new Date('2026-12-21T12:00:00Z')
  assert.equal(pixDeadline('2026-12-21 23:59:59', now), 'hoje, às 23:59')
  assert.equal(pixDeadline('2027-12-21 23:59:59', now), '21 de dezembro de 2027, às 23:59')
  assert.equal(pixDeadline(null, now), null)
})
it('CPF: máscara enquanto digita e a conta dos dígitos', () => {
  assert.equal(maskCpf('1234567'), '123.456.7')
  assert.equal(maskCpf('12345678909x'), '123.456.789-09')
  assert.equal(isCpf('123.456.789-09'), true)
  assert.equal(isCpf('123.456.789-08'), false)
  assert.equal(isCpf('111.111.111-11'), false)
})
