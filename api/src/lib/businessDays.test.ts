import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { addBusinessDays } from './businessDays.ts'

describe('dias úteis', () => {
  it('pula o fim de semana, no horário de São Paulo', () => {
    // sexta, 25/12/2026, 21h em São Paulo (sábado 00h em UTC)
    const friday = new Date('2026-12-26T00:00:00Z')
    assert.equal(addBusinessDays(friday, 2).toISOString(), '2026-12-30T00:00:00.000Z')
    // quarta, 23/12, 10h
    assert.equal(addBusinessDays(new Date('2026-12-23T13:00:00Z'), 2).toISOString(), '2026-12-25T13:00:00.000Z')
  })
})
