import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'
import { sql } from 'drizzle-orm'
import Fastify from 'fastify'
import { closeConnection, db } from '../db/client.ts'
import { serializeError, unwrapDbError } from './dbErrors.ts'
import { registerErrorHandling } from './http.ts'

after(closeConnection)

const SECRET = 'trecho-secreto-do-livro'
/** Uma falha de verdade, do Postgres, com um valor que não pode aparecer. */
const failingQuery = () => db.execute(sql`select ${SECRET}::text from table_that_does_not_exist`)
const failure = () => failingQuery().then(() => assert.fail('devia falhar'), (e: unknown) => e as Error)

describe('erros do banco no log', () => {
  it('o embrulho do Drizzle leva os valores na mensagem, e o erro limpo não', async () => {
    const err = await failure()
    assert.match(err.message, new RegExp(SECRET))
    assert.doesNotMatch(unwrapDbError(err).message, new RegExp(SECRET))
    assert.equal((unwrapDbError(err) as { code?: string }).code, '42P01')
  })

  it('nem quando ele vem como causa de outro erro', async () => {
    const line = JSON.stringify(serializeError(new Error('passo falhou', { cause: await failure() })))
    assert.match(line, /passo falhou/)
    assert.match(line, /table_that_does_not_exist/)
    assert.doesNotMatch(line, new RegExp(SECRET))
  })

  it('um 500 por falha do banco não escreve os valores no log do servidor', async () => {
    const lines: string[] = []
    const app = Fastify({
      logger: { level: 'info', serializers: { err: serializeError }, stream: { write: (l: string) => void lines.push(l) } },
    })
    registerErrorHandling(app)
    app.get('/boom', async () => failingQuery())
    const res = await app.inject('/boom')
    await app.close()
    assert.equal(res.statusCode, 500)
    assert.equal(res.json().error.code, 'INTERNAL_ERROR')
    const log = lines.join('')
    assert.match(log, /table_that_does_not_exist/)
    assert.match(log, /42P01/)
    assert.doesNotMatch(log, new RegExp(SECRET))
  })
})
