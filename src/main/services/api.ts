import { app } from 'electron'

/**
 * Endereço da API e cliente do Google. Entram no build por `.env` (ver `.env.example`).
 * Fora do app instalado, variáveis de ambiente trocam o endereço para desenvolvimento e testes.
 */
const override = (name: string): string | undefined => (app.isPackaged ? undefined : process.env[name])

export const GOOGLE_CLIENT_ID = override('PINHA_GOOGLE_CLIENT_ID') ?? import.meta.env.MAIN_VITE_GOOGLE_CLIENT_ID ?? ''
export const GOOGLE_AUTH_URL = override('PINHA_GOOGLE_AUTH_URL') ?? 'https://accounts.google.com/o/oauth2/v2/auth'
/** A entrada com a Apple só aparece quando a conta da Apple existir e o servidor tiver as chaves dela. */
export const APPLE_SIGN_IN = (override('PINHA_APPLE_SIGN_IN') ?? import.meta.env.MAIN_VITE_APPLE_SIGN_IN) === 'on'
const API_URL = (override('PINHA_API_URL') ?? import.meta.env.MAIN_VITE_API_URL ?? '').replace(/\/$/, '')

/** No app instalado, a conversa com o servidor é sempre cifrada. */
export const apiAvailable = (): boolean => (app.isPackaged ? API_URL.startsWith('https://') : !!API_URL)
export const apiUrl = (path: string): string => `${API_URL}${path}`

/** A página de planos do site, aberta no navegador (no Windows pode haver link para a assinatura). */
export const PLANS_URL = override('PINHA_PLANS_URL') ?? import.meta.env.MAIN_VITE_PLANS_URL ?? 'https://pinha.studioaraucaria.com/planos/'

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  /** O que o servidor manda junto do erro (por exemplo, quantos bytes do envio já chegaram). */
  readonly meta?: Record<string, unknown>
  constructor(status: number, code: string, meta?: Record<string, unknown>) {
    super(code)
    this.status = status
    this.code = code
    this.meta = meta
  }
}

/** Chama a API. Sem rede ou sem resposta, o erro tem `status` 0. */
export async function request<T>(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  options: { body?: unknown; token?: string; timeout?: number } = {}
): Promise<T> {
  if (!apiAvailable()) throw new ApiError(0, 'API_NOT_CONFIGURED')
  let res: Response
  try {
    res = await fetch(apiUrl(path), {
      method,
      headers: {
        ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(options.token ? { authorization: `Bearer ${options.token}` } : {})
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: AbortSignal.timeout(options.timeout ?? 15_000)
    })
  } catch {
    throw new ApiError(0, 'NETWORK')
  }
  return unwrap<T>(res)
}

async function unwrap<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T
  const json = (await res.json().catch(() => null)) as { data?: T; error?: { code?: string }; meta?: Record<string, unknown> } | null
  if (!res.ok) throw new ApiError(res.status, json?.error?.code ?? 'UNKNOWN', json?.meta)
  return json?.data as T
}

/** Manda bytes crus (uma parte do envio de um livro). */
export async function putBytes<T>(path: string, bytes: Uint8Array, token: string, timeout = 120_000): Promise<T> {
  if (!apiAvailable()) throw new ApiError(0, 'API_NOT_CONFIGURED')
  let res: Response
  try {
    res = await fetch(apiUrl(path), {
      method: 'PUT',
      headers: { 'content-type': 'application/octet-stream', authorization: `Bearer ${token}` },
      body: bytes,
      signal: AbortSignal.timeout(timeout)
    })
  } catch {
    throw new ApiError(0, 'NETWORK')
  }
  return unwrap<T>(res)
}
