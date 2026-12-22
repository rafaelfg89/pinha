import Constants from 'expo-constants'
import { randomUUID } from 'expo-crypto'
import { Storage } from 'expo-sqlite/kv-store'
import { Platform } from 'react-native'

// Conversa com o servidor do Pinha Book (contrato em api/README.md). O endereço
// entra no pacote por EXPO_PUBLIC_API_URL (ver .env.example). Sem ele, a entrada
// ainda não abriu e o app inteiro funciona sem conta.
const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/$/, '')
const TIMEOUT = 15_000

/** No app publicado, a conversa com o servidor é sempre cifrada. */
export const apiAvailable = (): boolean => (__DEV__ ? !!API_URL : API_URL.startsWith('https://'))
export const apiUrl = (path: string): string => `${API_URL}${path}`

export const appVersion = (): string => Constants.expoConfig?.version ?? '0.1.0'
export const platform = Platform.OS

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  /** Detalhes que o servidor manda junto (ex.: `receivedBytes` de um envio fora de ordem). */
  readonly meta?: Record<string, unknown>
  constructor(status: number, code: string, meta?: Record<string, unknown>) {
    super(code)
    this.status = status
    this.code = code
    this.meta = meta
  }
}

/** Identificador deste aparelho para as sessões da conta; nasce na primeira entrada. */
export function device(): { deviceId: string; platform: string; appVersion: string } {
  let deviceId = Storage.getItemSync('device_id')
  if (!deviceId) {
    deviceId = randomUUID()
    Storage.setItemSync('device_id', deviceId)
  }
  return { deviceId, platform, appVersion: appVersion() }
}

/** Chama a API. Sem rede ou sem resposta, o erro tem `status` 0. */
export async function request<T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, options: { body?: unknown; token?: string; timeout?: number } = {}): Promise<T> {
  if (!apiAvailable()) throw new ApiError(0, 'API_NOT_CONFIGURED')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeout ?? TIMEOUT)
  try {
    let res: Response
    try {
      res = await fetch(`${API_URL}${path}`, {
        method,
        headers: {
          ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
          ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
        },
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: controller.signal,
      })
    } catch {
      throw new ApiError(0, 'NETWORK')
    }
    if (res.status === 204) return undefined as T
    const json = (await res.json().catch(() => null)) as { data?: T; error?: { code?: string }; meta?: Record<string, unknown> } | null
    if (!res.ok) throw new ApiError(res.status, json?.error?.code ?? 'UNKNOWN', json?.meta)
    return json?.data as T
  } finally {
    clearTimeout(timer)
  }
}
