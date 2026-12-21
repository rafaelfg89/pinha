/**
 * Sessão: access token curto + refresh token rotativo por aparelho.
 *
 * O mesmo desenho do Bardofolk. O access token é um JWT nosso de 15 minutos,
 * em memória no app. O refresh é opaco (32 bytes aleatórios), mora no
 * armazenamento seguro do aparelho (Keychain, Keystore, safeStorage do
 * Electron) e **roda a cada uso**. Reapresentar um refresh já trocado revoga a
 * cadeia inteira daquele aparelho: é replay, e derrubar o dono junto é o
 * comportamento certo — melhor um login a mais do que uma sessão roubada viva.
 *
 * Uma diferença: o guarda (`auth/guard.ts`) confere a conta a cada requisição.
 * Excluir a conta ou "sair de todos os aparelhos" corta na hora, e não quando o
 * access token vencer.
 */

import { and, desc, eq, gt, isNull } from 'drizzle-orm'
import { SignJWT, jwtVerify } from 'jose'
import type { Database, Transaction } from '../db/client.ts'
import { account, deviceSession } from '../db/schema.ts'
import { env } from '../env.ts'
import { randomToken, sha256Hex } from '../lib/crypto.ts'
import { errors } from '../lib/http.ts'

const key = new TextEncoder().encode(env.JWT_SECRET)

export type TokenClaims = {
  sub: string
  sid: string
  /** Emitido em, em segundos: comparado com `sessionsValidAfter`. */
  iat: number
}

export type TokenPair = {
  accessToken: string
  refreshToken: string
  expiresIn: number
}

export type DeviceInfo = {
  deviceId: string
  platform?: 'ios' | 'android' | 'windows' | 'web'
  appVersion?: string
}

async function signAccessToken(accountId: string, sessionId: string): Promise<string> {
  return new SignJWT({ sid: sessionId })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(accountId)
    .setIssuer(env.JWT_ISSUER)
    .setIssuedAt()
    .setExpirationTime(`${env.ACCESS_TOKEN_TTL_SECONDS}s`)
    .sign(key)
}

export async function verifyAccessToken(token: string): Promise<TokenClaims> {
  try {
    const { payload } = await jwtVerify(token, key, {
      issuer: env.JWT_ISSUER,
      algorithms: ['HS256'],
      clockTolerance: 5,
    })

    /*
      Token com `aud` não é do app: o backoffice assina com o mesmo segredo e
      marca os seus com `aud: backoffice`. Sem esta linha, a sessão de um
      administrador abriria a nuvem de alguém como se fosse a dele.
    */
    if (payload.aud !== undefined) throw new Error('audience inesperada')
    if (typeof payload.sub !== 'string' || typeof payload.sid !== 'string') {
      throw new Error('claims incompletas')
    }

    return { sub: payload.sub, sid: payload.sid, iat: payload.iat ?? 0 }
  } catch {
    throw errors.unauthenticated('ACCESS_TOKEN_INVALID', 'Access token inválido ou expirado')
  }
}

/** Abre sessão nova para um aparelho. */
export async function openSession(
  tx: Transaction | Database,
  input: { accountId: string } & DeviceInfo,
): Promise<TokenPair> {
  const refreshToken = randomToken(32)

  const [session] = await tx
    .insert(deviceSession)
    .values({
      accountId: input.accountId,
      tokenHash: sha256Hex(refreshToken),
      deviceId: input.deviceId,
      platform: input.platform ?? null,
      appVersion: input.appVersion ?? null,
      expiresAt: new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86_400_000),
    })
    .returning({ id: deviceSession.id })

  return {
    accessToken: await signAccessToken(input.accountId, session!.id),
    refreshToken,
    expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
  }
}

/** Troca o refresh por um par novo. Reapresentar um token já trocado revoga a cadeia. */
export async function rotateSession(
  db: Database,
  input: { refreshToken: string } & Partial<DeviceInfo>,
): Promise<TokenPair> {
  const outcome = await db.transaction(async (tx) => {
    const [session] = await tx
      .select()
      .from(deviceSession)
      .where(eq(deviceSession.tokenHash, sha256Hex(input.refreshToken)))
      .limit(1)
      .for('update')

    if (!session) {
      return { error: errors.unauthenticated('REFRESH_TOKEN_INVALID', 'Refresh token desconhecido') }
    }

    if (session.replacedBy) {
      await revokeDevice(tx, session.accountId, session.deviceId)
      // A revogação precisa sobreviver ao erro: por isso volta como valor e
      // não como exceção, que desfaria a transação.
      return {
        error: errors.unauthenticated('REFRESH_TOKEN_REUSED', 'Refresh token reutilizado; sessões revogadas'),
      }
    }
    if (session.revokedAt) {
      return { error: errors.unauthenticated('REFRESH_TOKEN_REVOKED', 'Sessão revogada') }
    }
    if (session.expiresAt < new Date()) {
      return { error: errors.unauthenticated('REFRESH_TOKEN_EXPIRED', 'Sessão expirada') }
    }

    const pair = await openSession(tx, {
      accountId: session.accountId,
      /*
        O aparelho é o da sessão, nunca o que vem no pedido. Se a troca
        aceitasse outro deviceId, quem roubou o token passaria a outro
        "aparelho", e a revogação por reuso, que corta por aparelho, deixaria
        o ladrão de fora e derrubaria só o dono.
      */
      deviceId: session.deviceId,
      platform: input.platform ?? session.platform ?? undefined,
      appVersion: input.appVersion ?? session.appVersion ?? undefined,
    })

    const [created] = await tx
      .select({ id: deviceSession.id })
      .from(deviceSession)
      .where(eq(deviceSession.tokenHash, sha256Hex(pair.refreshToken)))
      .limit(1)

    await tx
      .update(deviceSession)
      .set({ replacedBy: created!.id, revokedAt: new Date() })
      .where(eq(deviceSession.id, session.id))

    await tx.update(account).set({ lastSeenAt: new Date() }).where(eq(account.id, session.accountId))

    return { pair }
  })

  if ('error' in outcome) throw outcome.error
  return outcome.pair
}

async function revokeDevice(tx: Transaction, accountId: string, deviceId: string) {
  await tx
    .update(deviceSession)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(deviceSession.accountId, accountId),
        eq(deviceSession.deviceId, deviceId),
        isNull(deviceSession.revokedAt),
      ),
    )
}

/**
 * A sessão do site: o cookie guarda o refresh token, e cada página troca por um
 * access token **sem rodar** o refresh. Rodar quebraria com duas abas abertas:
 * a segunda apresentaria um token já trocado e derrubaria as duas. O cookie é
 * `HttpOnly`, que o código da página não lê — é o que a rotação compensa no app.
 */
export async function resumeWebSession(db: Database, refreshToken: string): Promise<Omit<TokenPair, 'refreshToken'>> {
  const [session] = await db
    .select()
    .from(deviceSession)
    .where(and(eq(deviceSession.tokenHash, sha256Hex(refreshToken)), eq(deviceSession.platform, 'web')))
    .limit(1)
  if (!session || session.revokedAt || session.replacedBy || session.expiresAt < new Date()) {
    throw errors.unauthenticated('WEB_SESSION_INVALID', 'Sessão do site inválida ou encerrada')
  }
  await db.update(account).set({ lastSeenAt: new Date() }).where(eq(account.id, session.accountId))
  return { accessToken: await signAccessToken(session.accountId, session.id), expiresIn: env.ACCESS_TOKEN_TTL_SECONDS }
}

/** Os aparelhos conectados, um por instalação, o mais recente primeiro. */
export async function listDevices(db: Database, accountId: string, currentSessionId: string) {
  const rows = await db
    .select()
    .from(deviceSession)
    .where(and(eq(deviceSession.accountId, accountId), isNull(deviceSession.revokedAt), gt(deviceSession.expiresAt, new Date())))
    .orderBy(desc(deviceSession.createdAt))
  const [current] = await db
    .select({ deviceId: deviceSession.deviceId })
    .from(deviceSession)
    .where(and(eq(deviceSession.id, currentSessionId), eq(deviceSession.accountId, accountId)))
    .limit(1)
  const seen = new Map<string, { id: string; platform: string | null; appVersion: string | null; lastUsedAt: string; current: boolean }>()
  for (const s of rows) {
    if (seen.has(s.deviceId)) continue
    seen.set(s.deviceId, {
      id: s.id,
      platform: s.platform,
      appVersion: s.appVersion,
      lastUsedAt: s.createdAt.toISOString(),
      current: s.deviceId === current?.deviceId,
    })
  }
  return [...seen.values()]
}

/** Tira um aparelho da conta. Id de outra conta responde como se não existisse. */
export async function endDevice(db: Database, accountId: string, sessionId: string): Promise<void> {
  const [session] = await db
    .select({ deviceId: deviceSession.deviceId })
    .from(deviceSession)
    .where(and(eq(deviceSession.id, sessionId), eq(deviceSession.accountId, accountId)))
    .limit(1)
  if (!session) throw errors.notFound('Aparelho', 'DEVICE_NOT_FOUND')
  await db.transaction((tx) => revokeDevice(tx, accountId, session.deviceId))
}

/** Sair deste aparelho. */
export async function endSession(db: Database, refreshToken: string) {
  await db
    .update(deviceSession)
    .set({ revokedAt: new Date() })
    .where(and(eq(deviceSession.tokenHash, sha256Hex(refreshToken)), isNull(deviceSession.revokedAt)))
}

/**
 * Sair de todos os aparelhos: revoga os refresh e invalida os access tokens
 * já emitidos, pelo carimbo `sessionsValidAfter`.
 */
export async function endAllSessions(db: Database, accountId: string) {
  await db.transaction(async (tx) => {
    await tx
      .update(deviceSession)
      .set({ revokedAt: new Date() })
      .where(and(eq(deviceSession.accountId, accountId), isNull(deviceSession.revokedAt)))
    await tx.update(account).set({ sessionsValidAfter: new Date() }).where(eq(account.id, accountId))
  })
}
