import assert from 'node:assert/strict'
import { it } from 'node:test'
import { isUuid, pathId } from './ids.ts'

it('só um uuid entra no caminho da API', () => {
  const id = '0b7c6a1e-2f4d-4c8b-9a3e-5d6f7a8b9c0d'
  assert.equal(pathId(id), id)
  for (const bad of ['../../me/export', `${id}/../../me`, `${id}?x=1`, '', 'pix', `${id}%2F..`]) {
    assert.equal(isUuid(bad), false, bad)
    assert.throws(() => pathId(bad), bad)
  }
})
