/**
 * O `nonce` da entrada com Google no site.
 *
 * Sem ele, um `id_token` vazado (num log, numa extensão do navegador) abriria
 * uma sessão inteira durante a hora em que vale. Com ele:
 *
 * 1. a API sorteia o valor, guarda só o hash e manda o valor num cookie
 *    `HttpOnly` e na resposta, para a página entregar ao Google;
 * 2. o Google assina o `id_token` com o `nonce` dentro;
 * 3. na entrada, o `nonce` do cookie precisa existir aqui, estar no prazo, ser
 *    gasto naquela hora e ser o mesmo do token.
 *
 * Gasto na primeira tentativa, deu certo ou não: o mesmo token não entra de novo.
 */

import { and, eq, lt, sql } from 'drizzle-orm'
import type { Database } from '../db/client.ts'
import { webSignInNonce } from '../db/schema.ts'
import { randomToken, sha256Hex } from '../lib/crypto.ts'
import { errors } from '../lib/http.ts'

export const NONCE_TTL_SECONDS = 10 * 60

export async function issueWebNonce(db: Database): Promise<string> {
  const nonce = randomToken(32)
  // A limpeza vem junto: o que venceu não serve a ninguém.
  await db.delete(webSignInNonce).where(lt(webSignInNonce.expiresAt, new Date()))
  await db.insert(webSignInNonce).values({ nonceHash: sha256Hex(nonce), expiresAt: new Date(Date.now() + NONCE_TTL_SECONDS * 1000) })
  return nonce
}

/** Gasta o `nonce`. Sem ele, vencido ou já usado: a entrada recomeça. */
export async function spendWebNonce(db: Database, nonce: string | null): Promise<string> {
  const [spent] = nonce
    ? await db
        .delete(webSignInNonce)
        .where(and(eq(webSignInNonce.nonceHash, sha256Hex(nonce)), sql`${webSignInNonce.expiresAt} > now()`))
        .returning({ nonceHash: webSignInNonce.nonceHash })
    : []
  if (!spent || !nonce) {
    throw errors.invalid('SIGN_IN_NONCE_INVALID', 'Nonce da entrada ausente, vencido ou já usado', {
      userMessage: 'A entrada demorou um pouco. Tente de novo.',
    })
  }
  return nonce
}
