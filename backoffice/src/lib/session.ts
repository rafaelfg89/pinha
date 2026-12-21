/**
 * A sessão do backoffice, do lado do navegador. Copiada do Bardofolk.
 *
 * **Mora no `sessionStorage`**, que morre com a aba: fechar a aba encerra o
 * acesso. Contra XSS, guardar só na memória não protegeria nada (quem roda
 * script na página chama a API direto), e custaria a sessão a cada recarga.
 *
 * Esta pasta (`src/lib/`) é o único lugar que fala com a API.
 */

const API: string = import.meta.env?.VITE_API_URL ?? 'http://localhost:3340'
const KEY = 'pinha.backoffice'

export type AdminRole = 'admin' | 'analyst'
export type Admin = { id: string; name: string; email: string; role: AdminRole }

type Stored = { token: string; expiresAt: number }

function stored(): Stored | null {
  try {
    const raw = sessionStorage.getItem(KEY)
    if (!raw) return null
    const s = JSON.parse(raw) as Stored
    if (!s?.token || !(s.expiresAt > Date.now())) {
      sessionStorage.removeItem(KEY)
      return null
    }
    return s
  } catch {
    return null
  }
}

function store(token: string, seconds: number) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ token, expiresAt: Date.now() + seconds * 1000 }))
  } catch {
    /* aba anônima com storage bloqueado: a sessão vira de uma página só */
  }
}

const listeners = new Set<() => void>()

export function onSessionLost(f: () => void): () => void {
  listeners.add(f)
  return () => listeners.delete(f)
}

export function endSession() {
  const had = stored() !== null
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    /* nada a fazer */
  }
  if (had) for (const f of listeners) f()
}

export function hasSession(): boolean {
  return stored() !== null
}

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

export async function callApi<T>(path: string, options: RequestInit & { payload?: unknown } = {}): Promise<T> {
  const { payload, ...rest } = options
  const session = stored()
  const response = await fetch(`${API}${path}`, {
    ...rest,
    headers: {
      ...(payload !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(session ? { authorization: `Bearer ${session.token}` } : {}),
      ...rest.headers,
    },
    ...(payload !== undefined ? { body: JSON.stringify(payload) } : {}),
  })

  if (response.status === 204) return undefined as T
  const text = await response.text()
  const json = text ? JSON.parse(text) : {}

  if (!response.ok) {
    if (response.status === 401 || json?.error?.code === 'ADMIN_NOT_ALLOWED') endSession()
    throw new ApiError(response.status, json?.error?.code ?? 'UNKNOWN', json?.error?.userMessage ?? 'Algo deu errado. Tente de novo.')
  }
  return json.data as T
}

/** Baixa uma rota autenticada como arquivo (exportação de conta). */
export async function downloadJson(path: string, fileName: string): Promise<void> {
  const data = await callApi<unknown>(path)
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.click()
  URL.revokeObjectURL(url)
}

type SignInResponse = { token: string; expiresIn: number; admin: Admin }

export async function signInWithGoogle(idToken: string): Promise<Admin> {
  const r = await callApi<SignInResponse>('/v1/admin/auth/google', { method: 'POST', payload: { idToken } })
  store(r.token, r.expiresIn)
  return r.admin
}

/** Só em desenvolvimento local: a API recusa (404) se `ADMIN_DEV_LOGIN` não estiver ligado. */
export async function signInForDevelopment(email: string): Promise<Admin> {
  const r = await callApi<SignInResponse>('/v1/admin/auth/dev', { method: 'POST', payload: { email } })
  store(r.token, r.expiresIn)
  return r.admin
}

export async function me(): Promise<Admin> {
  return callApi<Admin>('/v1/admin/auth/me')
}
