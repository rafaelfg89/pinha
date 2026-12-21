/**
 * O que os testes compartilham: chaves de provedor locais, contas e
 * assinaturas de mentira, e um ZIP mínimo para os testes de formato.
 *
 * As contas de teste são marcadas pelo pseudônimo `T-…` e apagadas pelo
 * próprio teste no `after` — como no Bardofolk, a suíte divide um banco só.
 */

import { createHash, randomUUID } from 'node:crypto'
import { crc32 } from 'node:zlib'
import { exportJWK, generateKeyPair, SignJWT, type JWK, type KeyLike } from 'jose'
import { eq, inArray } from 'drizzle-orm'
import { db } from '../db/client.ts'
import { account, entitlement, storeProduct } from '../db/schema.ts'
import { useTestProviderKeys } from '../auth/providers.ts'
import { sha256Hex } from '../lib/crypto.ts'

type Keys = { google: KeyLike; apple: KeyLike }
let keys: Keys | null = null

/** Liga o JWKS local de Google e Apple. Chamar no `before` de quem assina tokens. */
export async function installProviderKeys(): Promise<void> {
  if (keys) return
  const google = await generateKeyPair('RS256', { extractable: true })
  const apple = await generateKeyPair('RS256', { extractable: true })
  const jwk = async (k: KeyLike, kid: string): Promise<JWK> => ({ ...(await exportJWK(k)), kid, alg: 'RS256', use: 'sig' })
  useTestProviderKeys({
    google: { keys: [await jwk(google.publicKey, 'g1')] },
    apple: { keys: [await jwk(apple.publicKey, 'a1')] },
  })
  keys = { google: google.privateKey, apple: apple.privateKey }
}

export async function googleToken(
  claims: { sub: string; email?: string; email_verified?: boolean; nonce?: string },
  options: { aud?: string; iss?: string; exp?: string } = {},
): Promise<string> {
  return new SignJWT({ ...claims })
    .setProtectedHeader({ alg: 'RS256', kid: 'g1' })
    .setIssuer(options.iss ?? 'https://accounts.google.com')
    .setAudience(options.aud ?? 'test-android.apps.googleusercontent.com')
    .setSubject(claims.sub)
    .setIssuedAt()
    .setExpirationTime(options.exp ?? '5m')
    .sign(keys!.google)
}

export async function appleToken(
  claims: { sub: string; email?: string; email_verified?: boolean | string; nonce?: string },
  options: { aud?: string } = {},
): Promise<string> {
  return new SignJWT({ ...claims })
    .setProtectedHeader({ alg: 'RS256', kid: 'a1' })
    .setIssuer('https://appleid.apple.com')
    .setAudience(options.aud ?? 'com.studioaraucaria.pinha.test')
    .setSubject(claims.sub)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(keys!.apple)
}

export const device = (suffix = 'a') => ({ deviceId: `test-device-${suffix}-0001`, platform: 'android' as const, appVersion: '1.0.0' })

const created: string[] = []

/** Uma conta de teste, sem passar pelo login. */
export async function makeAccount(): Promise<string> {
  const id = randomUUID()
  await db.insert(account).values({ id, pseudonym: `T-${id.slice(0, 8)}` })
  created.push(id)
  return id
}

export function trackAccount(id: string) {
  created.push(id)
}

/** Os planos de exemplo, para `applyPurchase` reconhecer o produto. */
export async function ensureProducts() {
  await db
    .insert(storeProduct)
    .values(
      (['apple', 'google', 'microsoft'] as const).map((store) => ({
        store,
        productId: 'pinha_cloud_monthly',
        period: 'monthly' as const,
        priceCents: 990,
      })),
    )
    .onConflictDoNothing()
}

/** Assinatura viva (ou vencida há `endedDaysAgo` dias), direto na tabela. */
export async function grantCloud(accountId: string, endedDaysAgo?: number) {
  await ensureProducts()
  const ended = endedDaysAgo !== undefined
  await db.insert(entitlement).values({
    accountId,
    store: 'google',
    storeRef: `test-${randomUUID()}`,
    productId: 'pinha_cloud_monthly',
    status: ended ? 'expired' : 'active',
    expiresAt: new Date(Date.now() + (ended ? -endedDaysAgo : 30) * 86_400_000),
    updatedAt: ended ? new Date(Date.now() - endedDaysAgo * 86_400_000) : new Date(),
  })
}

export async function cleanupAccounts() {
  if (created.length === 0) return
  await db.delete(entitlement).where(inArray(entitlement.accountId, created))
  await db.delete(account).where(inArray(account.id, created))
  created.length = 0
}

export async function deleteAccountRow(id: string) {
  await db.delete(account).where(eq(account.id, id))
}

// ----------------------------------------------------------------- arquivos

export const md5 = (b: Buffer) => createHash('md5').update(b).digest('hex')
export const sha256 = (b: Buffer) => sha256Hex(b)

/** Um PDF mínimo, válido o bastante para o cabeçalho. `extra` entra no corpo. */
export function pdf(extra = '', padding = 0): Buffer {
  return Buffer.from(
    `%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\n${extra}\n${'%'.repeat(padding)}\ntrailer << /Root 1 0 R >>\n%%EOF\n`,
    'latin1',
  )
}

/** Um ZIP sem compressão (método 0), com as entradas na ordem dada. */
export function zip(entries: Array<{ name: string; data: string | Buffer; encrypted?: boolean }>): Buffer {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8')
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data, 'utf8')
    const flags = entry.encrypted ? 1 : 0
    const crc = crc32(data)

    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(flags, 6)
    local.writeUInt16LE(0, 8)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(name.length, 26)
    locals.push(local, name, data)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(flags, 8)
    central.writeUInt16LE(0, 10)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(data.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(offset, 42)
    centrals.push(central, name)

    offset += 30 + name.length + data.length
  }
  const cd = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(cd.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, cd, end])
}

/** Um EPUB: o `mimetype` primeiro e sem compressão, como a especificação manda. */
export function epub(extra: Array<{ name: string; data: string }> = []): Buffer {
  return zip([
    { name: 'mimetype', data: 'application/epub+zip' },
    { name: 'META-INF/container.xml', data: '<container/>' },
    { name: 'OEBPS/content.opf', data: '<package/>' },
    ...extra,
  ])
}

/** Um MOBI mínimo: cabeçalho PDB com `BOOKMOBI` e o registro 0 com o tipo de criptografia. */
export function mobi(encryption: number): Buffer {
  const buf = Buffer.alloc(200)
  buf.write('Pinha test book', 0, 'latin1')
  buf.write('BOOKMOBI', 60, 'latin1')
  buf.writeUInt16BE(1, 76)
  buf.writeUInt32BE(86, 78)
  buf.writeUInt16BE(2, 86) // compressão PalmDOC
  buf.writeUInt16BE(encryption, 86 + 12)
  return buf
}
