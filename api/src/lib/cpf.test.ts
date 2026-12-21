import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { cleanCpf } from './cpf.ts'
import { testCpf } from '../test/cpf.ts'

describe('CPF', () => {
  it('aceita com ou sem pontuação e devolve só os dígitos', () => {
    const cpf = testCpf()
    assert.equal(cleanCpf(cpf), cpf)
    assert.equal(cleanCpf(`${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`), cpf)
  })

  it('recusa dígito errado, tamanho errado e números repetidos', () => {
    const cpf = testCpf()
    assert.equal(cleanCpf(cpf.slice(0, 10) + ((Number(cpf[10]) + 1) % 10)), null)
    assert.equal(cleanCpf(cpf.slice(0, 10)), null)
    assert.equal(cleanCpf('11111111111'), null)
  })
})
