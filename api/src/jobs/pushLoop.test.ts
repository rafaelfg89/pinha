/** O aviso sai sozinho, logo depois de nascer (com um Google de mentira). */
import { after, afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import type { FastifyBaseLogger } from 'fastify'
import { isNull } from 'drizzle-orm'
import { closeConnection, db } from '../db/client.ts'
import { notification } from '../db/schema.ts'
import { replaceOutbound } from '../lib/outbound.ts'
import { forgetFcmToken } from '../notify/fcm.ts'
import { cleanupAccounts, makeAccount } from '../test/helpers.ts'
import { notify, registerPushToken } from '../modules/notifications.ts'
import { startPushLoop } from './pushLoop.ts'

let sent: string[] = []
const restore = replaceOutbound((async (input: string | URL | Request, init?: RequestInit) => {
  if (String(input) === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 'google-access-token', expires_in: 3600 })
  sent.push(JSON.parse(String(init?.body)).message.token)
  return Response.json({ name: 'ok' })
}) as typeof fetch)

const errors: unknown[] = []
const log = { info: () => {}, error: (e: unknown) => errors.push(e) } as unknown as FastifyBaseLogger
const timing = { startMs: 20, settleMs: 50, recheckMs: 600 }
let stop = () => {}

async function until(done: () => boolean, ms: number): Promise<number> {
  const start = Date.now()
  while (!done() && Date.now() - start < ms) await sleep(10)
  return Date.now() - start
}

async function reader(name: string): Promise<{ id: string; token: string }> {
  const id = await makeAccount()
  const token = `fcm-loop-${name}-${'x'.repeat(40)}`
  await registerPushToken(db, id, { token, platform: 'android', locale: 'pt' })
  return { id, token }
}

beforeEach(async () => {
  sent = []
  errors.length = 0
  forgetFcmToken()
  await db.update(notification).set({ pushedAt: new Date() }).where(isNull(notification.pushedAt))
})
afterEach(() => stop())
after(async () => {
  replaceOutbound(restore)
  await cleanupAccounts()
  await closeConnection()
})

describe('envio dos avisos na hora', () => {
  it('o aviso sai sem ninguém chamar o laço, e uma vez só', async () => {
    const { id, token } = await reader('now')
    stop = startPushLoop(db, log, timing)
    await sleep(150)
    await notify(db, [id], 'room_open')
    await until(() => sent.length > 0, 2_000)
    assert.deepEqual(sent, [token])
    await sleep(800)
    assert.deepEqual(sent, [token])
    assert.deepEqual(errors, [])
  })

  it('transação que demora a fechar não perde o aviso', async () => {
    const { id, token } = await reader('slow')
    stop = startPushLoop(db, log, timing)
    await db.transaction(async (tx) => {
      await notify(tx, [id], 'reply')
      await sleep(300)
      assert.deepEqual(sent, [])
    })
    await until(() => sent.length > 0, 2_000)
    assert.deepEqual(sent, [token])
  })

  it('retoma o que ficou pendente quando a API sobe', async () => {
    const { id, token } = await reader('boot')
    await notify(db, [id], 'join_request')
    stop = startPushLoop(db, log, timing)
    await until(() => sent.length > 0, 2_000)
    assert.deepEqual(sent, [token])
  })

  it('parado, não manda mais nada', async () => {
    const { id } = await reader('stopped')
    startPushLoop(db, log, timing)()
    await notify(db, [id], 'reply')
    await sleep(300)
    assert.deepEqual(sent, [])
  })
})
