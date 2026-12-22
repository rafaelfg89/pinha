import { app, safeStorage, shell } from 'electron'
import { createHash, randomBytes } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { TERMS_VERSION } from '@shared/telemetry'
import type { AccountInfo, AccountState, CloudMode, SignInProvider, SignInResult } from '@shared/types'
import { t } from '../i18n'
import { APPLE_SIGN_IN, ApiError, apiAvailable, apiUrl, GOOGLE_AUTH_URL, GOOGLE_CLIENT_ID, request } from './api'
import { deviceId, getRaw, setRaw } from './settings'

/**
 * Conta do Pinha Book: entrar com Google ou Apple pelo navegador do sistema, com retorno em
 * 127.0.0.1 e PKCE. O app nunca vê a senha. O token de renovação fica cifrado pelo Windows
 * (safeStorage); o de acesso vive só na memória.
 */

const ACCOUNT_KEY = 'account'
const REFRESH_KEY = 'account_refresh'
const TERMS_KEY = 'terms_acceptance'
const SIGN_IN_TIMEOUT = 5 * 60_000

interface ServerAccount {
  id: string
  email: string | null
  providers: SignInProvider[]
  createdAt: string
  /** Versão dos termos que a conta já aceitou, em qualquer aparelho. */
  termsVersion?: string | null
  cloud?: { mode: CloudMode; readOnlyUntil?: string | null }
  usage?: { usedBytes: number; files: number; quotaBytes: number }
}
interface TokenPair {
  accessToken: string
  refreshToken: string
  expiresIn: number
}
type ServerSignIn = TokenPair & { account: ServerAccount; newAccount: boolean }

let account: AccountInfo | null = null
let refreshToken: string | null = null
let access: { token: string; expiresAt: number } | null = null
let refreshing: Promise<string | null> | null = null
let pending: { provider: SignInProvider; cancel: () => void } | null = null
/** A conta nasceu nesta entrada: quem não aceita os termos não deixa conta para trás. */
let createdNow = false
let notify: (state: AccountState) => void = () => {}

// ---------- Estado ----------

export function accountState(): AccountState {
  return {
    available: apiAvailable(),
    providers: [...(GOOGLE_CLIENT_ID ? ['google' as const] : []), ...(APPLE_SIGN_IN ? ['apple' as const] : [])],
    signingIn: pending?.provider ?? null,
    account,
    termsAccepted: !!account && readAcceptances()[account.id]?.version === TERMS_VERSION
  }
}

const changed = (): void => notify(accountState())

type Acceptances = Record<string, { version: string; acceptedAt: number; synced?: boolean }>

function readAcceptances(): Acceptances {
  try {
    return JSON.parse(getRaw(TERMS_KEY) || '{}') as Acceptances
  } catch {
    return {}
  }
}

function saveAcceptance(accountId: string, acceptance: Acceptances[string]): void {
  setRaw(TERMS_KEY, JSON.stringify({ ...readAcceptances(), [accountId]: acceptance }))
}

/** Aceito em outro aparelho vale aqui também. */
function adoptServerTerms(a: ServerAccount): void {
  if (a.termsVersion && a.termsVersion >= TERMS_VERSION) saveAcceptance(a.id, { version: TERMS_VERSION, acceptedAt: Date.now(), synced: true })
}

/** Leva o aceite ao servidor, se ainda não foi (o app pode ter ficado sem internet no meio). */
export function syncTerms(token: string): Promise<void> {
  // A sincronização e os dados compartilhados pedem ao mesmo tempo: um envio basta.
  sendingTerms ??= sendTerms(token).finally(() => (sendingTerms = null))
  return sendingTerms
}
let sendingTerms: Promise<void> | null = null

async function sendTerms(token: string): Promise<void> {
  const id = account?.id
  const acceptance = id ? readAcceptances()[id] : undefined
  if (!id || !acceptance || acceptance.synced) return
  await request('POST', '/v1/me/terms', { token, body: { version: acceptance.version } })
  saveAcceptance(id, { ...acceptance, synced: true })
}

function toInfo(a: ServerAccount): AccountInfo {
  const mode = a.cloud?.mode ?? 'none'
  return {
    id: a.id,
    email: a.email,
    providers: a.providers,
    createdAt: Date.parse(a.createdAt) || Date.now(),
    plan: mode === 'full' ? 'cloud' : 'free',
    cloud: {
      mode,
      readOnlyUntil: a.cloud?.readOnlyUntil ? Date.parse(a.cloud.readOnlyUntil) || null : null,
      // A entrada não traz o uso; ele chega no próximo /v1/me.
      usage: a.usage ?? account?.cloud?.usage ?? null
    }
  }
}

/** Conta guardada por uma versão sem a Pinha Cloud: o plano antigo vira o modo. */
function fromStore(raw: string): AccountInfo {
  const stored = JSON.parse(raw) as AccountInfo
  return { ...stored, cloud: stored.cloud ?? { mode: stored.plan === 'cloud' ? 'full' : 'none', readOnlyUntil: null, usage: null } }
}

function storeTokens(pair: TokenPair): void {
  access = { token: pair.accessToken, expiresAt: Date.now() + (pair.expiresIn - 30) * 1000 }
  refreshToken = pair.refreshToken
  // Sem o cofre do Windows, a sessão vale só até fechar o app: melhor entrar de novo que guardar em claro.
  setRaw(REFRESH_KEY, safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(pair.refreshToken).toString('base64') : '')
}

function clearLocal(): void {
  account = null
  access = null
  refreshToken = null
  createdNow = false
  setRaw(ACCOUNT_KEY, '')
  setRaw(REFRESH_KEY, '')
}

export function initAccount(onChange: (state: AccountState) => void): void {
  notify = onChange
  // A assinatura muda no site: ao voltar para o app, confere o plano (no máximo a cada poucos minutos).
  app.on('browser-window-focus', () => {
    if (account && Date.now() - lastRefresh > REFRESH_EVERY) void refreshAccount()
  })
  const stored = getRaw(ACCOUNT_KEY)
  const secret = getRaw(REFRESH_KEY)
  if (!stored) return
  try {
    if (!secret) throw new Error('sem sessão guardada')
    refreshToken = safeStorage.decryptString(Buffer.from(secret, 'base64'))
    account = fromStore(stored)
  } catch {
    // Perfil copiado de outro computador: o cofre não abre, e é só entrar de novo.
    clearLocal()
    changed()
    return
  }
  void refreshAccount()
}

const REFRESH_EVERY = 3 * 60_000
let lastRefresh = 0

/** Atualiza plano, uso da nuvem e e-mail em segundo plano. Sem internet, fica o que já se sabia. */
export async function refreshAccount(): Promise<void> {
  lastRefresh = Date.now()
  const token = await accessToken()
  if (!token) return
  try {
    const me = await request<ServerAccount>('GET', '/v1/me', { token })
    if (!account || me?.id !== account.id) return
    adoptServerTerms(me)
    account = toInfo(me)
    setRaw(ACCOUNT_KEY, JSON.stringify(account))
    changed()
  } catch {
    /* tenta na próxima abertura */
  }
}

/** Token de acesso válido, renovando se preciso. Null sem conta ou sem internet. */
export async function accessToken(): Promise<string | null> {
  if (!refreshToken) return null
  if (access && access.expiresAt > Date.now()) return access.token
  // O token de renovação é de uso único: dois pedidos ao mesmo tempo derrubariam a sessão.
  refreshing ??= renew().finally(() => (refreshing = null))
  return refreshing
}

async function renew(): Promise<string | null> {
  const current = refreshToken
  if (!current) return null
  try {
    const pair = await request<TokenPair>('POST', '/v1/auth/refresh', { body: { refreshToken: current, device: device() } })
    if (refreshToken !== current) return null // saiu da conta enquanto esperava
    storeTokens(pair)
    return pair.accessToken
  } catch (err) {
    if (err instanceof ApiError && err.status === 401 && refreshToken === current) {
      clearLocal()
      changed()
    }
    return null
  }
}

const device = (): { deviceId: string; platform: 'windows'; appVersion: string } => ({
  deviceId: deviceId(),
  platform: 'windows',
  appVersion: app.getVersion()
})

// ---------- Entrar ----------

export async function signIn(provider: SignInProvider): Promise<SignInResult> {
  if (!apiAvailable() || !accountState().providers.includes(provider)) return { ok: false, reason: 'unavailable' }
  pending?.cancel()

  const verifier = randomBytes(48).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  const state = randomBytes(24).toString('base64url')
  const loopback = await listen(state)
  const mine = { provider, cancel: loopback.cancel }
  pending = mine
  changed()

  try {
    if (provider === 'google') {
      const url = new URL(GOOGLE_AUTH_URL)
      url.search = new URLSearchParams({
        client_id: GOOGLE_CLIENT_ID,
        redirect_uri: loopback.redirectUri,
        response_type: 'code',
        scope: 'openid email',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        state,
        prompt: 'select_account'
      }).toString()
      await openInBrowser(url.toString())
    } else {
      await openInBrowser(await appleAuthorizeUrl(loopback.port, challenge, state))
    }

    const outcome = await loopback.result
    if ('error' in outcome) return { ok: false, reason: outcome.error }

    const body = { code: outcome.code, codeVerifier: verifier, device: device() }
    const session =
      provider === 'google'
        ? await request<ServerSignIn>('POST', '/v1/auth/google/desktop', { body: { ...body, redirectUri: loopback.redirectUri } })
        : await request<ServerSignIn>('POST', '/v1/auth/handoff', { body })
    // Cancelou enquanto o servidor respondia: a sessão recém-aberta é encerrada, não usada.
    if (pending !== mine) {
      void request('POST', '/v1/auth/logout', { body: { refreshToken: session.refreshToken } }).catch(() => {})
      return { ok: false, reason: 'cancelled' }
    }
    storeTokens(session)
    adoptServerTerms(session.account)
    account = toInfo(session.account)
    createdNow = session.newAccount
    setRaw(ACCOUNT_KEY, JSON.stringify(account))
    return { ok: true, newAccount: session.newAccount }
  } catch (err) {
    console.error('[conta] a entrada falhou:', err instanceof ApiError ? `${err.status} ${err.code}` : 'erro inesperado')
    if (err instanceof ApiError && err.status === 0) return { ok: false, reason: 'network' }
    if (err instanceof ApiError && err.code.endsWith('NOT_CONFIGURED')) return { ok: false, reason: 'unavailable' }
    return { ok: false, reason: 'failed' }
  } finally {
    loopback.close()
    if (pending === mine) pending = null
    changed()
  }
}

export function cancelSignIn(): void {
  const current = pending
  pending = null
  current?.cancel()
  changed()
}

async function openInBrowser(url: string): Promise<void> {
  // O endereço da Apple vem do servidor: só um link da web pode ser aberto.
  if (!/^https:\/\//.test(url) && !(!app.isPackaged && /^http:\/\/127\.0\.0\.1:/.test(url))) throw new Error('Endereço de entrada inválido')
  await shell.openExternal(url)
}

/** A API abre o fluxo da Apple e devolve o endereço num redirecionamento; pedir aqui deixa o erro no app. */
async function appleAuthorizeUrl(port: number, challenge: string, state: string): Promise<string> {
  const query = new URLSearchParams({ return: 'loopback', port: String(port), challenge, state })
  let res: Response
  try {
    res = await fetch(`${apiUrl('/v1/auth/apple/start')}?${query}`, { redirect: 'manual', signal: AbortSignal.timeout(15_000) })
  } catch {
    throw new ApiError(0, 'NETWORK')
  }
  const location = res.headers.get('location')
  if (location) return location
  const json = (await res.json().catch(() => null)) as { error?: { code?: string } } | null
  throw new ApiError(res.status, json?.error?.code ?? 'UNKNOWN')
}

type LoopbackResult = { code: string } | { error: 'cancelled' | 'failed' }

interface Loopback {
  port: number
  redirectUri: string
  result: Promise<LoopbackResult>
  cancel: () => void
  close: () => void
}

/** Servidor de uma visita só, em 127.0.0.1, que recebe a volta do navegador. */
async function listen(state: string): Promise<Loopback> {
  let settle: (r: LoopbackResult) => void = () => {}
  const result = new Promise<LoopbackResult>((resolve) => (settle = resolve))
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    // Só vale a volta com o `state` desta entrada: qualquer outra visita é ignorada.
    if (url.pathname !== '/callback' || url.searchParams.get('state') !== state) {
      res.writeHead(404, { connection: 'close' }).end()
      return
    }
    const code = url.searchParams.get('code')
    const error = url.searchParams.get('error')
    res
      .writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
        'cache-control': 'no-store',
        connection: 'close'
      })
      .end(browserPage(!!code))
    settle(code ? { code } : { error: error === 'access_denied' || error === 'cancelled' ? 'cancelled' : 'failed' })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const { port } = server.address() as AddressInfo
  const timeout = setTimeout(() => settle({ error: 'cancelled' }), SIGN_IN_TIMEOUT)
  return {
    port,
    redirectUri: `http://127.0.0.1:${port}/callback`,
    result,
    cancel: () => settle({ error: 'cancelled' }),
    close: () => {
      clearTimeout(timeout)
      server.close()
    }
  }
}

function browserPage(ok: boolean): string {
  const title = t(ok ? 'signin.browser.doneTitle' : 'signin.browser.failedTitle')
  const body = t(ok ? 'signin.browser.doneBody' : 'signin.browser.failedBody')
  const style =
    'body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f6eee3;color:#161513;font:18px/1.5 Georgia,serif;text-align:center}' +
    'h1{font-size:32px;margin:0 0 8px}p{margin:0;color:#5c564e}' +
    '@media(prefers-color-scheme:dark){body{background:#14221b;color:#f6eee3}p{color:#c9c0b2}}'
  return `<!doctype html><meta charset="utf-8"><title>Pinha Book</title><style>${style}</style><main><h1>${title}</h1><p>${body}</p></main>`
}

// ---------- Termos, sair e excluir ----------

export function acceptTerms(): AccountState {
  if (account) {
    saveAcceptance(account.id, { version: TERMS_VERSION, acceptedAt: Date.now() })
    createdNow = false
    changed()
  }
  return accountState()
}

/** Não aceitou: sai da conta. Se ela nasceu agora, é apagada, porque ninguém aceitou mantê-la. */
export async function declineTerms(): Promise<void> {
  if (createdNow) {
    try {
      return await deleteAccount()
    } catch {
      /* sem internet: ao menos sai */
    }
  }
  await signOut()
}

export async function signOut(): Promise<void> {
  const token = refreshToken
  clearLocal()
  changed()
  if (token) await request('POST', '/v1/auth/logout', { body: { refreshToken: token } }).catch(() => {})
}

export async function deleteAccount(): Promise<void> {
  const token = await accessToken()
  if (!token) throw new Error(t('account.delete.failed'))
  try {
    await request('DELETE', '/v1/me', { token, body: { confirm: 'DELETE_MY_ACCOUNT' } })
  } catch {
    throw new Error(t('account.delete.failed'))
  }
  clearLocal()
  changed()
}

/** Tudo o que o servidor tem sobre a pessoa, em JSON. */
export async function exportAccountData(): Promise<string> {
  const token = await accessToken()
  if (!token) throw new Error(t('privacy.export.failed'))
  try {
    return JSON.stringify(await request('GET', '/v1/me/export', { token }), null, 2)
  } catch {
    throw new Error(t('privacy.export.failed'))
  }
}
