/**
 * Teste de fumaça da API, por HTTP de verdade, como um app faria.
 *
 *   npm run smoke
 *
 * Sobe a API numa porta real (127.0.0.1, porta livre) dentro deste processo e
 * conversa com ela só por `fetch`, contra o Postgres do Docker.
 *
 * **Por que dentro do processo, e não contra o `npm run dev`:** não existe
 * porta de entrada de teste para contas do app — de propósito, porque uma
 * porta dessas esquecida em produção entregaria qualquer conta. Aqui o
 * processo roda com `NODE_ENV=test` (pelo `--import` do `setup.ts`), e só
 * nesse modo a API aceita ID tokens assinados por chaves locais no lugar das
 * do Google e da Apple, e recibos assinados pela cadeia de teste de
 * `src/stores/fixtures/`. Nenhuma conta ou chave real é usada.
 *
 * Imprime, para cada passo, o pedido, o esperado e o que veio. Sai com código
 * 1 se algum passo falhar.
 */

import { createHash, createPrivateKey, randomUUID, X509Certificate } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { CompactSign } from 'jose'

// Antes de carregar a API: links curtos para provar o vencimento, e a
// entrada local do backoffice (só existe fora de produção).
Object.assign(process.env, { SIGNED_URL_TTL_SECONDS: '2', ADMIN_DEV_LOGIN: 'true' })

const { createServer } = await import('../src/server.ts')
const { closeConnection, db } = await import('../src/db/client.ts')
const { adminAccount, adminAudit, events, storeProduct } = await import('../src/db/schema.ts')
const { installProviderKeys, googleToken } = await import('../src/test/helpers.ts')
const { env } = await import('../src/env.ts')
const { and, eq } = await import('drizzle-orm')

type Step = { name: string; request: string; expected: string; actual: string; pass: boolean }
const steps: Step[] = []

function record(name: string, request: string, expected: string, actual: string, pass: boolean) {
  steps.push({ name, request, expected, actual, pass })
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name} — ${request} → ${actual}`)
}

const md5 = (b: Buffer) => createHash('md5').update(b).digest('hex')
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function pdf(body: string, padding = 0): Buffer {
  return Buffer.from(`%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\n${body}\n${'%'.repeat(padding)}\n%%EOF\n`, 'latin1')
}

// ------------------------------------------------------------------ setup

await installProviderKeys()
await db
  .insert(storeProduct)
  .values({ store: 'apple', productId: 'pinha_cloud_monthly', period: 'monthly', priceCents: 990 })
  .onConflictDoNothing()
await db
  .insert(adminAccount)
  .values([
    { email: 'admin@pinha.local', name: 'Admin local', role: 'admin' },
    { email: 'analista@pinha.local', name: 'Analista local', role: 'analyst' },
  ])
  .onConflictDoNothing()

const app = await createServer()
await app.listen({ host: '127.0.0.1', port: 0 })
const address = app.server.address()
const base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`

type Reply = { status: number; json: any; bytes: Buffer }

async function call(method: string, path: string, options: { token?: string; body?: unknown; raw?: Buffer; headers?: Record<string, string> } = {}): Promise<Reply> {
  const headers: Record<string, string> = { ...options.headers }
  if (options.token) headers.authorization = `Bearer ${options.token}`
  let body: string | Uint8Array | undefined
  if (options.raw) {
    headers['content-type'] = 'application/octet-stream'
    body = new Uint8Array(options.raw)
  } else if (options.body !== undefined) {
    headers['content-type'] = 'application/json'
    body = JSON.stringify(options.body)
  }
  const response = await fetch(`${base}${path}`, { method, headers, body })
  const bytes = Buffer.from(await response.arrayBuffer())
  let json: any = null
  try {
    json = bytes.length ? JSON.parse(bytes.toString('utf8')) : null
  } catch {
    json = null
  }
  return { status: response.status, json, bytes }
}

const code = (r: Reply) => `${r.status}${r.json?.error?.code ? ` ${r.json.error.code}` : ''}`
const device = (suffix: string) => ({ deviceId: `smoke-device-${suffix}`, platform: 'android', appVersion: '1.0.0' })

// ------------------------------------------------------------------ steps

try {
  // 1. Health
  {
    const r = await call('GET', '/health')
    record('health', 'GET /health', '200', code(r), r.status === 200)
  }

  // 2. Sign-in (Google ID token signed by a local test key)
  const subject = `smoke-${Date.now()}`
  let session: { accessToken: string; refreshToken: string; account: { id: string; storeAccountToken: string } }
  {
    const r = await call('POST', '/v1/auth/google', { body: { idToken: await googleToken({ sub: subject, email: `${subject}@example.test`, email_verified: true }), device: device('a') } })
    session = r.json?.data
    record('sign-in', 'POST /v1/auth/google', '200, newAccount=true', `${code(r)}, newAccount=${r.json?.data?.newAccount}`, r.status === 200 && r.json?.data?.newAccount === true)

    const forged = await call('POST', '/v1/auth/google', { body: { idToken: await googleToken({ sub: subject }, { aud: 'another-app.apps.googleusercontent.com' }), device: device('a') } })
    record('sign-in, wrong audience', 'POST /v1/auth/google (token for another app)', '401 SOCIAL_TOKEN_INVALID', code(forged), forged.json?.error?.code === 'SOCIAL_TOKEN_INVALID')
  }

  // 3. Session required
  {
    const anonymous = await call('GET', '/v1/me')
    const authed = await call('GET', '/v1/me', { token: session.accessToken })
    record('session required', 'GET /v1/me without / with token', '401 / 200 cloud=none', `${code(anonymous)} / ${code(authed)} cloud=${authed.json?.data?.cloud?.mode}`, anonymous.status === 401 && authed.status === 200 && authed.json.data.cloud.mode === 'none')
  }

  // 4. Refresh rotation and reuse detection
  {
    const first = await call('POST', '/v1/auth/refresh', { body: { refreshToken: session.refreshToken } })
    const rotated = first.json?.data?.refreshToken
    record('refresh rotation', 'POST /v1/auth/refresh (current token)', '200 with a new refresh token', `${code(first)}, new=${Boolean(rotated) && rotated !== session.refreshToken}`, first.status === 200 && rotated && rotated !== session.refreshToken)

    const reuse = await call('POST', '/v1/auth/refresh', { body: { refreshToken: session.refreshToken } })
    record('refresh reuse', 'POST /v1/auth/refresh (already rotated token)', '401 REFRESH_TOKEN_REUSED', code(reuse), reuse.json?.error?.code === 'REFRESH_TOKEN_REUSED')

    const chain = await call('POST', '/v1/auth/refresh', { body: { refreshToken: rotated } })
    record('reuse revokes the device', 'POST /v1/auth/refresh (the new token)', '401 REFRESH_TOKEN_REVOKED', code(chain), chain.json?.error?.code === 'REFRESH_TOKEN_REVOKED')

    // Sign in again on a second device for the rest of the run.
    const again = await call('POST', '/v1/auth/google', { body: { idToken: await googleToken({ sub: subject, email: `${subject}@example.test`, email_verified: true }), device: device('b') } })
    session = again.json.data
  }
  const token = session.accessToken
  const accountId = session.account.id

  // 5. Reading data is free but needs the terms; book files require a subscription
  {
    const before = await call('POST', '/v1/sync/push', { token, body: { ...device('b'), changes: [] } })
    record('sync needs terms', 'POST /v1/sync/push before accepting the terms', '403 TERMS_REQUIRED', code(before), before.json?.error?.code === 'TERMS_REQUIRED')
    await call('POST', '/v1/me/terms', { token, body: { version: '2026-12-22' } })
    const free = await call('POST', '/v1/sync/push', { token, body: { ...device('b'), changes: [] } })
    record('sync is free', 'POST /v1/sync/push without subscription', '200', code(free), free.status === 200)
    const file = await call('POST', '/v1/uploads', { token, body: { md5: 'a'.repeat(32), sizeBytes: 10, format: 'pdf' } })
    record('files gated', 'POST /v1/uploads without subscription', '402 CLOUD_REQUIRED', code(file), file.json?.error?.code === 'CLOUD_REQUIRED')
  }

  // 6. Subscription via a StoreKit 2 transaction signed by the test chain
  {
    const fixture = (name: string) => readFileSync(new URL(`../src/stores/fixtures/${name}`, import.meta.url))
    const der = (name: string) => new X509Certificate(fixture(name)).raw.toString('base64')
    const signedTransaction = await new CompactSign(
      new TextEncoder().encode(
        JSON.stringify({
          transactionId: `${Date.now()}1`,
          originalTransactionId: `smoke-${randomUUID()}`,
          bundleId: env.APPLE_BUNDLE_ID,
          productId: 'pinha_cloud_monthly',
          expiresDate: Date.now() + 30 * 86_400_000,
          appAccountToken: session.account.storeAccountToken,
          environment: 'Sandbox',
        }),
      ),
    )
      .setProtectedHeader({ alg: 'ES256', x5c: [der('leaf.pem'), der('intermediate.pem'), der('root.pem')] })
      .sign(createPrivateKey(fixture('leaf.key')))
    const r = await call('POST', '/v1/store/apple', { token, body: { signedTransaction } })
    record('subscription', 'POST /v1/store/apple (signed transaction)', '200 cloud=full', `${code(r)} cloud=${r.json?.data?.cloud?.mode}`, r.json?.data?.cloud?.mode === 'full')
  }

  // 7. Sync with conflicts
  {
    const bookId = randomUUID()
    const positionId = randomUUID()
    const wordOnPhone = randomUUID()
    const t0 = Date.now() - 60_000
    const phone = await call('POST', '/v1/sync/push', {
      token,
      body: {
        ...device('phone'),
        changes: [
          { collection: 'book', id: bookId, updatedAt: t0, data: { md5: 'a'.repeat(32), title: 'Smoke book', format: 'pdf', sizeBytes: 10, addedAt: t0 } },
          { collection: 'position', id: positionId, updatedAt: t0 + 5000, data: { bookId, page: 80, progress: 0.8, platform: 'android' } },
          { collection: 'word', id: wordOnPhone, updatedAt: t0, data: { term: 'Serendipity', lang: 'en', status: 'new', lookupCount: 3 } },
        ],
      },
    })
    record('sync push', 'POST /v1/sync/push (book, position, word)', '200, 3 applied', `${code(phone)}, ${phone.json?.data?.applied?.length} applied`, phone.json?.data?.applied?.length === 3)

    const wordOnPc = randomUUID()
    const pc = await call('POST', '/v1/sync/push', {
      token,
      body: {
        deviceId: 'smoke-device-pc', platform: 'windows',
        changes: [
          { collection: 'position', id: positionId, updatedAt: t0 + 1000, data: { bookId, page: 20, progress: 0.2, platform: 'windows' } },
          { collection: 'word', id: wordOnPc, updatedAt: t0 + 100, data: { term: 'serendipity', lang: 'en', status: 'learning', lookupCount: 2 } },
        ],
      },
    })
    const remapped = pc.json?.data?.remapped?.[0]
    record('sync conflict', 'POST /v1/sync/push (older position, same word with another id)', '1 stale, word remapped to the first id', `${pc.json?.data?.stale?.length} stale, remapped ${remapped?.from === wordOnPc && remapped?.to === wordOnPhone ? 'to the first id' : JSON.stringify(remapped)}`, pc.json?.data?.stale?.length === 1 && remapped?.to === wordOnPhone)

    const pull = await call('GET', '/v1/sync/pull?since=0', { token })
    const changes = pull.json?.data?.changes ?? []
    const position = changes.find((c: any) => c.id === positionId)
    const word = changes.find((c: any) => c.id === wordOnPhone)
    record('sync pull', 'GET /v1/sync/pull?since=0', 'position page 80 wins; word lookupCount 3+2=5', `page ${position?.data?.page}, lookupCount ${word?.data?.lookupCount}`, position?.data?.page === 80 && word?.data?.lookupCount === 5)
  }

  // 8. Chunked upload with resume
  const book = pdf('smoke upload', 150_000)
  {
    const start = await call('POST', '/v1/uploads', { token, body: { md5: md5(book), sizeBytes: book.length, format: 'pdf' } })
    const upload = start.json?.data?.upload
    const chunk = upload?.chunkMaxBytes ?? 65_536
    record('upload start', `POST /v1/uploads (${book.length} bytes)`, '200 status=upload', `${code(start)} status=${start.json?.data?.status}`, start.json?.data?.status === 'upload')

    await call('PUT', `/v1/uploads/${upload.id}?offset=0`, { token, raw: book.subarray(0, chunk) })
    const status = await call('GET', `/v1/uploads/${upload.id}`, { token })
    record('upload resume point', `GET /v1/uploads/:id after one part`, `receivedBytes=${chunk}`, `receivedBytes=${status.json?.data?.receivedBytes}`, status.json?.data?.receivedBytes === chunk)

    const stale = await call('PUT', `/v1/uploads/${upload.id}?offset=0`, { token, raw: book.subarray(0, 100) })
    record('upload wrong offset', 'PUT /v1/uploads/:id?offset=0 (repeated part)', `409 UPLOAD_OFFSET_MISMATCH, meta.receivedBytes=${chunk}`, `${code(stale)}, meta.receivedBytes=${stale.json?.meta?.receivedBytes}`, stale.json?.error?.code === 'UPLOAD_OFFSET_MISMATCH' && stale.json?.meta?.receivedBytes === chunk)

    for (let offset = chunk; offset < book.length; offset += chunk) {
      await call('PUT', `/v1/uploads/${upload.id}?offset=${offset}`, { token, raw: book.subarray(offset, offset + chunk) })
    }
    const done = await call('POST', `/v1/uploads/${upload.id}/complete`, { token })
    record('upload complete', 'POST /v1/uploads/:id/complete', '200, MD5 confirmed', `${code(done)}, md5 ${done.json?.data?.md5 === md5(book) ? 'confirmed' : 'mismatch'}`, done.status === 200 && done.json?.data?.md5 === md5(book))

    const again = await call('POST', '/v1/uploads', { token, body: { md5: md5(book), sizeBytes: book.length, format: 'pdf' } })
    record('upload dedup', 'POST /v1/uploads (same book again)', '200 status=exists', `${code(again)} status=${again.json?.data?.status}`, again.json?.data?.status === 'exists')
  }

  async function uploadWhole(bytes: Buffer, declaredMd5: string) {
    const start = await call('POST', '/v1/uploads', { token, body: { md5: declaredMd5, sizeBytes: bytes.length, format: 'pdf' } })
    const id = start.json.data.upload.id
    await call('PUT', `/v1/uploads/${id}?offset=0`, { token, raw: bytes })
    return call('POST', `/v1/uploads/${id}/complete`, { token })
  }

  // 9. MD5 check
  {
    const bytes = pdf('md5 mismatch')
    const r = await uploadWhole(bytes, 'f'.repeat(32))
    record('upload MD5 check', 'complete with a declared MD5 that does not match the bytes', '422 UPLOAD_CHECKSUM_MISMATCH', code(r), r.json?.error?.code === 'UPLOAD_CHECKSUM_MISMATCH')
  }

  // 10. DRM rejection
  {
    const bytes = pdf('2 0 obj << /Filter /EBX_HANDLER /V 4 >> endobj trailer << /Encrypt 2 0 R >>')
    const r = await uploadWhole(bytes, md5(bytes))
    record('upload DRM rejection', 'complete a PDF with Adobe ADEPT (/EBX_HANDLER)', '422 BOOK_DRM_PROTECTED', code(r), r.json?.error?.code === 'BOOK_DRM_PROTECTED')
  }

  // 11. Quota
  {
    const r = await call('POST', '/v1/uploads', { token, body: { md5: 'e'.repeat(32), sizeBytes: env.CLOUD_QUOTA_BYTES - 1000, format: 'pdf' } })
    record('quota exceeded', `POST /v1/uploads (${env.CLOUD_QUOTA_BYTES - 1000} bytes, quota ${env.CLOUD_QUOTA_BYTES})`, '413 CLOUD_QUOTA_EXCEEDED', code(r), r.json?.error?.code === 'CLOUD_QUOTA_EXCEEDED')
  }

  // 12. Signed download URL and its expiry
  {
    const link = await call('POST', `/v1/files/${md5(book)}/url`, { token })
    const url = new URL(link.json.data.url)
    const path = `${url.pathname}${url.search}`
    const download = await call('GET', path)
    record('signed download', 'GET /v1/files/download?t=… (no session)', '200, same bytes, private no-store', `${code(download)}, ${download.bytes.equals(book) ? 'same bytes' : 'different bytes'}`, download.status === 200 && download.bytes.equals(book))

    const range = await call('GET', path, { headers: { range: 'bytes=0-3' } })
    record('download resume', 'GET … with Range: bytes=0-3', '206 "%PDF"', `${code(range)} "${range.bytes.toString('latin1')}"`, range.status === 206 && range.bytes.toString('latin1') === '%PDF')

    await sleep((env.SIGNED_URL_TTL_SECONDS + 1) * 1000)
    const expired = await call('GET', path)
    record('signed URL expiry', `GET the same URL after ${env.SIGNED_URL_TTL_SECONDS + 1}s`, '403 DOWNLOAD_LINK_INVALID', code(expired), expired.json?.error?.code === 'DOWNLOAD_LINK_INVALID')
  }

  // 13. Analytics opt-in and the closed list
  {
    const consent = await call('POST', '/v1/me/analytics-consent', { token, body: { granted: true } })
    record('analytics opt-in', 'POST /v1/me/analytics-consent { granted: true }', '204', code(consent), consent.status === 204)

    const anonId = randomUUID()
    const eventId = randomUUID()
    const batch = await call('POST', '/v1/events', {
      token,
      body: {
        anonId, platform: 'android', appVersion: '1.0.0', schemaVersion: 1,
        events: [
          { eventId, name: 'book_opened', ts: Date.now(), props: { format: 'pdf', source: 'library', resumed: true, progress_bucket: '26-50', title: 'A private title', file_name: 'secret.pdf' } },
          { eventId: randomUUID(), name: 'word_looked_up', ts: Date.now(), props: { kind: 'serendipity', result: 'found', from_cache: false } },
        ],
      },
    })
    const [row] = await db.select({ props: events.props, userId: events.userId }).from(events).where(eq(events.eventId, eventId))
    const keys = Object.keys((row?.props as object) ?? {}).sort().join(',')
    record('analytics closed list', 'POST /v1/events (extra title/file_name; a free-text value)', '1 accepted with title stripped, 1 rejected', `${batch.json?.data?.accepted} accepted, ${batch.json?.data?.rejected} rejected, stored props: ${keys}`, batch.json?.data?.accepted === 1 && batch.json?.data?.rejected === 1 && !keys.includes('title') && !keys.includes('file_name'))
    const book = () => ({ eventId: randomUUID(), name: 'book_reading_updated', ts: Date.now(), props: { title: 'Dom Casmurro', author: 'Machado de Assis', medium: 'paper', status: 'reading', pages: 256, progress: 25, minutes: 90 } })
    const books = { anonId, platform: 'windows', appVersion: '1.0.0', schemaVersion: 2 }
    const noAccount = await call('POST', '/v1/events', { body: { ...books, events: [book()] } })
    const withAccount = await call('POST', '/v1/events', { token, body: { ...books, events: [book()] } })
    record('reading data needs an account', 'POST /v1/events book_reading_updated without / with session', '0 accepted / 1 accepted', `${noAccount.json?.data?.accepted} accepted / ${withAccount.json?.data?.accepted} accepted`, noAccount.json?.data?.accepted === 0 && withAccount.json?.data?.accepted === 1)
    const terms = await call('POST', '/v1/me/terms', { token, body: { version: '2026-12-22' } })
    const me = await call('GET', '/v1/me', { token })
    record('terms acceptance', 'POST /v1/me/terms, GET /v1/me', '204, termsVersion=2026-12-22', `${code(terms)}, termsVersion=${me.json?.data?.termsVersion}`, terms.status === 204 && me.json?.data?.termsVersion === '2026-12-22')
    record('analytics user from session', 'same batch, user_id stored', 'the session account, not the body', row?.userId === accountId ? 'session account' : String(row?.userId), row?.userId === accountId)
  }

  // 14. Backoffice: admin-only route with and without admin
  {
    const adminLogin = await call('POST', '/v1/admin/auth/dev', { body: { email: 'admin@pinha.local' } })
    const analystLogin = await call('POST', '/v1/admin/auth/dev', { body: { email: 'analista@pinha.local' } })
    const path = `/v1/admin/users/${accountId}`

    const none = await call('GET', path)
    const appToken = await call('GET', path, { token })
    const analyst = await call('GET', path, { token: analystLogin.json?.data?.token })
    const admin = await call('GET', path, { token: adminLogin.json?.data?.token })
    const audited = await db
      .select()
      .from(adminAudit)
      .where(and(eq(adminAudit.action, 'user.view'), eq(adminAudit.target, admin.json?.data?.pseudonym ?? '')))
    record('backoffice without token', `GET ${'/v1/admin/users/:id'}`, '401', code(none), none.status === 401)
    record('backoffice with app token', 'GET /v1/admin/users/:id (app session)', '401 ADMIN_TOKEN_INVALID', code(appToken), appToken.json?.error?.code === 'ADMIN_TOKEN_INVALID')
    record('backoffice as analyst', 'GET /v1/admin/users/:id (analyst)', '403 ADMIN_ROLE_REQUIRED', code(analyst), analyst.json?.error?.code === 'ADMIN_ROLE_REQUIRED')
    record('backoffice as admin', 'GET /v1/admin/users/:id (admin)', '200, no email in the reply, audited', `${code(admin)}, email field ${JSON.stringify(admin.json?.data ?? {}).includes('example.test') ? 'present' : 'absent'}, audit rows ${audited.length}`, admin.status === 200 && !JSON.stringify(admin.json?.data ?? {}).includes('example.test') && audited.length >= 1)
  }

  // 15. Account deletion
  {
    const unconfirmed = await call('DELETE', '/v1/me', { token, body: {} })
    record('deletion needs confirmation', 'DELETE /v1/me {}', '422 VALIDATION_ERROR', code(unconfirmed), unconfirmed.status === 422)

    const deleted = await call('DELETE', '/v1/me', { token, body: { confirm: 'DELETE_MY_ACCOUNT' } })
    record('account deletion', 'DELETE /v1/me { confirm: "DELETE_MY_ACCOUNT" }', '200 deleted=true', `${code(deleted)} deleted=${deleted.json?.data?.deleted}`, deleted.json?.data?.deleted === true)

    const after = await call('GET', '/v1/me', { token })
    const refresh = await call('POST', '/v1/auth/refresh', { body: { refreshToken: session.refreshToken } })
    record('deleted account is gone', 'GET /v1/me and POST /v1/auth/refresh afterwards', '401 / 401', `${code(after)} / ${code(refresh)}`, after.status === 401 && refresh.status === 401)
  }
} catch (e) {
  record('unexpected error', '—', 'no exception', e instanceof Error ? e.message : String(e), false)
} finally {
  await app.close()
  await closeConnection()
}

// ----------------------------------------------------------------- report

const failed = steps.filter((s) => !s.pass)
console.log('\n| # | Step | Request | Expected | Actual | Result |\n|---|---|---|---|---|---|')
steps.forEach((s, i) => console.log(`| ${i + 1} | ${s.name} | ${s.request} | ${s.expected} | ${s.actual} | ${s.pass ? 'PASS' : 'FAIL'} |`))
console.log(`\n${steps.length - failed.length}/${steps.length} passed`)
process.exitCode = failed.length > 0 ? 1 : 0
