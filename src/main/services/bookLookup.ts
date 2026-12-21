import { coverUrl, editionPages, LookupError, searchBooks, type BookMatch } from '@shared/bookLookup'
import type { LookupReply } from '@shared/types'
import { currentLocale } from '../i18n'

/**
 * Busca no Open Library para preencher o livro de papel. Roda no processo principal: o renderer não
 * ganha acesso à rede, e as capas passam por servidores do archive.org. O renderer só conhece o `id`
 * de um resultado; endereço nenhum vem dele.
 */

const COVER_TIMEOUT = 15_000
const MAX_COVER_BYTES = 6 * 1024 * 1024
const MAX_THUMBS = 80

const known = new Map<string, BookMatch>()
const thumbs = new Map<string, string>()
let current: AbortController | null = null

/** Uma busca por vez: a nova cancela a anterior. */
export async function searchLookup(query: string): Promise<LookupReply> {
  current?.abort()
  const controller = new AbortController()
  current = controller
  try {
    const matches = (await searchBooks(query, currentLocale(), controller.signal)).slice(0, 5)
    if (known.size > 300) known.clear()
    for (const m of matches) known.set(m.id, m)
    return { ok: true, matches }
  } catch (err) {
    return { ok: false, code: err instanceof LookupError ? err.code : 'busy' }
  } finally {
    if (current === controller) current = null
  }
}

export function cancelLookup(): void {
  current?.abort()
  current = null
}

/** Páginas da edição escolhida (ou a estimativa da busca). */
export async function lookupPages(id: string): Promise<number | null> {
  const match = known.get(id)
  return match ? editionPages(match) : null
}

/** Capa de um resultado, como data URL. Null se não há capa ou se ela não veio. */
export async function lookupCover(id: string, size: 'M' | 'L'): Promise<string | null> {
  const coverId = known.get(id)?.coverId
  if (!coverId) return null
  const key = `${coverId}`
  if (size === 'M' && thumbs.has(key)) return thumbs.get(key)!
  try {
    const res = await fetch(coverUrl(coverId, size), { signal: AbortSignal.timeout(COVER_TIMEOUT) })
    if (!res.ok || !trustedHost(res.url)) return null
    const type = /^image\/(jpeg|png|webp|gif)\b/.exec(res.headers.get('content-type') ?? '')?.[0]
    if (!type || Number(res.headers.get('content-length') ?? 0) > MAX_COVER_BYTES) return null
    const bytes = Buffer.from(await res.arrayBuffer())
    if (!bytes.length || bytes.length > MAX_COVER_BYTES) return null
    const url = `data:${type};base64,${bytes.toString('base64')}`
    if (size === 'M') {
      if (thumbs.size >= MAX_THUMBS) thumbs.delete(thumbs.keys().next().value as string)
      thumbs.set(key, url)
    }
    return url
  } catch {
    return null
  }
}

/** O Open Library guarda as capas no Internet Archive e redireciona para lá. */
function trustedHost(url: string): boolean {
  if (!url) return true // resposta sem endereço (sem redirecionamento)
  const { protocol, hostname } = new URL(url)
  return protocol === 'https:' && /(^|\.)(openlibrary|archive)\.org$/.test(hostname)
}
