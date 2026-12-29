/** Avisos: preferências, caixa de entrada e o push pelo Firebase (com um Google de mentira). */
import { after, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { eq } from 'drizzle-orm'
import { closeConnection, db } from '../db/client.ts'
import { notification, pushToken } from '../db/schema.ts'
import { replaceOutbound } from '../lib/outbound.ts'
import { forgetFcmToken } from '../notify/fcm.ts'
import { cleanupAccounts, makeAccount } from '../test/helpers.ts'
import { deliverPushes, listNotifications, markRead, nextPushDelay, notify, registerPushToken, setPreferences } from './notifications.ts'

type Sent = { url: string; body: any; auth: string | null }
let sent: Sent[] = []
let answer: (url: string) => Response = () => Response.json({ name: 'projects/pinha-test/messages/1' })
const restore = replaceOutbound((async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input)
  if (url === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 'google-access-token', expires_in: 3600 })
  if (!url.startsWith('https://fcm.googleapis.com/')) throw new Error(`destino inesperado: ${url}`)
  sent.push({ url, body: JSON.parse(String(init?.body)), auth: new Headers(init?.headers).get('authorization') })
  return answer(url)
}) as typeof fetch)

const token = (n: string) => `fcm-token-${n}-${'x'.repeat(40)}`

beforeEach(async () => {
  sent = []
  answer = () => Response.json({ name: 'ok' })
  forgetFcmToken()
  // Cada teste começa com a fila limpa: outros testes deixam avisos pendentes no mesmo banco.
  await db.update(notification).set({ pushedAt: new Date() }).where(eq(notification.pushAttempts, 0))
})

after(async () => {
  replaceOutbound(restore)
  await cleanupAccounts()
  await closeConnection()
})

describe('avisos', () => {
  it('sai pelo Firebase do projeto, na língua do app, sem o texto de ninguém', async () => {
    const id = await makeAccount()
    await registerPushToken(db, id, { token: token('es'), platform: 'android', locale: 'es' })
    await notify(db, [id], 'reply', { payload: { stageId: 'abc' } })
    assert.equal(await deliverPushes(db), 1)
    const [msg] = sent
    assert.equal(msg!.url, 'https://fcm.googleapis.com/v1/projects/pinha-test/messages:send')
    assert.equal(msg!.auth, 'Bearer google-access-token')
    assert.equal(msg!.body.message.token, token('es'))
    assert.equal(msg!.body.message.notification.title, 'Te respondieron')
    assert.equal(msg!.body.message.data.kind, 'reply')
    assert.equal(msg!.body.message.data.stageId, 'abc')
    // Entregue, não manda de novo.
    assert.equal(await deliverPushes(db), 0)
  })

  it('aparelho perdido sai do banco; falha passageira tenta de novo', async () => {
    const id = await makeAccount()
    await registerPushToken(db, id, { token: token('gone'), platform: 'android', locale: 'pt' })
    answer = () => new Response('{"error":{"status":"NOT_FOUND","details":[{"errorCode":"UNREGISTERED"}]}}', { status: 404 })
    await notify(db, [id], 'join_approved')
    await deliverPushes(db)
    assert.equal((await db.select().from(pushToken).where(eq(pushToken.accountId, id))).length, 0)

    await registerPushToken(db, id, { token: token('flaky'), platform: 'android', locale: 'pt' })
    answer = () => new Response('busy', { status: 503 })
    await notify(db, [id], 'join_approved')
    await deliverPushes(db)
    const [pending] = await db.select().from(notification).where(eq(notification.accountId, id)).orderBy(notification.id).then((r) => r.slice(-1))
    assert.equal(pending!.pushedAt, null)
    assert.equal(pending!.pushAttempts, 1)
    answer = () => Response.json({ name: 'ok' })
    // Um minuto antes da segunda tentativa: as cinco não podem sair em sequência.
    assert.equal(await deliverPushes(db), 0)
    const wait = await nextPushDelay(db)
    assert.ok(wait !== null && wait > 50_000 && wait <= 60_000, `espera de ${wait}`)
    await db.update(notification).set({ createdAt: new Date(Date.now() - 61_000) }).where(eq(notification.id, pending!.id))
    assert.equal(await deliverPushes(db), 1)
    assert.equal(await nextPushDelay(db), null)
  })

  it('sala aberta de horas atrás não vira push; a caixa de entrada guarda', async () => {
    const id = await makeAccount()
    await registerPushToken(db, id, { token: token('late'), platform: 'android', locale: 'pt' })
    await notify(db, [id], 'room_open', { payload: { meetingId: 'm1' } })
    await db.update(notification).set({ createdAt: new Date(Date.now() - 4 * 3600_000) }).where(eq(notification.accountId, id))
    await deliverPushes(db)
    assert.equal(sent.length, 0)
    const inbox = await listNotifications(db, id)
    assert.equal(inbox.length, 1)
    await markRead(db, id, inbox[0]!.id)
    assert.ok((await listNotifications(db, id))[0]!.readAt)
  })

  it('preferência desligada nem grava o aviso; aviso de serviço vai sempre', async () => {
    const id = await makeAccount()
    await setPreferences(db, id, { messages: false, invites: false })
    assert.equal(await notify(db, [id], 'reply'), 0)
    assert.equal(await notify(db, [id], 'join_approved'), 0)
    assert.equal(await notify(db, [id], 'room_open'), 1)
    assert.equal(await notify(db, [id], 'report_answered'), 1)
  })

  it('o mesmo aparelho em outra conta passa a ser da última que entrou', async () => {
    const a = await makeAccount()
    const b = await makeAccount()
    await registerPushToken(db, a, { token: token('shared'), platform: 'android', locale: 'pt' })
    await registerPushToken(db, b, { token: token('shared'), platform: 'android', locale: 'pt' })
    const rows = await db.select().from(pushToken).where(eq(pushToken.token, token('shared')))
    assert.equal(rows.length, 1)
    assert.equal(rows[0]!.accountId, b)
  })
})
