/**
 * O guarda das rotas do app.
 *
 * Confere o token **e a conta**, a cada requisição. É uma leitura por chave
 * primária, e compra duas garantias: conta excluída para de responder no
 * mesmo instante, e "sair de todos os aparelhos" derruba também os access
 * tokens já emitidos, não só os refresh.
 */

import type { FastifyRequest } from 'fastify'
import { eq } from 'drizzle-orm'
import { db } from '../db/client.ts'
import { account } from '../db/schema.ts'
import { errors } from '../lib/http.ts'
import { verifyAccessToken } from './session.ts'

export type AuthedAccount = { id: string; sessionId: string }

declare module 'fastify' {
  interface FastifyRequest {
    account?: AuthedAccount
  }
}

export function bearer(req: FastifyRequest): string | null {
  const header = req.headers.authorization
  if (!header?.startsWith('Bearer ')) return null
  return header.slice(7).trim() || null
}

export async function requireAccount(req: FastifyRequest): Promise<void> {
  const token = bearer(req)
  if (!token) {
    throw errors.unauthenticated('AUTH_REQUIRED', 'Autenticação necessária', {
      userMessage: 'Entre com Google ou Apple para usar a nuvem.',
    })
  }
  req.account = await checkAccount(token)
}

/**
 * Para as rotas em que a sessão é opcional (`/v1/events`): a mesma conferência
 * do guarda, mas sem recusar. Token inválido, conta excluída ou "sair de todos"
 * devolvem `null`, e o pedido segue como anônimo.
 */
export async function optionalAccount(req: FastifyRequest): Promise<AuthedAccount | null> {
  const token = bearer(req)
  if (!token) return null
  try {
    return await checkAccount(token)
  } catch {
    return null
  }
}

async function checkAccount(token: string): Promise<AuthedAccount> {
  const claims = await verifyAccessToken(token)

  const [row] = await db
    .select({ id: account.id, sessionsValidAfter: account.sessionsValidAfter })
    .from(account)
    .where(eq(account.id, claims.sub))
    .limit(1)

  if (!row) throw errors.unauthenticated('ACCOUNT_UNAVAILABLE', 'Conta inexistente ou excluída')

  if (row.sessionsValidAfter && claims.iat < Math.floor(row.sessionsValidAfter.getTime() / 1000)) {
    throw errors.unauthenticated('ACCESS_TOKEN_REVOKED', 'Sessão encerrada em todos os aparelhos')
  }

  return { id: row.id, sessionId: claims.sid }
}

/** Para as rotas: devolve a conta já conferida pelo `preHandler`. */
export function currentAccount(req: FastifyRequest): AuthedAccount {
  if (!req.account) throw errors.unauthenticated()
  return req.account
}
