/**
 * Sign in with Apple pelo navegador: o caminho do Windows, do Android e da
 * versão web.
 *
 * A Apple só devolve o resultado em HTTPS, num domínio registrado no Services
 * ID — `127.0.0.1` e `localhost` ela recusa. Então a volta é em duas pernas:
 *
 *   app ──abre navegador──▶ GET  /v1/auth/apple/start
 *                           302 ▶ appleid.apple.com/auth/authorize
 *   Apple ──form_post─────▶ POST /v1/auth/apple/callback     (HTTPS, aqui)
 *                           302 ▶ http://127.0.0.1:<porta>/callback?code=…
 *                              ou pinhabook://auth/callback?code=…
 *   app ──────────────────▶ POST /v1/auth/handoff { code, codeVerifier }
 *
 * O `code` da última perna é de uso único, vive dois minutos e **só vale com o
 * `codeVerifier`** cujo hash o app mandou na primeira perna (PKCE). Outro
 * programa que registre `pinhabook://` e intercepte o link fica com um código
 * que não consegue trocar.
 */

import { and, eq, isNull, sql } from 'drizzle-orm'
import type { Database } from '../db/client.ts'
import { oauthFlow } from '../db/schema.ts'
import { appleRedirectUri, env } from '../env.ts'
import { pkceChallenge, randomToken, safeEqual, sha256Hex } from '../lib/crypto.ts'
import { DomainError, errors } from '../lib/http.ts'
import { resolveAccount, linkInstallation, publicAccount, type SignInResult } from '../modules/account.ts'
import { exchangeAppleCode, verifyApple } from './providers.ts'
import { openSession, type DeviceInfo } from './session.ts'

const FLOW_TTL_MS = 10 * 60_000
const HANDOFF_TTL_MS = 2 * 60_000

export type ReturnTarget =
  | { kind: 'loopback'; port: number }
  | { kind: 'deeplink' }
  | { kind: 'web' }

export async function startAppleWebFlow(
  db: Database,
  input: { target: ReturnTarget; codeChallenge: string; appState?: string },
): Promise<string> {
  if (!env.APPLE_SERVICES_ID) {
    throw errors.invalid('APPLE_NOT_CONFIGURED', 'Services ID da Apple não configurado', {
      userMessage: 'A entrada com a Apple ainda não está disponível aqui.',
    })
  }
  if (input.target.kind === 'web' && !env.WEB_APP_URL) {
    throw errors.invalid('WEB_APP_NOT_CONFIGURED', 'WEB_APP_URL não configurada')
  }

  const state = randomToken(32)
  const nonce = randomToken(32)

  await db.insert(oauthFlow).values({
    stateHash: sha256Hex(state),
    nonce,
    codeChallenge: input.codeChallenge,
    returnKind: input.target.kind,
    returnPort: input.target.kind === 'loopback' ? input.target.port : null,
    appState: input.appState ?? null,
    expiresAt: new Date(Date.now() + FLOW_TTL_MS),
  })

  const url = new URL('https://appleid.apple.com/auth/authorize')
  url.search = new URLSearchParams({
    client_id: env.APPLE_SERVICES_ID,
    redirect_uri: appleRedirectUri,
    response_type: 'code id_token',
    response_mode: 'form_post',
    // Só o e-mail. O nome a Apple oferece, e nós não guardamos.
    scope: 'email',
    state,
    nonce: sha256Hex(nonce),
  }).toString()
  return url.toString()
}

function returnUrl(flow: typeof oauthFlow.$inferSelect, params: Record<string, string>): string {
  const base =
    flow.returnKind === 'loopback'
      ? `http://127.0.0.1:${flow.returnPort}/callback`
      : flow.returnKind === 'deeplink'
        ? 'pinhabook://auth/callback'
        : `${env.WEB_APP_URL!.replace(/\/$/, '')}/auth/callback`
  const query = new URLSearchParams({ ...params, ...(flow.appState ? { state: flow.appState } : {}) })
  return `${base}?${query}`
}

/**
 * A volta da Apple. Devolve para onde redirecionar o navegador — sempre o
 * app, com `code` ou com `error`. Nunca mostra uma página nossa com o
 * resultado: o navegador não é lugar de sessão.
 */
export async function completeAppleWebFlow(
  db: Database,
  input: { state?: string; code?: string; idToken?: string; error?: string },
  log: { warn: (o: object, m: string) => void },
): Promise<string> {
  if (!input.state) throw errors.invalid('OAUTH_STATE_MISSING', 'Retorno sem state')

  // Uso único: marca a volta e pega a linha numa só instrução.
  const [flow] = await db
    .update(oauthFlow)
    .set({ callbackAt: new Date() })
    .where(
      and(
        eq(oauthFlow.stateHash, sha256Hex(input.state)),
        isNull(oauthFlow.callbackAt),
        sql`${oauthFlow.expiresAt} > now()`,
      ),
    )
    .returning()

  if (!flow) throw errors.invalid('OAUTH_STATE_INVALID', 'State desconhecido, usado ou vencido')

  if (input.error || !input.idToken) {
    // `user_cancelled_authorize` é o caso comum: a pessoa fechou a janela.
    return returnUrl(flow, { error: input.error === 'user_cancelled_authorize' ? 'cancelled' : 'failed' })
  }

  try {
    const profile = await verifyApple(input.idToken, { origin: 'web', nonce: flow.nonce })

    let refreshToken: string | null = null
    if (input.code) {
      refreshToken = await exchangeAppleCode(input.code, env.APPLE_SERVICES_ID!).catch((e: Error) => {
        log.warn({ reason: e.message }, 'troca do código da Apple falhou; segue sem token de revogação')
        return null
      })
    }

    const { accountId } = await resolveAccount(
      db,
      profile,
      refreshToken ? { refreshToken, clientId: env.APPLE_SERVICES_ID! } : null,
    )

    const handoff = randomToken(32)
    await db
      .update(oauthFlow)
      .set({
        accountId,
        handoffHash: sha256Hex(handoff),
        handoffExpiresAt: new Date(Date.now() + HANDOFF_TTL_MS),
      })
      .where(eq(oauthFlow.id, flow.id))

    return returnUrl(flow, { code: handoff })
  } catch (e) {
    log.warn({ code: e instanceof DomainError ? e.code : 'UNKNOWN' }, 'retorno da Apple recusado')
    return returnUrl(flow, { error: 'failed' })
  }
}

/** A última perna: o app troca o código de passagem e o verifier por sessão. */
export async function redeemHandoff(
  db: Database,
  input: { code: string; codeVerifier: string; device: DeviceInfo; anonId?: string },
): Promise<SignInResult> {
  const [flow] = await db
    .select()
    .from(oauthFlow)
    .where(eq(oauthFlow.handoffHash, sha256Hex(input.code)))
    .limit(1)

  const refuse = () =>
    errors.unauthenticated('HANDOFF_INVALID', 'Código de passagem inválido', {
      userMessage: 'A entrada expirou. Tente entrar de novo.',
    })

  if (!flow || !flow.accountId || flow.handoffConsumedAt) throw refuse()
  if (!flow.handoffExpiresAt || flow.handoffExpiresAt < new Date()) throw refuse()
  if (!safeEqual(pkceChallenge(input.codeVerifier), flow.codeChallenge)) throw refuse()

  // Consome com a condição na própria escrita: dois pedidos simultâneos com o
  // mesmo código, só um abre sessão.
  const consumed = await db
    .update(oauthFlow)
    .set({ handoffConsumedAt: new Date() })
    .where(and(eq(oauthFlow.id, flow.id), isNull(oauthFlow.handoffConsumedAt)))
    .returning({ id: oauthFlow.id })
  if (consumed.length === 0) throw refuse()

  if (input.anonId) await linkInstallation(db, input.anonId, flow.accountId)

  const tokens = await openSession(db, { accountId: flow.accountId, ...input.device })
  return { ...tokens, account: await publicAccount(db, flow.accountId), newAccount: false }
}

/** Fluxos vencidos saem no laço de hora em hora. Não guardam nada de útil depois. */
export async function purgeExpiredFlows(db: Database): Promise<number> {
  const removed = await db
    .delete(oauthFlow)
    .where(sql`${oauthFlow.expiresAt} < now() - interval '1 day'`)
    .returning({ id: oauthFlow.id })
  return removed.length
}
