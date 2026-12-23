import { randomUUID } from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import { Storage } from 'expo-sqlite/kv-store'
import { useSyncExternalStore } from 'react'
import { Platform } from 'react-native'
import { GoogleSignIn } from '../../modules/google-sign-in'
import { ApiError, apiAvailable, device, request } from './api'
import type { CloudMode, CloudUsage } from './cloudEngine'
import { TERMS_VERSION } from './telemetryEvents'

// Conta do Pinha Book: mesmo estado e mesmas regras do desktop
// (src/main/services/account.ts). O token de renovação fica no cofre do aparelho
// (Keychain/Keystore); o de acesso vive só na memória.

const ACCOUNT_KEY = 'account'
const TERMS_KEY = 'terms_acceptance'
const NEW_ACCOUNT_KEY = 'account_created_now'
const REFRESH_KEY = 'account_refresh'

export type SignInProvider = 'google' | 'apple'

export interface AccountInfo {
  id: string
  /** A Apple pode esconder o e-mail. */
  email: string | null
  providers: SignInProvider[]
  createdAt: number
  plan: 'free' | 'cloud'
  /** A Pinha Cloud: `read_only` é a assinatura que acabou, com os livros ainda para baixar. */
  cloud: { mode: CloudMode; readOnlyUntil: number | null; usage: CloudUsage | null }
}

export interface AccountState {
  account: AccountInfo | null
  /** Com conta e sem aceite, o app mostra só a tela dos termos. */
  termsAccepted: boolean
}

interface ServerAccount {
  id: string
  email: string | null
  providers: SignInProvider[]
  createdAt: string
  /** Última versão dos termos aceita nesta conta, em qualquer aparelho. */
  termsVersion?: string | null
  cloud?: { mode: CloudMode; readOnlyUntil?: string | null }
  /** Só em `GET /v1/me`. */
  usage?: CloudUsage
}
interface TokenPair {
  accessToken: string
  refreshToken: string
  expiresIn: number
}
/** Resposta de `POST /v1/auth/google`, `/v1/auth/apple` e `/v1/auth/handoff`. */
export type ServerSession = TokenPair & { account: ServerAccount; newAccount: boolean }

export type SignInResult = { ok: true } | { ok: false; reason: 'cancelled' | 'network' | 'unavailable' | 'failed' }

let refreshToken: string | null = null
let access: { token: string; expiresAt: number } | null = null
let refreshing: Promise<string | null> | null = null

// ---------- Estado ----------

function readJson<T>(key: string): T | null {
  try {
    return JSON.parse(Storage.getItemSync(key) || 'null') as T | null
  } catch {
    return null
  }
}

/** `synced`: o servidor já sabe deste aceite. */
type Acceptances = Record<string, { version: string; acceptedAt: number; synced: boolean }>
const readAcceptances = (): Acceptances => readJson<Acceptances>(TERMS_KEY) ?? {}

function writeAcceptance(accountId: string, version: string, synced: boolean): void {
  Storage.setItemSync(TERMS_KEY, JSON.stringify({ ...readAcceptances(), [accountId]: { version, acceptedAt: Date.now(), synced } }))
}

/** O aceite é da conta: feito em outro aparelho, vale aqui. As versões são datas AAAA-MM-DD. */
function applyServerTerms(a: ServerAccount): void {
  if (a.termsVersion && a.termsVersion >= TERMS_VERSION) writeAcceptance(a.id, TERMS_VERSION, true)
}

function buildState(account: AccountInfo | null): AccountState {
  return { account, termsAccepted: !!account && readAcceptances()[account.id]?.version === TERMS_VERSION }
}

/** Conta guardada por uma versão anterior do app, sem os dados da nuvem: vale o plano até a próxima resposta. */
function storedAccount(): AccountInfo | null {
  const a = readJson<AccountInfo>(ACCOUNT_KEY)
  if (!a || a.cloud) return a
  return { ...a, cloud: { mode: a.plan === 'cloud' ? 'full' : 'none', readOnlyUntil: null, usage: null } }
}

let state = buildState(storedAccount())
const listeners = new Set<() => void>()

export const accountState = (): AccountState => state

export function onAccountChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const useAccount = (): AccountState => useSyncExternalStore(onAccountChange, accountState)

function setAccount(account: AccountInfo | null): void {
  Storage.setItemSync(ACCOUNT_KEY, JSON.stringify(account))
  state = buildState(account)
  for (const l of listeners) l()
}

function toInfo(a: ServerAccount): AccountInfo {
  return {
    id: a.id,
    email: a.email,
    providers: a.providers,
    createdAt: Date.parse(a.createdAt) || Date.now(),
    plan: a.cloud?.mode === 'full' ? 'cloud' : 'free',
    cloud: {
      mode: a.cloud?.mode ?? 'none',
      readOnlyUntil: a.cloud?.readOnlyUntil ? Date.parse(a.cloud.readOnlyUntil) : null,
      usage: a.usage ?? null,
    },
  }
}

/** Escrita síncrona: sair logo depois de renovar nunca deixa um token velho no cofre. */
function storeSecret(value: string): void {
  try {
    SecureStore.setItem(REFRESH_KEY, value, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY })
  } catch {
    // Sem cofre, a sessão vale só até fechar o app: melhor entrar de novo que guardar em claro.
  }
}

function storeTokens(pair: TokenPair): void {
  access = { token: pair.accessToken, expiresAt: Date.now() + (pair.expiresIn - 30) * 1000 }
  refreshToken = pair.refreshToken
  storeSecret(pair.refreshToken)
}

function clearLocal(): void {
  access = null
  refreshToken = null
  storeSecret('')
  Storage.removeItemSync(NEW_ACCOUNT_KEY)
  setAccount(null)
  void GoogleSignIn?.signOut().catch(() => {})
  // Import tardio: clubNotices lê a sessão daqui, e o ciclo de módulos quebraria a abertura.
  void import('./clubNotices').then(m => m.forgetLocally()).catch(() => {})
}

/** Ao abrir o app: recupera a sessão do cofre. Sem ela (outro aparelho, backup), é só entrar de novo. */
export function initAccount(): void {
  if (!state.account || refreshToken) return
  try {
    refreshToken = SecureStore.getItem(REFRESH_KEY) || null
  } catch {
    refreshToken = null
  }
  if (refreshToken) void refreshAccount()
  else clearLocal()
}

/**
 * Para as tarefas em segundo plano: recupera a sessão do cofre sem nunca sair da conta. O token de
 * renovação é de uso único e o cofre só abre com o aparelho desbloqueado (no iPhone): se não dá
 * para ler e gravar de novo agora, o token novo se perderia. Então não faz nada e devolve false.
 */
export function resumeSessionQuietly(): boolean {
  if (!state.account || !state.termsAccepted) return false
  if (refreshToken) return true
  try {
    const stored = SecureStore.getItem(REFRESH_KEY)
    if (!stored) return false
    SecureStore.setItem(REFRESH_KEY, stored, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY })
    refreshToken = stored
    return true
  } catch {
    return false
  }
}

let lastRefresh = 0

/**
 * Atualiza plano, e-mail e espaço da nuvem em segundo plano. Sem internet, fica o que já se sabia.
 * `maxAgeMs`: não pergunta de novo se a última resposta é mais nova que isso.
 */
export async function refreshAccount(maxAgeMs = 0): Promise<void> {
  if (Date.now() - lastRefresh < maxAgeMs) return
  const token = await accessToken()
  if (!token) return
  lastRefresh = Date.now()
  try {
    const me = await request<ServerAccount>('GET', '/v1/me', { token })
    if (!me || me.id !== state.account?.id) return
    applyServerTerms(me)
    setAccount(toInfo(me))
  } catch {
    // tenta na próxima abertura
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
    if (err instanceof ApiError && err.status === 401 && refreshToken === current) clearLocal()
    return null
  }
}

// ---------- Entrar ----------

/** A credencial web do Google: o servidor só aceita tokens emitidos para ela. É pública. */
const GOOGLE_WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? ''

/** A Apple só aparece no iPhone e no iPad, onde a App Store a exige junto do Google. */
export const signInProviders: readonly SignInProvider[] = Platform.OS === 'ios' ? ['apple', 'google'] : ['google']

/**
 * Entrar com o Google no Android. No iOS faltam os SDKs dos dois provedores; quando
 * chegarem, o token vai para `/v1/auth/google` ou `/v1/auth/apple`, e daí em diante
 * (sessão, termos, perfil) é tudo igual.
 */
export async function signIn(provider: SignInProvider): Promise<SignInResult> {
  if (provider !== 'google' || !GoogleSignIn || !GOOGLE_WEB_CLIENT_ID || !apiAvailable()) return { ok: false, reason: 'unavailable' }
  // O servidor recusa o token se o nonce não for o deste pedido.
  const nonce = randomUUID()
  let idToken: string
  try {
    idToken = await GoogleSignIn.signIn(GOOGLE_WEB_CLIENT_ID, nonce)
  } catch (err) {
    if ((err as { code?: string }).code === 'CANCELLED') return { ok: false, reason: 'cancelled' }
    if (__DEV__) console.warn(err)
    return { ok: false, reason: 'failed' }
  }
  try {
    openSession(await request<ServerSession>('POST', '/v1/auth/google', { body: { idToken, nonce, device: device() } }), 'google')
    return { ok: true }
  } catch (err) {
    return { ok: false, reason: err instanceof ApiError && err.status === 0 ? 'network' : 'failed' }
  }
}

/** A entrada que ainda não foi medida: só é contada depois do aceite dos termos. */
let entry: { method: SignInProvider; newAccount: boolean } | null = null
export function takeEntry(): typeof entry {
  const e = entry
  entry = null
  return e
}

/** Abre a sessão com a resposta do servidor. Sem aceite, o app vai para a tela dos termos. */
export function openSession(session: ServerSession, method: SignInProvider): void {
  storeTokens(session)
  entry = { method, newAccount: session.newAccount }
  if (session.newAccount) Storage.setItemSync(NEW_ACCOUNT_KEY, session.account.id)
  else Storage.removeItemSync(NEW_ACCOUNT_KEY)
  applyServerTerms(session.account)
  setAccount(toInfo(session.account))
}

// ---------- Termos, sair e excluir ----------

export function acceptTerms(): void {
  const { account } = state
  if (!account) return
  writeAcceptance(account.id, TERMS_VERSION, false)
  Storage.removeItemSync(NEW_ACCOUNT_KEY)
  setAccount(account)
}

/** Registra o aceite na conta. Vem antes de qualquer envio: sem ele, o servidor não conhece a resposta. */
export function syncTerms(token: string): Promise<void> {
  // A sincronização e os dados compartilhados pedem ao mesmo tempo: um envio basta.
  sendingTerms ??= sendTerms(token).finally(() => (sendingTerms = null))
  return sendingTerms
}
let sendingTerms: Promise<void> | null = null

async function sendTerms(token: string): Promise<void> {
  const id = state.account?.id
  if (!id || !state.termsAccepted || readAcceptances()[id]?.synced) return
  await request('POST', '/v1/me/terms', { token, body: { version: TERMS_VERSION } })
  writeAcceptance(id, TERMS_VERSION, true)
}

/**
 * Não aceitou: sai da conta. Se ela nasceu nesta entrada, é apagada, porque ninguém aceitou
 * mantê-la. Pelo navegador da Apple `newAccount` vem sempre falso, e aí a conta só fecha:
 * na dúvida, nunca apagar uma conta que já podia existir.
 */
export async function declineTerms(): Promise<void> {
  if (state.account && Storage.getItemSync(NEW_ACCOUNT_KEY) === state.account.id) {
    try {
      return await deleteAccount()
    } catch {
      // sem internet: ao menos sai
    }
  }
  await signOut()
}

export async function signOut(): Promise<void> {
  const token = refreshToken
  clearLocal()
  if (token) await request('POST', '/v1/auth/logout', { body: { refreshToken: token } }).catch(() => {})
}

async function requireToken(): Promise<string> {
  const token = await accessToken()
  if (!token) throw new ApiError(0, 'NETWORK')
  return token
}

export async function deleteAccount(): Promise<void> {
  await request('DELETE', '/v1/me', { token: await requireToken(), body: { confirm: 'DELETE_MY_ACCOUNT' } })
  clearLocal()
}

/** Tudo o que o servidor tem sobre a pessoa, em JSON. */
export async function exportAccountData(): Promise<string> {
  return JSON.stringify(await request('GET', '/v1/me/export', { token: await requireToken() }), null, 2)
}
