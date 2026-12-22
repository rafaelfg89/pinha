import { randomUUID } from 'expo-crypto'
// API "legacy" do expo-file-system, como em library.ts: igual no Expo Go e no app final.
import * as FS from 'expo-file-system/legacy'
import * as Network from 'expo-network'
import { Storage } from 'expo-sqlite/kv-store'
import { useSyncExternalStore } from 'react'
import { AppState } from 'react-native'
import { FORMATS, type BookFormat } from '@/lib/formats'
import { accessToken, accountState, onAccountChange, refreshAccount } from './account'
import { ApiError, apiUrl, request } from './api'
import {
  downloadUrl,
  isMd5,
  listCloudFiles,
  pendingUploads,
  removeCloudFile,
  uploadQueue,
  type CloudFile,
  type CloudMode,
  type CloudProblem,
  type CloudTransport,
  type CloudUsage,
  type UploadCandidate,
} from './cloudEngine'
import { getDb } from './db'
import { attachFile, booksDir, listBooksElsewhere, setKeepOffCloud, type Book } from './library'
import { notify } from './live'
import { settings } from './settings'

// A Pinha Cloud no celular (Figma "Pinha Cloud nos apps" › Celular). Regras no motor
// (cloudEngine.ts, igual no desktop): aqui só o que é do aparelho — ler os bytes do livro, saber se
// está no Wi-Fi, guardar o que já se sabe da nuvem e avisar a tela.
//
// Com a assinatura, cada livro sobe sozinho, só no Wi-Fi (a menos que a pessoa libere os dados
// móveis em Ajustes). O que está na nuvem e não neste aparelho aparece na estante e baixa ao abrir.
// Com o app aberto, a volta é a de `initCloud`. Fechado ou em segundo plano, o sistema chama de vez
// em quando a tarefa de cloudBackground.ts, que faz a mesma volta dentro do tempo que ele dá.

const TICK = 30_000
const EVERY = 5 * 60_000

export interface CloudView {
  mode: CloudMode
  readOnlyUntil: number | null
  usage: CloudUsage | null
  /** Os livros da nuvem, pelo MD5. */
  files: Record<string, CloudFile>
  /** Envio em andamento: quantos já foram de quantos. */
  sending: { done: number; total: number } | null
  /** Downloads em andamento: id do livro → 0 a 1. */
  downloads: Record<string, number>
  /** A nuvem encheu: os livros novos ficam só aqui até abrir espaço. */
  full: boolean
}

/** O que a tela avisa (Figma N06 e N07). Cada um aparece uma vez. */
export type CloudNotice = { kind: 'protected'; title: string } | { kind: 'full' }

const filesKey = (account: string) => `cloud_files:${account}`
const skippedKey = (account: string) => `cloud_skipped:${account}`
const fullKey = (account: string) => `cloud_full:${account}`

function readJson<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(Storage.getItemSync(key) || 'null') as T | null) ?? fallback
  } catch {
    return fallback
  }
}
const writeJson = (key: string, value: unknown) => Storage.setItemSync(key, JSON.stringify(value))

// ---------- Estado para a tela ----------

const listeners = new Set<() => void>()
const noticeListeners = new Set<(n: CloudNotice) => void>()
let view: CloudView = emptyView()

function emptyView(): CloudView {
  const account = accountState().account
  if (!account) return { mode: 'none', readOnlyUntil: null, usage: null, files: {}, sending: null, downloads: {}, full: false }
  const files = Object.fromEntries(readJson<CloudFile[]>(filesKey(account.id), []).map(f => [f.md5, f]))
  return {
    mode: account.cloud.mode,
    readOnlyUntil: account.cloud.readOnlyUntil,
    usage: account.cloud.usage,
    files,
    sending: null,
    downloads: {},
    full: Storage.getItemSync(fullKey(account.id)) === '1',
  }
}

function update(patch: Partial<CloudView>): void {
  view = { ...view, ...patch }
  for (const l of listeners) l()
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}
export const cloudView = (): CloudView => view
export const useCloud = (): CloudView => useSyncExternalStore(subscribe, cloudView)

export function onCloudNotice(listener: (n: CloudNotice) => void): () => void {
  noticeListeners.add(listener)
  return () => {
    noticeListeners.delete(listener)
  }
}
const announce = (n: CloudNotice) => noticeListeners.forEach(l => l(n))

/** Livros de outro aparelho que estão na nuvem e que este app abre: aparecem na estante. */
export function booksInCloudOnly(files: Record<string, CloudFile>): Book[] {
  return listBooksElsewhere().filter(b => files[b.fingerprint] && FORMATS.some(f => f.format === files[b.fingerprint]!.format))
}

// ---------- Rede ----------

/** Wi-Fi ou cabo: pode transferir sem gastar a franquia. */
let unmetered = false
async function readNetwork(): Promise<void> {
  try {
    const s = await Network.getNetworkStateAsync()
    unmetered = s.type === Network.NetworkStateType.WIFI || s.type === Network.NetworkStateType.ETHERNET
  } catch {
    unmetered = false
  }
}
const mayTransfer = () => unmetered || settings.cloudCellular()

// ---------- Conversa com a API ----------

async function freshToken(): Promise<string> {
  const token = await accessToken()
  if (!token) throw new ApiError(0, 'NETWORK')
  return token
}

/** Os bytes de uma parte vão de um arquivo temporário: o envio do expo-file-system lê do disco. */
async function sendPart(uploadId: string, offset: number, length: number, book: UploadCandidate): Promise<{ receivedBytes: number }> {
  const part = `${FS.cacheDirectory}parte-${randomUUID()}`
  try {
    const b64 = await FS.readAsStringAsync(book.ref, { encoding: FS.EncodingType.Base64, position: offset, length })
    await FS.writeAsStringAsync(part, b64, { encoding: FS.EncodingType.Base64 })
    let res: FS.FileSystemUploadResult
    try {
      res = await FS.uploadAsync(apiUrl(`/v1/uploads/${uploadId}?offset=${offset}`), part, {
        httpMethod: 'PUT',
        uploadType: FS.FileSystemUploadType.BINARY_CONTENT,
        sessionType: FS.FileSystemSessionType.FOREGROUND,
        headers: { authorization: `Bearer ${await freshToken()}`, 'content-type': 'application/octet-stream' },
      })
    } catch {
      throw new ApiError(0, 'NETWORK')
    }
    const json = JSON.parse(res.body || 'null') as { data?: { receivedBytes: number }; error?: { code?: string }; meta?: Record<string, unknown> } | null
    if (res.status >= 400) throw new ApiError(res.status, json?.error?.code ?? 'UNKNOWN', json?.meta)
    return { receivedBytes: json?.data?.receivedBytes ?? offset + length }
  } finally {
    await FS.deleteAsync(part, { idempotent: true }).catch(() => {})
  }
}

const transport: CloudTransport = {
  call: async (method, path, body) => request(method, path, { token: await freshToken(), body, timeout: 30_000 }),
  sendPart,
}

// ---------- O ciclo ----------

let running: Promise<void> | null = null
let lastRun = 0
let failures = 0

function currentAccount(): { id: string; mode: CloudMode } | null {
  const { account, termsAccepted } = accountState()
  return account && termsAccepted && account.cloud.mode !== 'none' ? { id: account.id, mode: account.cloud.mode } : null
}

function candidates(): UploadCandidate[] {
  return getDb()
    .getAllSync<{ fingerprint: string; size: number; format: string; title: string; file_uri: string }>(
      "SELECT fingerprint, size, format, title, file_uri FROM books WHERE deleted_at IS NULL AND file_uri <> '' AND keep_off_cloud = 0",
    )
    .filter(r => isMd5(r.fingerprint) && r.size > 0)
    .map(r => ({ md5: r.fingerprint, sizeBytes: r.size, format: r.format, title: r.title, ref: r.file_uri }))
}

function saveFiles(accountId: string, files: CloudFile[]): void {
  writeJson(filesKey(accountId), files)
  update({ files: Object.fromEntries(files.map(f => [f.md5, f])) })
}

function setFull(accountId: string, full: boolean): void {
  if (full) Storage.setItemSync(fullKey(accountId), '1')
  else Storage.removeItemSync(fullKey(accountId))
  update({ full })
}

export function cloudNow(): Promise<void> {
  running ??= cycle().finally(() => (running = null))
  return running
}

/**
 * A volta pedida pelo sistema com o app em segundo plano: as mesmas regras (conta, termos,
 * assinatura e Wi-Fi), mas só até `budgetMs` ou até `stopped()`. Entre uma parte e outra o envio
 * confere o relógio; o que não coube continua de onde parou na próxima vez.
 */
export function cloudInBackground(budgetMs: number, stopped: () => boolean = () => false): Promise<void> {
  // A volta do app aberto já está andando: ela mesma termina o serviço.
  if (running) return running
  const deadline = Date.now() + budgetMs
  running = cycle(() => Date.now() < deadline && !stopped()).finally(() => (running = null))
  return running
}

async function cycle(inTime: () => boolean = () => true): Promise<void> {
  const account = currentAccount()
  if (!account) return
  lastRun = Date.now()
  const active = () => {
    const now = currentAccount()
    return now?.id === account.id && now.mode === account.mode
  }
  try {
    const files = await listCloudFiles(transport)
    if (!active()) return
    saveFiles(account.id, files)
    failures = 0
    if (account.mode !== 'full') return

    await readNetwork()
    if (!mayTransfer() || !inTime()) return
    const skipped = readJson<Record<string, CloudProblem>>(skippedKey(account.id), {})
    const queue = pendingUploads(candidates(), new Set(files.map(f => f.md5)), skipped)
    // Nuvem cheia: só tenta de novo quando o espaço muda (um livro tirado, em outro aparelho também).
    if (!queue.length || (view.full && (view.usage?.usedBytes ?? 0) + queue[0]!.sizeBytes > (view.usage?.quotaBytes ?? 0))) return

    let done = 0
    update({ sending: { done, total: queue.length } })
    const result = await uploadQueue(transport, queue, {
      keepGoing: () => active() && mayTransfer() && inTime(),
      onStored: (_book, file) => {
        update({ files: { ...view.files, [file.md5]: file }, sending: { done: ++done, total: queue.length } })
        writeJson(filesKey(account.id), Object.values(view.files))
        if (view.full) setFull(account.id, false)
      },
      onSkipped: (book, problem) => {
        writeJson(skippedKey(account.id), { ...readJson(skippedKey(account.id), {}), [book.md5]: problem })
        update({ sending: { done: ++done, total: queue.length } })
        if (problem === 'protected') announce({ kind: 'protected', title: book.title })
      },
    })
    if (result === 'full' && !view.full) {
      setFull(account.id, true)
      announce({ kind: 'full' })
    }
    if (result === 'retry') failures++
    await refreshAccount()
  } catch (err) {
    // A nuvem nunca atrapalha a leitura: o que falta vai na próxima volta.
    failures++
    if (__DEV__) console.warn('[nuvem]', err)
  } finally {
    update({ sending: null })
  }
}

function tick(): void {
  const waited = Date.now() - lastRun
  if (failures && waited < Math.min(30 * 60_000, EVERY * 2 ** failures)) return
  if (waited >= EVERY) void cloudNow()
}

/** Um livro novo entrou na estante: sobe já, sem esperar a próxima volta. */
export function cloudBookAdded(): void {
  void cloudNow()
}

export function setCloudCellular(on: boolean): void {
  settings.setCloudCellular(on)
  if (on) void cloudNow()
}

// ---------- Baixar e tirar ----------

export type DownloadResult = 'done' | 'needs_wifi' | 'offline' | 'failed'

/**
 * Baixa o livro que está só na nuvem e o liga ao registro que veio de outro aparelho, com a
 * leitura que ele já tinha. `allowCellular`: a pessoa aceitou usar os dados móveis desta vez.
 */
export async function downloadBook(bookId: string, allowCellular = false): Promise<DownloadResult> {
  if (bookId in view.downloads) return 'failed'
  const row = getDb().getFirstSync<{ fingerprint: string; file_uri: string }>('SELECT fingerprint, file_uri FROM books WHERE id = ?', bookId)
  if (!row || row.file_uri || !isMd5(row.fingerprint)) return 'failed'
  await readNetwork()
  if (!allowCellular && !mayTransfer()) return 'needs_wifi'

  update({ downloads: { ...view.downloads, [bookId]: 0 } })
  const tmp = `${FS.cacheDirectory}baixando-${randomUUID()}`
  try {
    const link = await downloadUrl(transport, row.fingerprint)
    const format = (FORMATS.find(f => f.format === link.format)?.format ?? 'pdf') as BookFormat
    // Sessão de segundo plano: o download continua se a pessoa sair do app no meio (no Android,
    // enquanto o sistema mantiver o app vivo; no iPhone, o sistema termina o arquivo sozinho).
    const task = FS.createDownloadResumable(link.url, tmp, { sessionType: FS.FileSystemSessionType.BACKGROUND }, p => {
      if (p.totalBytesExpectedToWrite > 0) update({ downloads: { ...view.downloads, [bookId]: p.totalBytesWritten / p.totalBytesExpectedToWrite } })
    })
    const res = await task.downloadAsync()
    if (!res || res.status !== 200) return 'failed'
    // O arquivo tem de ser o mesmo que subiu: o MD5 é a identidade do livro em todo lugar.
    const info = await FS.getInfoAsync(tmp, { md5: true })
    if (!info.exists || info.md5 !== row.fingerprint) return 'failed'
    const dest = `${await booksDir()}${row.fingerprint}.${FORMATS.find(f => f.format === format)!.extensions[0]}`
    await FS.deleteAsync(dest, { idempotent: true })
    await FS.moveAsync({ from: tmp, to: dest })
    attachFile(bookId, dest, format, info.size)
    return 'done'
  } catch (err) {
    return err instanceof ApiError && err.status === 0 ? 'offline' : 'failed'
  } finally {
    await FS.deleteAsync(tmp, { idempotent: true }).catch(() => {})
    const { [bookId]: _, ...rest } = view.downloads
    update({ downloads: rest })
  }
}

/** "Baixar todos os livros": um por vez, parando se a rede deixar de servir. */
export async function downloadAll(allowCellular = false): Promise<DownloadResult> {
  for (const b of booksInCloudOnly(view.files)) {
    const r = await downloadBook(b.id, allowCellular)
    if (r !== 'done') return r
  }
  return 'done'
}

/**
 * Tira da nuvem. O arquivo continua neste aparelho e nos outros onde já foi baixado, e nenhum
 * deles manda de novo: a marca vai para todos pela sincronização.
 */
export async function removeFromCloud(md5: string): Promise<boolean> {
  const account = accountState().account
  if (!account) return false
  setKeepOffCloud(md5, true)
  try {
    await removeCloudFile(transport, md5)
  } catch (err) {
    if (!(err instanceof ApiError && err.status === 404)) {
      setKeepOffCloud(md5, false)
      return false
    }
  }
  const { [md5]: _, ...files } = view.files
  saveFiles(account.id, Object.values(files))
  // O espaço mudou: quem estava esperando a nuvem ter lugar tenta de novo.
  setFull(account.id, false)
  notify('books')
  void refreshAccount()
  return true
}

/** "Guardar na nuvem": o livro que a pessoa tinha tirado volta a subir. */
export function keepInCloud(md5: string): void {
  setKeepOffCloud(md5, false)
  void cloudNow()
}

/** Liga a nuvem enquanto o app está aberto. Devolve como desligar. */
export function initCloud(): () => void {
  update(emptyView())
  void readNetwork().then(() => cloudNow())
  const timer = setInterval(() => {
    if (AppState.currentState !== 'background') tick()
  }, TICK)
  const stopAccount = onAccountChange(() => {
    const before = view
    const next = emptyView()
    update({ ...next, sending: before.sending, downloads: before.downloads })
    void cloudNow()
  })
  const appState = AppState.addEventListener('change', next => {
    if (next === 'active') {
      void refreshAccount(EVERY)
      if (Date.now() - lastRun > 30_000) void cloudNow()
    }
  })
  const network = Network.addNetworkStateListener(s => {
    const wasUnmetered = unmetered
    unmetered = s.type === Network.NetworkStateType.WIFI || s.type === Network.NetworkStateType.ETHERNET
    if (unmetered && !wasUnmetered) void cloudNow()
  })
  return () => {
    clearInterval(timer)
    stopAccount()
    appState.remove()
    network.remove()
  }
}
