/**
 * Verificação dos tokens de Google e Apple, e as conversas com a Apple que a
 * App Store exige (trocar o código, revogar na exclusão).
 *
 * A regra é a mesma do Bardofolk: o servidor **verifica a assinatura contra o
 * JWKS público do provedor** e confere `iss`, `aud` e `email_verified` antes de
 * confiar em qualquer coisa. Perfil vindo no corpo da requisição não existe.
 *
 * Diferença daqui: **não guardamos nome**. O Pinha não precisa saber como a
 * pessoa se chama para guardar os livros dela, e dado que não existe não vaza.
 */

import { createPrivateKey } from 'node:crypto'
import {
  createLocalJWKSet,
  createRemoteJWKSet,
  jwtVerify,
  SignJWT,
  type JSONWebKeySet,
  type JWTPayload,
  type JWTVerifyGetKey,
} from 'jose'
import { env } from '../env.ts'
import { sha256Hex } from '../lib/crypto.ts'
import { DomainError, errors } from '../lib/http.ts'
import { outbound, readJson } from '../lib/outbound.ts'

export type SocialProfile = {
  provider: 'google' | 'apple'
  /** `sub` do provedor: a identidade estável. */
  subject: string
  email: string | null
  emailVerified: boolean
}

// O jose cacheia e revalida as chaves sozinho; uma instância por processo.
let googleKeys: JWTVerifyGetKey = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'))
let appleKeys: JWTVerifyGetKey = createRemoteJWKSet(new URL('https://appleid.apple.com/auth/keys'))

/**
 * Só para testes: troca o JWKS remoto por um local, assinado por chaves
 * geradas no próprio teste. Fora de `NODE_ENV=test` recusa — uma chamada
 * esquecida em produção abriria a porta para qualquer token.
 */
export function useTestProviderKeys(keys: { google?: JSONWebKeySet; apple?: JSONWebKeySet }) {
  if (env.NODE_ENV !== 'test') {
    throw new Error('chaves de teste só valem com NODE_ENV=test')
  }
  if (keys.google) googleKeys = createLocalJWKSet(keys.google)
  if (keys.apple) appleKeys = createLocalJWKSet(keys.apple)
}

const invalidToken = (detail: string) =>
  new DomainError(401, 'SOCIAL_TOKEN_INVALID', `Token social inválido: ${detail}`, {
    userMessage: 'Não conseguimos confirmar sua entrada. Tente novamente.',
  })

function readEmail(payload: JWTPayload): { email: string | null; emailVerified: boolean } {
  // Google e Apple mandam `email_verified` ora booleano, ora string.
  const emailVerified = payload.email_verified === true || payload.email_verified === 'true'
  const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : null

  /*
    E-mail não verificado não derruba a entrada — o `sub` continua sendo a
    identidade —, mas também não serve para ligar contas: quem liga por
    e-mail sem prova toma a conta de quem usa aquele endereço.
  */
  return { email: emailVerified ? email : null, emailVerified }
}

/**
 * Google. `audiences` é a lista do app (iOS, Android, web, desktop); o
 * backoffice passa a dele, que é outro aplicativo no Google.
 */
export async function verifyGoogle(
  idToken: string,
  options: { audiences?: readonly string[]; nonce?: string } = {},
): Promise<SocialProfile> {
  const audiences = options.audiences ?? env.GOOGLE_CLIENT_IDS
  if (audiences.length === 0) {
    throw errors.invalid('GOOGLE_NOT_CONFIGURED', 'Nenhum client id do Google configurado', {
      userMessage: 'A entrada com Google ainda não está disponível.',
    })
  }

  let payload: JWTPayload
  try {
    const parsed = await jwtVerify(idToken, googleKeys, {
      issuer: ['https://accounts.google.com', 'accounts.google.com'],
      audience: audiences as string[],
      clockTolerance: 30,
    })
    payload = parsed.payload
  } catch (e) {
    throw invalidToken(e instanceof Error ? e.message : 'falha na verificação')
  }

  if (!payload.sub) throw invalidToken('sem sub')
  if (options.nonce && payload.nonce !== options.nonce) throw invalidToken('nonce não confere')

  return { provider: 'google', subject: payload.sub, ...readEmail(payload) }
}

/**
 * Apple. Duas audiências, e a diferença importa:
 * - `app` — Sign in with Apple nativo no iOS: audience = bundle ID;
 * - `web` — o fluxo pelo navegador (desktop, Android, web): Services ID.
 *
 * O `nonce` é obrigatório. O app gera um aleatório, manda o SHA-256 dele para
 * a Apple e o valor cru para cá; aceitamos o token se trouxer qualquer um dos
 * dois, porque o SDK nativo e o fluxo web divergem sobre quem faz o hash.
 */
export async function verifyApple(
  idToken: string,
  options: { origin: 'app' | 'web'; nonce: string },
): Promise<SocialProfile> {
  const audience = options.origin === 'web' ? env.APPLE_SERVICES_ID : env.APPLE_BUNDLE_ID
  if (!audience) {
    throw errors.invalid('APPLE_NOT_CONFIGURED', `Audience da Apple não configurada para ${options.origin}`, {
      userMessage: 'A entrada com a Apple ainda não está disponível.',
    })
  }

  let payload: JWTPayload
  try {
    const parsed = await jwtVerify(idToken, appleKeys, {
      issuer: 'https://appleid.apple.com',
      audience,
      clockTolerance: 30,
    })
    payload = parsed.payload
  } catch (e) {
    throw invalidToken(e instanceof Error ? e.message : 'falha na verificação')
  }

  if (!payload.sub) throw invalidToken('sem sub')

  // O nonce liga o token a quem o pediu: sem ele, um token capturado em outro
  // contexto poderia ser reapresentado aqui.
  if (payload.nonce !== options.nonce && payload.nonce !== sha256Hex(options.nonce)) {
    throw invalidToken('nonce não confere')
  }

  return { provider: 'apple', subject: payload.sub, ...readEmail(payload) }
}

// ======================================================= Google no desktop

/**
 * Troca o código do Electron por um id_token, e o verifica.
 *
 * O desktop abre o navegador do sistema (webview embutida o Google bloqueia),
 * recebe o código no loopback `http://127.0.0.1:<porta>` e manda para cá junto
 * com o `code_verifier` do PKCE. A troca acontece aqui para que o instalador
 * não carregue nenhum segredo, nem o de mentira do cliente "Desktop app".
 */
export async function exchangeGoogleDesktopCode(input: {
  code: string
  codeVerifier: string
  redirectUri: string
}): Promise<SocialProfile> {
  if (!env.GOOGLE_DESKTOP_CLIENT_ID || !env.GOOGLE_DESKTOP_CLIENT_SECRET) {
    throw errors.invalid('GOOGLE_NOT_CONFIGURED', 'Cliente desktop do Google não configurado', {
      userMessage: 'A entrada com Google ainda não está disponível no computador.',
    })
  }

  const response = await outbound('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: input.code,
      code_verifier: input.codeVerifier,
      redirect_uri: input.redirectUri,
      client_id: env.GOOGLE_DESKTOP_CLIENT_ID,
      client_secret: env.GOOGLE_DESKTOP_CLIENT_SECRET,
    }),
  })

  let idToken: string | undefined
  try {
    idToken = (await readJson<{ id_token?: string }>(response, 'Google token')).id_token
  } catch {
    throw invalidToken('o Google recusou o código')
  }
  if (!idToken) throw invalidToken('o Google não devolveu id_token')

  return verifyGoogle(idToken, { audiences: [env.GOOGLE_DESKTOP_CLIENT_ID] })
}

// ============================================================ Apple: tokens

export function isAppleKeyConfigured(): boolean {
  return Boolean(env.APPLE_TEAM_ID && env.APPLE_KEY_ID && env.APPLE_PRIVATE_KEY)
}

/**
 * O `client_secret` da Apple: um JWT ES256 assinado com a chave .p8, válido
 * por cinco minutos. Curto de propósito — só existe para a chamada seguinte.
 */
async function appleClientSecret(clientId: string): Promise<string> {
  const key = createPrivateKey(env.APPLE_PRIVATE_KEY!)
  return new SignJWT({})
    .setProtectedHeader({ alg: 'ES256', kid: env.APPLE_KEY_ID! })
    .setIssuer(env.APPLE_TEAM_ID!)
    .setSubject(clientId)
    .setAudience('https://appleid.apple.com')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(key)
}

/**
 * Troca o `authorization_code` pelo refresh token da Apple.
 *
 * Não serve para entrar (quem prova a entrada é o id_token); serve para
 * **revogar** quando a pessoa excluir a conta. Sem a chave configurada
 * devolve `null` e a entrada segue — em produção a configuração é exigida
 * pelo `env.ts`.
 */
export async function exchangeAppleCode(code: string, clientId: string): Promise<string | null> {
  if (!isAppleKeyConfigured()) return null

  const response = await outbound('https://appleid.apple.com/auth/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: clientId,
      client_secret: await appleClientSecret(clientId),
    }),
  })
  const body = await readJson<{ refresh_token?: string }>(response, 'Apple token')
  return body.refresh_token ?? null
}

/** Revoga o acesso do Pinha à Apple ID da pessoa. Lança se a Apple recusar. */
export async function revokeAppleToken(refreshToken: string, clientId: string): Promise<void> {
  if (!isAppleKeyConfigured()) throw new Error('chave da Apple não configurada')

  const response = await outbound('https://appleid.apple.com/auth/revoke', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      token: refreshToken,
      token_type_hint: 'refresh_token',
      client_id: clientId,
      client_secret: await appleClientSecret(clientId),
    }),
  })
  if (!response.ok) throw new Error(`Apple revoke respondeu ${response.status}`)
}

// ================================================== Pub/Sub (Google Play)

/**
 * O push do Pub/Sub chega com um OIDC assinado pelo Google no `Authorization`.
 * Sem conferir, qualquer um poderia chamar a rota de notificação — o estrago
 * seria pequeno (a rota pergunta de novo ao Google), mas a porta não fica
 * aberta à toa.
 */
export async function verifyGooglePushToken(token: string): Promise<void> {
  if (!env.GOOGLE_PUBSUB_AUDIENCE || !env.GOOGLE_PUBSUB_SERVICE_ACCOUNT) {
    throw errors.forbidden('PUBSUB_NOT_CONFIGURED', 'Pub/Sub não configurado')
  }
  try {
    const { payload } = await jwtVerify(token, googleKeys, {
      issuer: ['https://accounts.google.com', 'accounts.google.com'],
      audience: env.GOOGLE_PUBSUB_AUDIENCE,
      clockTolerance: 30,
    })
    if (payload.email !== env.GOOGLE_PUBSUB_SERVICE_ACCOUNT || payload.email_verified !== true) {
      throw new Error('conta de serviço inesperada')
    }
  } catch {
    throw errors.forbidden('PUBSUB_TOKEN_INVALID', 'Token do Pub/Sub inválido')
  }
}
