/**
 * A conversa com a API. Esta pasta é o único lugar que faz `fetch`.
 *
 * A sessão mora num cookie que este código **não consegue ler**. O que fica na
 * memória é um access token de 15 minutos, pedido de novo quando vence.
 */

const API: string = import.meta.env?.VITE_API_URL ?? 'http://127.0.0.1:3341'

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  /** A frase que pode ir para a tela. */
  readonly userMessage: string

  constructor(status: number, code: string, userMessage: string) {
    super(`${code}: ${userMessage}`)
    this.status = status
    this.code = code
    this.userMessage = userMessage
  }
}

export const messageOf = (e: unknown) =>
  e instanceof ApiError ? e.userMessage : 'Não conseguimos falar com o servidor. Confira a conexão e tente de novo.'

let accessToken: string | null = null
let renewing: Promise<void> | null = null

async function request<T>(method: string, path: string, body?: unknown, withCookie = false): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    method,
    // O cookie só vai para as rotas da sessão. As outras usam o token.
    credentials: withCookie ? 'include' : 'omit',
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(accessToken && !withCookie ? { authorization: `Bearer ${accessToken}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  if (response.status === 204) return undefined as T
  const json = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new ApiError(
      response.status,
      json?.error?.code ?? 'UNKNOWN',
      json?.error?.userMessage ?? 'Algo não saiu como esperado. Tente de novo.',
    )
  }
  return json.data as T
}

/** Troca o cookie por um token novo. Pedidos ao mesmo tempo esperam a mesma troca. */
function renew(): Promise<void> {
  renewing ??= request<{ accessToken: string }>('POST', '/v1/web/session', undefined, true)
    .then((r) => {
      accessToken = r.accessToken
    })
    .finally(() => {
      renewing = null
    })
  return renewing
}

/** Chamada autenticada. Token vencido é trocado uma vez, sem a pessoa perceber. */
export async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (!accessToken) await renew()
  try {
    return await request<T>(method, path, body)
  } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 401) throw e
    accessToken = null
    await renew()
    return request<T>(method, path, body)
  }
}

export const callPublic = <T>(method: string, path: string): Promise<T> => request<T>(method, path)

// ------------------------------------------------------------------- sessão

export type Account = { id: string; email: string | null; createdAt: string }

/** Identifica este navegador na lista de aparelhos. Não é segredo. */
function deviceId(): string {
  const KEY = 'pinha.device'
  try {
    const saved = localStorage.getItem(KEY)
    if (saved) return saved
    const fresh = `web-${crypto.randomUUID()}`
    localStorage.setItem(KEY, fresh)
    return fresh
  } catch {
    return `web-${crypto.randomUUID()}`
  }
}

async function openSession(path: string, body: Record<string, string>): Promise<Account> {
  const r = await request<{ accessToken: string; account: Account }>('POST', path, { ...body, deviceId: deviceId() }, true)
  accessToken = r.accessToken
  return r.account
}

/**
 * O `nonce` que o botão do Google põe dentro do `id_token`. A API sorteia, guarda
 * e o prende a este navegador num cookie que a página não lê. Vale uma entrada só:
 * depois de cada tentativa, peça outro.
 */
export const signInNonce = () => request<{ nonce: string }>('POST', '/v1/web/sign-in/nonce', undefined, true).then((r) => r.nonce)
export const signInWithGoogle = (idToken: string) => openSession('/v1/web/sign-in', { idToken })
/** Só na máquina de quem desenvolve: a API responde 404 sem `WEB_DEV_LOGIN`. */
export const signInForDevelopment = (email: string) => openSession('/v1/web/sign-in/dev', { email })

export async function signOut(): Promise<void> {
  accessToken = null
  await request('POST', '/v1/web/sign-out', undefined, true)
}

/** Quem está entrado. Null: ninguém, e isso não é erro. */
export async function currentAccount(): Promise<Account | null> {
  try {
    return await call<Account>('GET', '/v1/me')
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return null
    throw e
  }
}

// ----------------------------------------------------------------- aparelhos

export type Device = { id: string; platform: string | null; appVersion: string | null; lastUsedAt: string; current: boolean }

export const listDevices = () => call<Device[]>('GET', '/v1/me/devices')
export const removeDevice = (id: string) => call<void>('DELETE', `/v1/me/devices/${encodeURIComponent(id)}`)

export async function signOutEverywhere(): Promise<void> {
  await call('POST', '/v1/auth/logout-all', {})
  await signOut().catch(() => undefined)
}

// --------------------------------------------------------------------- dados

export async function downloadMyData(): Promise<void> {
  const data = await call<unknown>('GET', '/v1/me/export')
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = 'pinha-book-meus-dados.json'
  a.click()
  URL.revokeObjectURL(url)
}

export async function deleteMyAccount(): Promise<void> {
  await call('DELETE', '/v1/me', { confirm: 'DELETE_MY_ACCOUNT' })
  accessToken = null
  await signOut().catch(() => undefined)
}
