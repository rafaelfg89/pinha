import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { formatBytes, formatMoney, formatPercent, label, parseDate, plural } from './format.ts'

describe('formatação', () => {
  it('bytes sobem de unidade no limite certo', () => {
    assert.equal(formatBytes(512), '512 B')
    assert.equal(formatBytes(1536), '1,5 KB')
    assert.equal(formatBytes(10 * 1024 ** 3), '10 GB')
  })

  it('percentual nulo vira travessão, não 0%', () => {
    assert.equal(formatPercent(null), '—')
    assert.equal(formatPercent(0.5), '50%')
  })

  it('dinheiro em centavos, na moeda do produto', () => {
    assert.match(formatMoney(990, 'BRL'), /9,90/)
  })

  it('lê a data do Postgres e a ISO como o mesmo instante', () => {
    const iso = parseDate('2026-12-20T21:21:56.164Z').getTime()
    assert.equal(parseDate('2026-12-20 21:21:56.164+00').getTime(), iso)
    assert.ok(!Number.isNaN(parseDate('2026-12-20').getTime()))
  })

  it('plural em português', () => {
    assert.equal(plural(1, 'livro', 'livros'), '1 livro')
    assert.equal(plural(3, 'livro', 'livros'), '3 livros')
  })

  it('chave desconhecida aparece como está, em vez de sumir', () => {
    assert.equal(label('app_opened'), 'Abriu o app')
    assert.equal(label('evento_novo'), 'evento_novo')
  })
})
