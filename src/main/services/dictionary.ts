import { createHash } from 'node:crypto'
import { getRaw, setRaw } from './settings'
import { getDb } from '../db'
import type { ContextResult, DictEntry, DictMeaning } from '@shared/types'
import { translationTarget } from '../i18n'

type Target = 'pt-BR' | 'es'

/**
 * Dicionário em cadeia (Strategy + Chain of Responsibility):
 *   cache local → provedor online de definições/fonética/áudio → (futuro) WordNet offline / IA.
 * Tradução (português ou espanhol, conforme o ajuste) vem de um provedor separado, também com cache.
 * Áudio sem arquivo do provedor é tocado no renderer com as vozes do Windows.
 */

type Definition = Pick<DictEntry, 'headword' | 'phonetic' | 'audio' | 'meanings'>
type ProviderResult = { status: 'ok'; data: Definition } | { status: 'not-found' } | { status: 'offline' }

interface DefinitionProvider {
  name: string
  lookup(word: string): Promise<ProviderResult>
}

const TIMEOUT = 7000
const NOT_FOUND_TTL = 7 * 24 * 3600 * 1000

// ---------- Cache ----------

function cacheGet<T>(key: string): { value: T; fetchedAt: number } | null {
  const row = getDb().prepare('SELECT payload, fetched_at FROM dictionary_cache WHERE key = ?').get(key) as
    | { payload: string; fetched_at: number }
    | undefined
  if (!row) return null
  try {
    return { value: JSON.parse(row.payload) as T, fetchedAt: row.fetched_at }
  } catch {
    return null
  }
}

function cacheSet(key: string, value: unknown): void {
  getDb()
    .prepare(
      `INSERT INTO dictionary_cache (key, payload, fetched_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET payload = excluded.payload, fetched_at = excluded.fetched_at`
    )
    .run(key, JSON.stringify(value), Date.now())
}

const WORD_CUE_KEY = 'word_cue_done'

/** Quem já abriu o dicionário não precisa da dica. */
export function dismissWordCue(): void {
  if (!getRaw(WORD_CUE_KEY)) setRaw(WORD_CUE_KEY, '1')
}

/** A dica do duplo clique aparece uma vez na vida: verdadeiro só na primeira chamada, e só para quem nunca consultou. */
export function claimWordCue(): boolean {
  if (getRaw(WORD_CUE_KEY)) return false
  dismissWordCue()
  const used = getDb().prepare('SELECT (SELECT COUNT(*) FROM vocabulary) + (SELECT COUNT(*) FROM dictionary_cache) AS n').get() as { n: number }
  return Number(used.n) === 0
}

export function clearDictionaryCache(): void {
  getDb().prepare('DELETE FROM dictionary_cache').run()
}

// ---------- Provedor: Free Dictionary API (dictionaryapi.dev) ----------

interface FdPhonetic {
  text?: string
  audio?: string
}
interface FdDefinition {
  definition: string
  example?: string
  synonyms?: string[]
}
interface FdMeaning {
  partOfSpeech: string
  definitions: FdDefinition[]
  synonyms?: string[]
}
interface FdEntry {
  word: string
  phonetic?: string
  phonetics?: FdPhonetic[]
  meanings?: FdMeaning[]
}

const freeDictionary: DefinitionProvider = {
  name: 'dictionaryapi.dev',
  async lookup(word) {
    let res: Response
    try {
      res = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`, {
        signal: AbortSignal.timeout(TIMEOUT)
      })
    } catch {
      return { status: 'offline' }
    }
    if (res.status === 404) return { status: 'not-found' }
    if (!res.ok) return { status: 'offline' }
    const entries = (await res.json()) as FdEntry[]
    if (!Array.isArray(entries) || !entries.length) return { status: 'not-found' }

    const phonetics = entries.flatMap((e) => e.phonetics ?? [])
    const phonetic = entries.find((e) => e.phonetic)?.phonetic ?? phonetics.find((p) => p.text)?.text ?? null
    const audio: Definition['audio'] = {}
    for (const p of phonetics) {
      if (!p.audio) continue
      const url = p.audio.startsWith('//') ? `https:${p.audio}` : p.audio
      if (/-us\.mp3$/i.test(url)) audio.us ??= url
      else if (/-uk\.mp3$/i.test(url)) audio.uk ??= url
      else audio.other ??= url
    }

    const byPos = new Map<string, DictMeaning>()
    for (const e of entries) {
      for (const m of e.meanings ?? []) {
        const cur = byPos.get(m.partOfSpeech) ?? { partOfSpeech: m.partOfSpeech, definitions: [], synonyms: [] }
        for (const d of m.definitions) {
          if (cur.definitions.length < 5) cur.definitions.push({ definition: d.definition, example: d.example })
          for (const s of d.synonyms ?? []) if (!cur.synonyms.includes(s)) cur.synonyms.push(s)
        }
        for (const s of m.synonyms ?? []) if (!cur.synonyms.includes(s)) cur.synonyms.push(s)
        byPos.set(m.partOfSpeech, cur)
      }
    }
    const meanings = [...byPos.values()].map((m) => ({ ...m, synonyms: m.synonyms.slice(0, 8) }))
    return { status: 'ok', data: { headword: entries[0].word, phonetic, audio, meanings } }
  }
}

const providers: DefinitionProvider[] = [freeDictionary]

// ---------- Tradução: MyMemory ----------

interface MyMemoryResponse {
  responseStatus?: number
  responseData?: { translatedText?: string }
  matches?: { segment?: string; translation?: string; quality?: string | number }[]
}

async function myMemory(text: string, target: Target): Promise<MyMemoryResponse | null> {
  try {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=en|${target}`
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT) })
    if (!res.ok) return null
    return (await res.json()) as MyMemoryResponse
  } catch {
    return null
  }
}

function cleanTranslation(s: string): string {
  return s.replace(/\s+/g, ' ').replace(/^[\s"'“”.,;:]+|[\s"'“”.,;:]+$/g, '').trim()
}

async function translateWord(word: string, target: Target): Promise<string[] | null> {
  // A chave antiga (en>pt) continua valendo para o português: o cache já existente não se perde.
  const key = target === 'pt-BR' ? `tr:en>pt:${word}` : `tr:en>${target}:${word}`
  const hit = cacheGet<string[]>(key)
  if (hit) return hit.value
  const data = await myMemory(word, target)
  if (!data) return null
  const out: string[] = []
  const push = (t?: string): void => {
    if (!t) return
    const c = cleanTranslation(t)
    if (!c || c.length > 60 || c.toLowerCase() === word) return
    // variações de gênero ("curioso/curiosa") quando a forma base já entrou
    if (c.includes('/') && c.split('/').some((p) => out.includes(p.trim().toLowerCase()))) return
    if (/[A-Z]{4,}|MYMEMORY|QUERY LENGTH/i.test(c) && c === c.toUpperCase()) return
    if (!out.some((o) => o.toLowerCase() === c.toLowerCase())) out.push(c.toLowerCase())
  }
  push(data.responseData?.translatedText)
  for (const m of data.matches ?? []) {
    if ((m.segment ?? '').trim().toLowerCase() === word) push(m.translation)
  }
  const result = out.slice(0, 4)
  cacheSet(key, result)
  return result
}

export async function translateText(text: string): Promise<string | null> {
  const target = translationTarget()
  if (!target) return null
  const clean = text.replace(/\s+/g, ' ').trim().slice(0, 480)
  if (!clean) return null
  const key = `trs:en>${target === 'pt-BR' ? 'pt' : target}:${createHash('sha1').update(clean).digest('hex')}`
  const hit = cacheGet<string>(key)
  if (hit) return hit.value
  const data = await myMemory(clean, target)
  const t = data?.responseData?.translatedText
  if (!t || data?.responseStatus !== 200) return null
  cacheSet(key, t)
  return t
}

// ---------- Normalização ----------

export function normalizeWord(raw: string): string {
  return raw
    .normalize('NFC')
    .replace(/[’‘]/g, "'")
    .replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '')
    .replace(/'s$/i, '')
    .toLowerCase()
}

/** Formas candidatas para achar o verbete (plural, passado, gerúndio, advérbio…). */
export function candidates(w: string): string[] {
  const out = [w]
  const add = (s: string): void => {
    if (s.length >= 2 && !out.includes(s)) out.push(s)
  }
  const dbl = (s: string): boolean => s.length > 2 && s[s.length - 1] === s[s.length - 2]
  if (w.endsWith('ies')) add(w.slice(0, -3) + 'y')
  if (w.endsWith('es')) add(w.slice(0, -2))
  if (w.endsWith('s') && !w.endsWith('ss')) add(w.slice(0, -1))
  if (w.endsWith('ied')) add(w.slice(0, -3) + 'y')
  if (w.endsWith('ed')) {
    const stem = w.slice(0, -2)
    add(stem)
    add(w.slice(0, -1))
    if (dbl(stem)) add(stem.slice(0, -1))
  }
  if (w.endsWith('ing')) {
    const stem = w.slice(0, -3)
    add(stem)
    add(stem + 'e')
    if (dbl(stem)) add(stem.slice(0, -1))
  }
  if (w.endsWith('ily')) add(w.slice(0, -3) + 'y')
  if (w.endsWith('ly')) add(w.slice(0, -2))
  if (w.endsWith('est')) add(w.slice(0, -3))
  if (w.endsWith('er')) add(w.slice(0, -2))
  return out
}

// ---------- API pública ----------

export async function lookup(raw: string): Promise<DictEntry> {
  const term = normalizeWord(raw)
  const base: DictEntry = {
    term,
    headword: term,
    phonetic: null,
    audio: {},
    meanings: [],
    translations: [],
    status: 'not-found',
    fromCache: false
  }
  if (!term) return base

  let def: Definition | null = null
  let fromCache = true
  let offline = false

  for (const cand of candidates(term)) {
    const key = `def:en:${cand}`
    const hit = cacheGet<Definition | { notFound: true }>(key)
    if (hit) {
      if ('notFound' in hit.value) {
        if (Date.now() - hit.fetchedAt < NOT_FOUND_TTL) continue
      } else {
        def = hit.value
        break
      }
    }
    fromCache = false
    let found = false
    for (const p of providers) {
      const r = await p.lookup(cand)
      if (r.status === 'ok') {
        cacheSet(key, r.data)
        def = r.data
        found = true
        break
      }
      if (r.status === 'offline') offline = true
      if (r.status === 'not-found') cacheSet(key, { notFound: true })
    }
    if (found || offline) break
  }

  const target = translationTarget()
  const translations = target ? ((await translateWord(def?.headword ?? term, target)) ?? []) : []
  getDb().prepare('UPDATE vocabulary SET lookup_count = lookup_count + 1 WHERE term = ?').run(term)

  if (def) return { ...base, ...def, translations, status: 'ok', fromCache }
  return { ...base, translations, status: offline ? 'offline' : 'not-found', fromCache }
}

/** A palavra nos livros do próprio usuário (busca full-text com stemming). */
export function contexts(raw: string, limit = 12): ContextResult {
  const term = normalizeWord(raw).replace(/[^\p{L}'-]/gu, '')
  if (term.length < 2) return { total: 0, hits: [] }
  const q = `"${term.replace(/"/g, '')}"`
  const db = getDb()
  const total = (
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM doc_text JOIN documents d ON d.id = doc_text.document_id
         WHERE doc_text MATCH ? AND d.deleted_at IS NULL`
      )
      .get(q) as { n: number }
  ).n
  const hits = db
    .prepare(
      `SELECT doc_text.document_id AS documentId, d.title AS title, CAST(doc_text.page AS INTEGER) AS page,
              snippet(doc_text, 2, '«', '»', '…', 22) AS snippet
       FROM doc_text JOIN documents d ON d.id = doc_text.document_id
       WHERE doc_text MATCH ? AND d.deleted_at IS NULL
       ORDER BY rank LIMIT ?`
    )
    .all(q, limit) as unknown as ContextResult['hits']
  return { total: Number(total), hits }
}
