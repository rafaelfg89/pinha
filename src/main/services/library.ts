import { t } from '../i18n'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import { readFile, readdir, stat } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { getDb, tx, uuidv7 } from '../db'
import { setBookHash } from './sync'
import type { Doc, DocMetaUpdate } from '@shared/types'

interface DocRow {
  id: string
  fingerprint: string
  title: string
  author: string | null
  title_source: string
  file_path: string
  page_count: number | null
  cover: string | null
  added_at: number
  last_opened_at: number | null
  indexed_at: number | null
  md5: string | null
  size: number | null
  p_page: number | null
  p_top: number | null
  p_left: number | null
  p_scale: string | null
  p_max: number | null
  p_updated: number | null
}

const SELECT = `
  SELECT d.*, p.page AS p_page, p.top AS p_top, p.left AS p_left, p.scale AS p_scale,
         p.max_page AS p_max, p.updated_at AS p_updated
  FROM documents d
  LEFT JOIN reading_positions p ON p.document_id = d.id
  WHERE d.deleted_at IS NULL`

function toDoc(r: DocRow): Doc {
  return {
    id: r.id,
    fingerprint: r.fingerprint,
    title: r.title,
    author: r.author,
    filePath: r.file_path,
    pageCount: r.page_count,
    cover: r.cover,
    addedAt: r.added_at,
    lastOpenedAt: r.last_opened_at,
    indexedAt: r.indexed_at,
    missing: !existsSync(r.file_path),
    position:
      r.p_page != null
        ? {
            page: r.p_page,
            top: r.p_top,
            left: r.p_left,
            scale: r.p_scale,
            maxPage: r.p_max ?? r.p_page,
            updatedAt: r.p_updated ?? 0
          }
        : null
  }
}

export function listDocuments(): Doc[] {
  // Sem arquivo, o livro só existe em outro aparelho (services/sync.ts).
  const rows = getDb()
    .prepare(`${SELECT} AND d.file_path <> '' ORDER BY COALESCE(d.last_opened_at, 0) DESC, d.added_at DESC`)
    .all() as unknown as DocRow[]
  return rows.map(toDoc)
}

/**
 * Livros que chegaram de outro aparelho sem o arquivo (services/sync.ts), com MD5 e tamanho: os que
 * estiverem na Pinha Cloud aparecem na estante e baixam quando a pessoa abre.
 */
export function listFileless(): Array<{ doc: Doc; md5: string; size: number | null }> {
  const rows = getDb()
    .prepare(`${SELECT} AND d.file_path = '' AND d.md5 IS NOT NULL ORDER BY COALESCE(d.last_opened_at, 0) DESC, d.added_at DESC`)
    .all() as unknown as DocRow[]
  return rows.map((r) => ({ doc: { ...toDoc(r), missing: false }, md5: r.md5!, size: r.size }))
}

/** Os livros deste computador que podem subir para a nuvem: com arquivo e MD5. */
export function listUploadable(): Array<{ id: string; title: string; filePath: string; md5: string; size: number }> {
  return getDb()
    .prepare(
      "SELECT id, title, file_path AS filePath, md5, size FROM documents WHERE deleted_at IS NULL AND file_path <> '' AND md5 IS NOT NULL AND size > 0 AND keep_off_cloud = 0"
    )
    .all() as unknown as Array<{ id: string; title: string; filePath: string; md5: string; size: number }>
}

/** Livros deste computador que a pessoa tirou da nuvem (em qualquer aparelho). */
export function keptOffCloud(): string[] {
  const rows = getDb().prepare("SELECT id FROM documents WHERE deleted_at IS NULL AND file_path <> '' AND keep_off_cloud = 1").all() as unknown as Array<{ id: string }>
  return rows.map((r) => r.id)
}

/** Tira ou devolve a marca de "fora da nuvem" de um livro (e de outra cópia dele com o mesmo MD5). */
export function setKeepOffCloud(md5: string, off: boolean): void {
  getDb().prepare('UPDATE documents SET keep_off_cloud = ? WHERE md5 = ? AND keep_off_cloud <> ?').run(off ? 1 : 0, md5, off ? 1 : 0)
}

/** O MD5 de cada livro, com ou sem arquivo aqui. */
export function md5ById(): Map<string, string> {
  const rows = getDb().prepare("SELECT id, md5 FROM documents WHERE deleted_at IS NULL AND md5 IS NOT NULL").all() as unknown as Array<{ id: string; md5: string }>
  return new Map(rows.map((r) => [r.id, r.md5]))
}

export function getDocument(id: string): Doc | null {
  const row = getDb().prepare(`${SELECT} AND d.id = ?`).get(id) as unknown as DocRow | undefined
  return row ? toDoc(row) : null
}

/**
 * Identidade do documento = hash do conteúdo. Mover/renomear não perde o progresso.
 * O SHA-256 vale neste computador; o MD5, entre aparelhos (é o que o celular calcula).
 */
export function hashFile(path: string): Promise<{ sha256: string; md5: string; size: number }> {
  return new Promise((resolve, reject) => {
    const sha256 = createHash('sha256')
    const md5 = createHash('md5')
    let size = 0
    createReadStream(path)
      .on('data', (c) => {
        sha256.update(c)
        md5.update(c)
        size += c.length
      })
      .on('error', reject)
      .on('end', () => resolve({ sha256: sha256.digest('hex'), md5: md5.digest('hex'), size }))
  })
}

const TITLE_SMALL_WORDS = new Set([
  'a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'vs', 'via',
  'e', 'o', 'os', 'as', 'de', 'da', 'do', 'das', 'dos', 'em', 'um', 'uma', 'para', 'com'
])

function titleCase(s: string): string {
  return s
    .split(' ')
    .map((w, i) => {
      if (!w) return w
      if (/[A-Z]/.test(w.slice(1))) return w // siglas/nomes já formatados (UX, iPhone)
      const lower = w.toLowerCase()
      if (i > 0 && TITLE_SMALL_WORDS.has(lower)) return lower
      return w[0].toUpperCase() + w.slice(1)
    })
    .join(' ')
}

/** "_site.com_Design_for_how_people_think_-_John_Whalen.pdf" → título e autor. */
export function parseFileName(fileName: string): { title: string; author: string | null } {
  let base = basename(fileName, extname(fileName))
  base = base.replace(/^[_\s-]*[\w-]+\.(com|org|net|info|io|me|to|ru|br)[_\s-]+/i, '')
  base = base.replace(/_/g, ' ').replace(/\s+/g, ' ').trim()
  const parts = base.split(/\s+-\s+/)
  if (parts.length >= 2) {
    return { title: titleCase(parts.slice(0, -1).join(' - ')), author: parts[parts.length - 1] }
  }
  return { title: titleCase(base) || 'Sem título', author: null }
}

function isPdf(p: string): boolean {
  return extname(p).toLowerCase() === '.pdf'
}

export async function importPaths(paths: string[]): Promise<Doc[]> {
  const db = getDb()
  const out: Doc[] = []
  for (const path of paths) {
    if (!isPdf(path) || !existsSync(path)) continue
    const { sha256: fingerprint, md5, size } = await hashFile(path)
    const now = Date.now()
    // O livro pode já ter chegado de outro aparelho: aí ele ganha o arquivo e segue de onde estava.
    const existing = (db.prepare('SELECT id FROM documents WHERE fingerprint = ?').get(fingerprint) ??
      db.prepare("SELECT id FROM documents WHERE md5 = ? AND file_path = ''").get(md5)) as { id: string } | undefined
    let id: string
    if (existing) {
      id = existing.id
      db.prepare(
        'UPDATE documents SET file_path = ?, fingerprint = ?, deleted_at = NULL, updated_at = ? WHERE id = ?'
      ).run(path, fingerprint, now, id)
    } else {
      id = uuidv7()
      const { title, author } = parseFileName(path)
      db.prepare(
        `INSERT INTO documents (id, fingerprint, title, author, file_path, added_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(id, fingerprint, title, author, path, now, now)
    }
    setBookHash(id, md5, size)
    const doc = getDocument(id)
    if (doc) out.push(doc)
  }
  return out
}

export async function findPdfs(dir: string, depth = 3): Promise<string[]> {
  const found: string[] = []
  async function walk(d: string, level: number): Promise<void> {
    let entries
    try {
      entries = await readdir(d, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue
      const full = join(d, e.name)
      if (e.isDirectory() && level < depth) await walk(full, level + 1)
      else if (e.isFile() && isPdf(e.name)) found.push(full)
    }
  }
  await walk(dir, 0)
  return found
}

function looksLikeRealTitle(t: string): boolean {
  const s = t.trim()
  if (s.length < 3 || s.length > 200) return false
  if (/\.(pdf|docx?|indd|com)\b|untitled|microsoft|^document\d*$|^\d+$/i.test(s)) return false
  return true
}

function significantWords(s: string): Set<string> {
  return new Set(
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[^\p{L}\p{N} ]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4)
  )
}

/**
 * Metadados de PDF costumam vir com lixo ("002 - Gedenkemein", "Microsoft Word - x.docx").
 * Só trocamos o título vindo do nome do arquivo se o dos metadados tiver alguma palavra em comum com ele.
 */
function metaTitleAgrees(metaTitle: string, fileTitle: string): boolean {
  const fromFile = significantWords(fileTitle)
  if (!fromFile.size) return true
  for (const w of significantWords(metaTitle)) if (fromFile.has(w)) return true
  return false
}

export function updateMeta(id: string, meta: DocMetaUpdate): Doc | null {
  const db = getDb()
  const row = db.prepare('SELECT title, title_source, author FROM documents WHERE id = ?').get(id) as
    | { title: string; title_source: string; author: string | null }
    | undefined
  if (!row) return null
  const now = Date.now()
  tx(() => {
    if (
      meta.title &&
      row.title_source === 'file' &&
      looksLikeRealTitle(meta.title) &&
      metaTitleAgrees(meta.title, row.title)
    ) {
      db.prepare("UPDATE documents SET title = ?, title_source = 'meta' WHERE id = ?").run(meta.title.trim(), id)
    }
    if (meta.author && !row.author && looksLikeRealTitle(meta.author)) {
      db.prepare('UPDATE documents SET author = ? WHERE id = ?').run(meta.author.trim(), id)
    }
    if (meta.pageCount && meta.pageCount > 0) {
      db.prepare('UPDATE documents SET page_count = ? WHERE id = ?').run(meta.pageCount, id)
    }
    if (meta.cover && meta.cover.startsWith('data:image/')) {
      db.prepare('UPDATE documents SET cover = ? WHERE id = ?').run(meta.cover, id)
    }
    db.prepare('UPDATE documents SET updated_at = ? WHERE id = ?').run(now, id)
  })
  return getDocument(id)
}

export function markOpened(id: string): void {
  getDb().prepare('UPDATE documents SET last_opened_at = ?, updated_at = ? WHERE id = ?').run(Date.now(), Date.now(), id)
}

export function removeDocument(id: string): void {
  tx(() => {
    const now = Date.now()
    getDb().prepare('UPDATE documents SET deleted_at = ?, updated_at = ? WHERE id = ?').run(now, now, id)
    getDb().prepare('DELETE FROM doc_text WHERE document_id = ?').run(id)
    getDb().prepare('UPDATE documents SET indexed_at = NULL WHERE id = ?').run(id)
  })
}

export async function relocateDocument(id: string, newPath: string): Promise<Doc | null> {
  const row = getDb().prepare('SELECT fingerprint FROM documents WHERE id = ?').get(id) as
    | { fingerprint: string }
    | undefined
  if (!row || !isPdf(newPath)) return null
  const { sha256, md5, size } = await hashFile(newPath)
  if (row.fingerprint !== sha256 && row.fingerprint !== `md5:${md5}`) throw new Error(t('error.notSamePdf'))
  getDb()
    .prepare('UPDATE documents SET file_path = ?, fingerprint = ?, updated_at = ? WHERE id = ?')
    .run(newPath, sha256, Date.now(), id)
  setBookHash(id, md5, size)
  return getDocument(id)
}

export async function readDocumentFile(id: string): Promise<Uint8Array> {
  const doc = getDocument(id)
  if (!doc) throw new Error(t('error.docNotFound'))
  const s = await stat(doc.filePath)
  if (s.size > 1024 * 1024 * 1024) throw new Error(t('error.fileTooLarge'))
  return new Uint8Array(await readFile(doc.filePath))
}
