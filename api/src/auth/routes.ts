/**
 * Rotas de autenticação. **Só login social**: Google e Apple.
 *
 *   POST /v1/auth/google            { idToken, nonce?, device, anonId? }       celular e web
 *   POST /v1/auth/google/desktop    { code, codeVerifier, redirectUri, device } Electron (loopback + PKCE)
 *   POST /v1/auth/apple             { idToken, nonce, authorizationCode?, device }  iOS nativo
 *   GET  /v1/auth/apple/start       ?return=loopback|deeplink|web&port&challenge&state
 *   POST /v1/auth/apple/callback    (a Apple chama, form_post)
 *   POST /v1/auth/handoff           { code, codeVerifier, device, anonId? }
 *   POST /v1/auth/refresh           { refreshToken, device? }
 *   POST /v1/auth/logout            { refreshToken }
 *   POST /v1/auth/logout-all        Authorization: Bearer
 *
 * Não existe `/signup`: a primeira entrada social cria a conta.
 */

import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { db } from '../db/client.ts'
import { env } from '../env.ts'
import { ok } from '../lib/http.ts'
import { signIn } from '../modules/account.ts'
import { currentAccount, requireAccount } from './guard.ts'
import { exchangeAppleCode, exchangeGoogleDesktopCode, verifyApple, verifyGoogle } from './providers.ts'
import { endAllSessions, endSession, rotateSession } from './session.ts'
import { completeAppleWebFlow, redeemHandoff, startAppleWebFlow } from './webFlow.ts'

export const deviceShape = z.object({
  /** Identificador estável da instalação, gerado pelo app. Não é o IMEI nem nada do sistema. */
  deviceId: z.string().regex(/^[A-Za-z0-9._:-]{8,100}$/),
  platform: z.enum(['ios', 'android', 'windows', 'web']),
  appVersion: z.string().regex(/^[0-9A-Za-z.+-]{1,32}$/).optional(),
})

const anonId = z.string().uuid().optional()
const token = z.string().min(20).max(4096)
/** PKCE: 43 a 128 caracteres do conjunto não reservado (RFC 7636). */
const verifier = z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/)
const challenge = z.string().regex(/^[A-Za-z0-9_-]{43}$/)

const googleBody = z.object({ idToken: token, nonce: z.string().max(200).optional(), device: deviceShape, anonId })

const googleDesktopBody = z.object({
  code: z.string().min(4).max(2048),
  codeVerifier: verifier,
  // Só o loopback IPv4: é o que o Google aceita para app desktop e o que o
  // Electron abre. Qualquer outro endereço seria um desvio do código.
  redirectUri: z.string().regex(/^http:\/\/127\.0\.0\.1:\d{4,5}\/[A-Za-z0-9/_-]{0,64}$/),
  device: deviceShape,
  anonId,
})

const appleBody = z.object({
  idToken: token,
  nonce: z.string().min(16).max(200),
  authorizationCode: z.string().min(4).max(2048).optional(),
  device: deviceShape,
  anonId,
})

const appleStartQuery = z
  .object({
    return: z.enum(['loopback', 'deeplink', 'web']),
    port: z.coerce.number().int().min(1024).max(65535).optional(),
    challenge,
    state: z.string().regex(/^[A-Za-z0-9_-]{8,128}$/).optional(),
  })
  .refine((q) => q.return !== 'loopback' || q.port !== undefined, { message: 'loopback exige port' })

const appleCallbackBody = z.object({
  state: z.string().max(512).optional(),
  code: z.string().max(2048).optional(),
  id_token: z.string().max(8192).optional(),
  error: z.string().max(100).optional(),
  // A Apple manda `user` (nome e e-mail) na primeira vez. Aceito e ignorado.
  user: z.string().max(4096).optional(),
})

const handoffBody = z.object({ code: token, codeVerifier: verifier, device: deviceShape, anonId })
const refreshBody = z.object({ refreshToken: token, device: deviceShape.partial().optional() })
const logoutBody = z.object({ refreshToken: token })

export async function authRoutes(app: FastifyInstance) {
  app.post('/v1/auth/google', async (req) => {
    const body = googleBody.parse(req.body)
    const profile = await verifyGoogle(body.idToken, { nonce: body.nonce })
    return ok(await signIn(db, profile, { device: body.device, anonId: body.anonId }))
  })

  app.post('/v1/auth/google/desktop', async (req) => {
    const body = googleDesktopBody.parse(req.body)
    const profile = await exchangeGoogleDesktopCode(body)
    return ok(await signIn(db, profile, { device: body.device, anonId: body.anonId }))
  })

  app.post('/v1/auth/apple', async (req) => {
    const body = appleBody.parse(req.body)
    const profile = await verifyApple(body.idToken, { origin: 'app', nonce: body.nonce })

    // O código só serve para a revogação futura; se a troca falhar, a entrada segue.
    let apple: { refreshToken: string; clientId: string } | null = null
    if (body.authorizationCode && env.APPLE_BUNDLE_ID) {
      const refreshToken = await exchangeAppleCode(body.authorizationCode, env.APPLE_BUNDLE_ID).catch(
        (e: Error) => {
          req.log.warn({ reason: e.message }, 'troca do código da Apple falhou')
          return null
        },
      )
      if (refreshToken) apple = { refreshToken, clientId: env.APPLE_BUNDLE_ID }
    }

    return ok(await signIn(db, profile, { device: body.device, anonId: body.anonId, apple }))
  })

  app.get('/v1/auth/apple/start', async (req, reply) => {
    const q = appleStartQuery.parse(req.query)
    const target =
      q.return === 'loopback' ? { kind: 'loopback' as const, port: q.port! } : { kind: q.return }
    const url = await startAppleWebFlow(db, { target, codeChallenge: q.challenge, appState: q.state })
    return reply.redirect(url, 302)
  })

  app.post('/v1/auth/apple/callback', async (req, reply) => {
    const body = appleCallbackBody.parse(req.body)
    const url = await completeAppleWebFlow(
      db,
      { state: body.state, code: body.code, idToken: body.id_token, error: body.error },
      req.log,
    )
    // 303: o navegador troca o POST da Apple por um GET no destino.
    return reply.redirect(url, 303)
  })

  app.post('/v1/auth/handoff', async (req) => {
    const body = handoffBody.parse(req.body)
    return ok(await redeemHandoff(db, body))
  })

  app.post('/v1/auth/refresh', async (req) => {
    const body = refreshBody.parse(req.body)
    return ok(await rotateSession(db, { refreshToken: body.refreshToken, ...body.device }))
  })

  app.post('/v1/auth/logout', async (req, reply) => {
    const body = logoutBody.parse(req.body)
    await endSession(db, body.refreshToken)
    return reply.status(204).send()
  })

  app.post('/v1/auth/logout-all', { preHandler: requireAccount }, async (req, reply) => {
    await endAllSessions(db, currentAccount(req).id)
    return reply.status(204).send()
  })
}
