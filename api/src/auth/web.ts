/**
 * A sessão do site (área da conta).
 *
 *   POST /v1/web/sign-in/nonce                     → { nonce }, para o botão do Google (e um cookie com ele)
 *   POST /v1/web/sign-in   { idToken, deviceId }  entra com Google e grava o cookie
 *   POST /v1/web/session                          cookie → access token de 15 minutos
 *   POST /v1/web/sign-out                         encerra e apaga o cookie
 *
 * O cookie é `HttpOnly`: um script malicioso na página não consegue levá-lo. Só
 * estas três rotas o leem; todas as outras seguem pedindo `Authorization`, então
 * um formulário em outro site não faz nada em nome de ninguém. Aqui, além do
 * `SameSite`, a origem precisa estar na lista do CORS.
 */

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { db } from '../db/client.ts'
import { env, isLoopbackIp } from '../env.ts'
import { errors, ok } from '../lib/http.ts'
import { signIn, type SignInResult } from '../modules/account.ts'
import { verifyGoogle } from './providers.ts'
import { endSession, resumeWebSession } from './session.ts'
import { issueWebNonce, NONCE_TTL_SECONDS, spendWebNonce } from './webNonce.ts'

const SECURE = env.PUBLIC_API_URL.startsWith('https://')
/** `__Host-` obriga HTTPS, sem Domain e em `/`: nenhum subdomínio vizinho consegue plantar um igual. */
export const SESSION_COOKIE = SECURE ? '__Host-pinha_session' : 'pinha_session'
/** O `nonce` da entrada com Google: prende o `id_token` ao navegador que pediu (`webNonce.ts`). */
export const NONCE_COOKIE = SECURE ? '__Host-pinha_nonce' : 'pinha_nonce'

function writeCookie(reply: FastifyReply, value: string, maxAge: number, name = SESSION_COOKIE) {
  reply.header('set-cookie', `${name}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${SECURE ? '; Secure' : ''}`)
}

function readCookie(req: FastifyRequest, wanted = SESSION_COOKIE): string | null {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [name, value] = part.trim().split('=')
    if (name === wanted && value && /^[A-Za-z0-9_-]{20,200}$/.test(value)) return value
  }
  return null
}

/** Navegador sempre manda `Origin` em POST. Sem ele, ou fora da lista, não é o nosso site. */
function requireOwnOrigin(req: FastifyRequest) {
  const origin = req.headers.origin?.replace(/\/$/, '')
  const local = env.CORS_ORIGINS.length === 0 && env.NODE_ENV !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin ?? '')
  if (!origin || !(env.CORS_ORIGINS.includes(origin) || local)) {
    throw errors.forbidden('ORIGIN_NOT_ALLOWED', 'Origem fora da lista')
  }
}

const deviceId = z.string().regex(/^[A-Za-z0-9._:-]{8,100}$/)

function open(reply: FastifyReply, session: SignInResult) {
  // Dois `set-cookie`: o da sessão e o que apaga o nonce já gasto.
  reply.header('set-cookie', [
    `${SESSION_COOKIE}=${session.refreshToken}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${env.REFRESH_TOKEN_TTL_DAYS * 86_400}${SECURE ? '; Secure' : ''}`,
    `${NONCE_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${SECURE ? '; Secure' : ''}`,
  ])
  // O refresh token não vai no corpo: a página não precisa dele e não deve tê-lo.
  return ok({ accessToken: session.accessToken, expiresIn: session.expiresIn, account: session.account, newAccount: session.newAccount })
}

export async function webAuthRoutes(app: FastifyInstance) {
  app.post('/v1/web/sign-in/nonce', async (req, reply) => {
    requireOwnOrigin(req)
    const nonce = await issueWebNonce(db)
    writeCookie(reply, nonce, NONCE_TTL_SECONDS, NONCE_COOKIE)
    return ok({ nonce })
  })

  app.post('/v1/web/sign-in', async (req, reply) => {
    requireOwnOrigin(req)
    const body = z.object({ idToken: z.string().min(20).max(4096), deviceId }).parse(req.body)
    // Gasto antes de olhar o token: tentativa errada também consome, e o mesmo token não volta.
    const nonce = await spendWebNonce(db, readCookie(req, NONCE_COOKIE))
    const profile = await verifyGoogle(body.idToken, { nonce })
    return open(reply, await signIn(db, profile, { device: { deviceId: body.deviceId, platform: 'web' } }))
  })

  app.post('/v1/web/session', async (req, reply) => {
    requireOwnOrigin(req)
    const token = readCookie(req)
    if (!token) throw errors.unauthenticated('WEB_SESSION_INVALID', 'Sem sessão no site')
    try {
      return ok(await resumeWebSession(db, token))
    } catch (e) {
      writeCookie(reply, '', 0)
      throw e
    }
  })

  app.post('/v1/web/sign-out', async (req, reply) => {
    requireOwnOrigin(req)
    const token = readCookie(req)
    if (token) await endSession(db, token)
    writeCookie(reply, '', 0)
    return reply.status(204).send()
  })

  /**
   * Entrada sem Google, **só na máquina de quem desenvolve**: as mesmas travas da
   * do backoffice (`auth/admin.ts`). Serve para abrir as telas sem credencial real.
   */
  if (env.WEB_DEV_LOGIN && (env.NODE_ENV === 'development' || env.NODE_ENV === 'test')) {
    app.post('/v1/web/sign-in/dev', async (req, reply) => {
      if (!isLoopbackIp(req.ip)) throw errors.notFound('Rota')
      requireOwnOrigin(req)
      const body = z.object({ email: z.string().email().endsWith('.test'), deviceId }).parse(req.body)
      const profile = { provider: 'google' as const, subject: `dev:${body.email}`, email: body.email, emailVerified: true }
      return open(reply, await signIn(db, profile, { device: { deviceId: body.deviceId, platform: 'web' } }))
    })
  }
}
