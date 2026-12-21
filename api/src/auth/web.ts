/**
 * A sessão do site (área da conta).
 *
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

const SECURE = env.PUBLIC_API_URL.startsWith('https://')
/** `__Host-` obriga HTTPS, sem Domain e em `/`: nenhum subdomínio vizinho consegue plantar um igual. */
export const SESSION_COOKIE = SECURE ? '__Host-pinha_session' : 'pinha_session'

function writeCookie(reply: FastifyReply, value: string, maxAge: number) {
  reply.header('set-cookie', `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${SECURE ? '; Secure' : ''}`)
}

function readCookie(req: FastifyRequest): string | null {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [name, value] = part.trim().split('=')
    if (name === SESSION_COOKIE && value && /^[A-Za-z0-9_-]{20,200}$/.test(value)) return value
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
  writeCookie(reply, session.refreshToken, env.REFRESH_TOKEN_TTL_DAYS * 86_400)
  // O refresh token não vai no corpo: a página não precisa dele e não deve tê-lo.
  return ok({ accessToken: session.accessToken, expiresIn: session.expiresIn, account: session.account, newAccount: session.newAccount })
}

export async function webAuthRoutes(app: FastifyInstance) {
  app.post('/v1/web/sign-in', async (req, reply) => {
    requireOwnOrigin(req)
    const body = z.object({ idToken: z.string().min(20).max(4096), deviceId }).parse(req.body)
    const profile = await verifyGoogle(body.idToken)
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
