import { randomUUID } from 'expo-crypto'
import * as DocumentPicker from 'expo-document-picker'
// API "legacy" do expo-file-system: funciona igual no Expo Go e no app final
// (a API nova recusa leitura na pasta do app dentro do Expo Go).
import * as FS from 'expo-file-system/legacy'
import { formatFromBytes, formatFromFileName, FORMATS, PICKER_MIME_TYPES, type BookFormat } from '@/lib/formats'
import { getDb } from './db'
import { notify } from './live'
import { removeText } from './textIndex'

export interface Book {
  id: string
  /** O MD5 do arquivo (a chave do livro na nuvem e nos outros aparelhos). */
  fingerprint: string
  /** A pessoa tirou da nuvem: não sobe sozinho (cloud.ts). */
  keepOffCloud: boolean
  title: string
  author: string | null
  format: BookFormat
  fileUri: string
  size: number
  /** Páginas (PDF) ou "páginas" aproximadas do e-book, como o leitor informou. */
  pageCount: number | null
  addedAt: number
  lastOpenedAt: number | null
  progress: number
  page: number | null
  positionUpdatedAt: number | null
}

interface Row {
  id: string
  fingerprint: string
  keep_off_cloud: number
  title: string
  author: string | null
  format: BookFormat
  file_uri: string
  size: number
  page_count: number | null
  added_at: number
  last_opened_at: number | null
  progress: number | null
  page: number | null
  updated_at: number | null
}

const toBook = (r: Row): Book => ({
  id: r.id,
  fingerprint: r.fingerprint,
  keepOffCloud: !!r.keep_off_cloud,
  title: r.title,
  author: r.author,
  format: r.format,
  fileUri: r.file_uri,
  size: r.size,
  pageCount: r.page_count,
  addedAt: r.added_at,
  lastOpenedAt: r.last_opened_at,
  progress: r.progress ?? 0,
  page: r.page,
  positionUpdatedAt: r.updated_at,
})

const SELECT = `SELECT b.*, p.progress, p.page, p.updated_at FROM books b LEFT JOIN positions p ON p.book_id = b.id`

/** Mais recentes primeiro: lidos por último, depois adicionados por último. */
export function listBooks(): Book[] {
  return getDb()
    // Sem arquivo, o livro só existe em outro aparelho (sync.ts).
    .getAllSync<Row>(`${SELECT} WHERE b.deleted_at IS NULL AND b.file_uri <> '' ORDER BY COALESCE(b.last_opened_at, 0) DESC, b.added_at DESC`)
    .map(toBook)
}

/**
 * Livros que chegaram de outro aparelho pela conta e ainda não têm arquivo aqui. Com a Pinha
 * Cloud, os que estão na nuvem aparecem na estante e baixam ao abrir (cloud.ts).
 */
export function listBooksElsewhere(): Book[] {
  return getDb()
    .getAllSync<Row>(`${SELECT} WHERE b.deleted_at IS NULL AND b.file_uri = '' ORDER BY COALESCE(b.last_opened_at, 0) DESC, b.added_at DESC`)
    .map(toBook)
}

/** O arquivo baixado da nuvem entra no livro que veio de outro aparelho, com a leitura que ele já tinha. */
export function attachFile(id: string, fileUri: string, format: BookFormat, size: number): void {
  getDb().runSync('UPDATE books SET file_uri = ?, format = ?, size = ? WHERE id = ?', fileUri, format, size, id)
  notify('books', 'stats')
}

/** Tira da nuvem ou devolve a ela (vale para todos os aparelhos, pela sincronização). */
export function setKeepOffCloud(md5: string, off: boolean): void {
  getDb().runSync('UPDATE books SET keep_off_cloud = ? WHERE fingerprint = ?', off ? 1 : 0, md5)
  notify('books')
}

export function getBook(id: string): Book | null {
  const r = getDb().getFirstSync<Row>(`${SELECT} WHERE b.id = ?`, id)
  return r ? toBook(r) : null
}

export function markOpened(id: string): void {
  getDb().runSync('UPDATE books SET last_opened_at = ? WHERE id = ?', Date.now(), id)
  notify('books')
}

export function removeBook(id: string): void {
  const b = getBook(id)
  getDb().runSync('DELETE FROM books WHERE id = ?', id)
  removeText(id)
  // Se o arquivo já não existe, tudo bem: o registro saiu do mesmo jeito.
  if (b) void FS.deleteAsync(b.fileUri, { idempotent: true }).catch(() => {})
  notify('books', 'stats')
}

/**
 * Tira da biblioteca sem apagar nada (como o desktop): o toast oferece
 * "Desfazer", e importar o mesmo arquivo de novo devolve o livro com o progresso.
 * O que fica escondido por mais de 30 dias é apagado de vez (purgeRemoved).
 */
export function hideBook(id: string): () => void {
  getDb().runSync('UPDATE books SET deleted_at = ? WHERE id = ?', Date.now(), id)
  notify('books', 'stats')
  return () => {
    getDb().runSync('UPDATE books SET deleted_at = NULL WHERE id = ?', id)
    notify('books', 'stats')
  }
}

export function purgeRemoved(days = 30): void {
  const limit = Date.now() - days * 86_400_000
  for (const r of getDb().getAllSync<{ id: string }>('SELECT id FROM books WHERE deleted_at IS NOT NULL AND deleted_at < ?', limit)) removeBook(r.id)
}

/** Livros que têm palavras salvas (filtro "Com palavras salvas"). */
export function booksWithWords(): Set<string> {
  return new Set(getDb().getAllSync<{ book_id: string }>('SELECT DISTINCT book_id FROM occurrences WHERE book_id IS NOT NULL').map(r => r.book_id))
}

export async function fileExists(b: Book): Promise<boolean> {
  try {
    return (await FS.getInfoAsync(b.fileUri)).exists
  } catch {
    return false
  }
}

// ---------- Nome do arquivo → título e autor (mesma regra do desktop) ----------

const SMALL = new Set(['a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'vs', 'via', 'e', 'o', 'os', 'de', 'da', 'do', 'das', 'dos', 'em', 'um', 'uma', 'para', 'com', 'y', 'el', 'la', 'los', 'las', 'del'])

function titleCase(s: string): string {
  return s
    .split(' ')
    .map((w, i) => {
      if (!w) return w
      if (/[A-Z]/.test(w.slice(1))) return w
      const lower = w.toLowerCase()
      if (i > 0 && SMALL.has(lower)) return lower
      return w[0].toUpperCase() + w.slice(1)
    })
    .join(' ')
}

/** "_site.com_Design_for_how_people_think_-_John_Whalen.epub" → título e autor. */
export function parseFileName(name: string): { title: string; author: string | null } {
  let base = name.replace(/\.[^.]+$/, '')
  base = base.replace(/^[_\s-]*[\w-]+\.(com|org|net|info|io|me|to|ru|br)[_\s-]+/i, '')
  base = base.replace(/_/g, ' ').replace(/\s+/g, ' ').trim()
  const parts = base.split(/\s+-\s+/)
  if (parts.length >= 2) return { title: titleCase(parts.slice(0, -1).join(' - ')), author: parts[parts.length - 1] }
  return { title: titleCase(base), author: null }
}

// ---------- Importar ----------

export interface ImportResult {
  added: number
  duplicates: number
  unsupported: string[]
}

export async function booksDir(): Promise<string> {
  const dir = `${FS.documentDirectory}livros/`
  const info = await FS.getInfoAsync(dir)
  if (!info.exists) await FS.makeDirectoryAsync(dir, { intermediates: true })
  return dir
}

/** Lê os primeiros bytes para reconhecer o formato quando a extensão não ajuda. */
async function detectFormat(uri: string, name: string): Promise<BookFormat | undefined> {
  const byName = formatFromFileName(name)?.format
  if (byName) return byName
  try {
    const b64 = await FS.readAsStringAsync(uri, { encoding: FS.EncodingType.Base64, position: 0, length: 1024 })
    const bin = atob(b64)
    return formatFromBytes(Uint8Array.from(bin, ch => ch.charCodeAt(0)))
  } catch {
    return undefined
  }
}

/**
 * Abre o seletor do sistema e copia os livros escolhidos para dentro do app.
 *
 * O arquivo escolhido chega como content:// (Android) ou URL de segurança (iOS)
 * e só pode ser lido uma vez, com a permissão que o seletor concedeu. Por isso
 * a cópia vai direto para a pasta do app (copyAsync entende essas URIs); a
 * impressão digital (MD5) e o formato são lidos já da cópia, que é nossa.
 */
export async function importFromPicker(): Promise<ImportResult | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: PICKER_MIME_TYPES, multiple: true, copyToCacheDirectory: false })
  if (res.canceled) return null
  const out: ImportResult = { added: 0, duplicates: 0, unsupported: [] }
  const db = getDb()
  const dir = await booksDir()
  for (const asset of res.assets) {
    const tmp = `${dir}importing-${randomUUID()}`
    await FS.copyAsync({ from: asset.uri, to: tmp })
    const format = await detectFormat(tmp, asset.name)
    if (!format) {
      await FS.deleteAsync(tmp, { idempotent: true })
      out.unsupported.push(asset.name)
      continue
    }
    const info = await FS.getInfoAsync(tmp, { md5: true })
    const size = info.exists ? info.size : (asset.size ?? 0)
    const fingerprint = (info.exists && info.md5) || `${asset.name}:${size}`
    const existing = db.getFirstSync<{ id: string; deleted_at: number | null; file_uri: string }>('SELECT id, deleted_at, file_uri FROM books WHERE fingerprint = ?', fingerprint)
    if (existing?.file_uri && existing.deleted_at) {
      // estava fora da biblioteca: volta com o progresso de antes
      db.runSync('UPDATE books SET deleted_at = NULL WHERE id = ?', existing.id)
      await FS.deleteAsync(tmp, { idempotent: true })
      out.added++
      continue
    }
    if (existing?.file_uri) {
      await FS.deleteAsync(tmp, { idempotent: true })
      out.duplicates++
      continue
    }
    const ext = FORMATS.find(f => f.format === format)!.extensions[0]
    const dest = `${dir}${fingerprint}.${ext}`
    if ((await FS.getInfoAsync(dest)).exists) await FS.deleteAsync(tmp, { idempotent: true })
    else await FS.moveAsync({ from: tmp, to: dest })
    if (existing) {
      // já veio de outro aparelho pela conta: ganha o arquivo e segue de onde a leitura estava
      db.runSync('UPDATE books SET file_uri = ?, format = ?, size = ?, added_at = ?, deleted_at = NULL WHERE id = ?', dest, format, size, Date.now(), existing.id)
      out.added++
      continue
    }
    const { title, author } = parseFileName(asset.name)
    db.runSync(
      'INSERT INTO books (id, fingerprint, title, author, format, file_uri, size, added_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      randomUUID(), fingerprint, title || asset.name, author, format, dest, size, Date.now(),
    )
    out.added++
  }
  notify('books')
  return out
}

/** Completa o autor com o que vem de dentro do livro, quando o nome do arquivo não dizia. */
export function fillAuthor(bookId: string, author: string): void {
  const r = getDb().runSync("UPDATE books SET author = ? WHERE id = ? AND (author IS NULL OR author = '')", author.trim().slice(0, 200), bookId)
  if (r.changes) notify('books')
}

// ---------- Posição de leitura ----------

export interface Position {
  locator: string | null
  progress: number
  page: number | null
  updatedAt: number
}

export function getPosition(bookId: string): Position | null {
  const r = getDb().getFirstSync<{ locator: string | null; progress: number; page: number | null; updated_at: number }>(
    'SELECT locator, progress, page, updated_at FROM positions WHERE book_id = ?',
    bookId,
  )
  return r ? { locator: r.locator, progress: r.progress, page: r.page, updatedAt: r.updated_at } : null
}

/** Guarda onde o leitor está (chamado com atraso curto a cada mudança de página). */
export function savePosition(bookId: string, p: { locator: string | null; progress: number; page: number | null; pageCount: number | null }): void {
  const db = getDb()
  db.runSync(
    `INSERT INTO positions (book_id, locator, progress, page, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(book_id) DO UPDATE SET locator = excluded.locator, progress = excluded.progress,
       page = excluded.page, updated_at = excluded.updated_at`,
    bookId, p.locator, Math.max(0, Math.min(1, p.progress)), p.page, Date.now(),
  )
  if (p.pageCount) db.runSync('UPDATE books SET page_count = ? WHERE id = ?', p.pageCount, bookId)
  notify('books')
}
