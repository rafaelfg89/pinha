import { CryptoDigestAlgorithm, digestStringAsync } from 'expo-crypto'
import { getDb } from './db'

// Dicionário (mesma cadeia do desktop): cache local → dictionaryapi.dev para
// definição e fonética → MyMemory para a tradução (português ou espanhol,
// conforme o idioma do app; em inglês não traduz). Tudo que já foi consultado
// fica no aparelho e funciona sem internet.

export type TranslateTarget = 'pt-BR' | 'es'

export interface DictMeaning {
  partOfSpeech: string
  definitions: { definition: string; example?: string }[]
  synonyms: string[]
}

export interface DictEntry {
  term: string
  headword: string
  phonetic: string | null
  /** Gravações do dicionário (como no desktop): americana, britânica ou outra. */
  audio: { us?: string; uk?: string; other?: string }
  meanings: DictMeaning[]
  translations: string[]
  status: 'ok' | 'not-found' | 'offline'
  /** Veio do cache do aparelho: funciona sem internet. */
  fromCache: boolean
}

type Definition = Pick<DictEntry, 'headword' | 'phonetic' | 'audio' | 'meanings'>

const TIMEOUT = 7000
const NOT_FOUND_TTL = 7 * 24 * 3600 * 1000

function cacheGet<T>(key: string): { value: T; fetchedAt: number } | null {
  const row = getDb().getFirstSync<{ payload: string; fetched_at: number }>(
    'SELECT payload, fetched_at FROM dictionary_cache WHERE key = ?',
    key,
  )
  if (!row) return null
  try {
    return { value: JSON.parse(row.payload) as T, fetchedAt: row.fetched_at }
  } catch {
    return null
  }
}

function cacheSet(key: string, value: unknown): void {
  getDb().runSync(
    `INSERT INTO dictionary_cache (key, payload, fetched_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET payload = excluded.payload, fetched_at = excluded.fetched_at`,
    key, JSON.stringify(value), Date.now(),
  )
}

async function fetchWithTimeout(url: string): Promise<Response> {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), TIMEOUT)
  try {
    return await fetch(url, { signal: ctl.signal })
  } finally {
    clearTimeout(timer)
  }
}

// ---------- Definições: Free Dictionary API ----------

interface FdEntry {
  word: string
  phonetic?: string
  phonetics?: { text?: string; audio?: string }[]
  meanings?: { partOfSpeech: string; definitions: { definition: string; example?: string; synonyms?: string[] }[]; synonyms?: string[] }[]
}

type ProviderResult = { status: 'ok'; data: Definition } | { status: 'not-found' } | { status: 'offline' }

async function freeDictionary(word: string): Promise<ProviderResult> {
  let res: Response
  try {
    res = await fetchWithTimeout(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`)
  } catch {
    return { status: 'offline' }
  }
  if (res.status === 404) return { status: 'not-found' }
  if (!res.ok) return { status: 'offline' }
  const entries = (await res.json()) as FdEntry[]
  if (!Array.isArray(entries) || !entries.length) return { status: 'not-found' }
  const phonetic = entries.find(e => e.phonetic)?.phonetic ?? entries.flatMap(e => e.phonetics ?? []).find(p => p.text)?.text ?? null
  const audio: Definition['audio'] = {}
  for (const p of entries.flatMap(e => e.phonetics ?? [])) {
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
  const meanings = [...byPos.values()].map(m => ({ ...m, synonyms: m.synonyms.slice(0, 8) }))
  return { status: 'ok', data: { headword: entries[0].word, phonetic, audio, meanings } }
}

// ---------- Tradução: MyMemory ----------

interface MyMemoryResponse {
  responseStatus?: number
  responseData?: { translatedText?: string }
  matches?: { segment?: string; translation?: string }[]
}

async function myMemory(text: string, target: TranslateTarget): Promise<MyMemoryResponse | null> {
  try {
    const res = await fetchWithTimeout(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=en|${target}`)
    if (!res.ok) return null
    return (await res.json()) as MyMemoryResponse
  } catch {
    return null
  }
}

function cleanTranslation(s: string): string {
  return s.replace(/\s+/g, ' ').replace(/^[\s"'“”.,;:]+|[\s"'“”.,;:]+$/g, '').trim()
}

async function translateWord(word: string, target: TranslateTarget): Promise<string[] | null> {
  const key = `tr:en>${target}:${word}`
  const hit = cacheGet<string[]>(key)
  if (hit) return hit.value
  const data = await myMemory(word, target)
  if (!data) return null
  const out: string[] = []
  const push = (t?: string) => {
    if (!t) return
    const c = cleanTranslation(t)
    if (!c || c.length > 60 || c.toLowerCase() === word) return
    if (c.includes('/') && c.split('/').some(p => out.includes(p.trim().toLowerCase()))) return
    if (/[A-Z]{4,}|MYMEMORY|QUERY LENGTH/i.test(c) && c === c.toUpperCase()) return
    if (!out.some(o => o.toLowerCase() === c.toLowerCase())) out.push(c.toLowerCase())
  }
  push(data.responseData?.translatedText)
  for (const m of data.matches ?? []) if ((m.segment ?? '').trim().toLowerCase() === word) push(m.translation)
  const result = out.slice(0, 4)
  cacheSet(key, result)
  return result
}

/** Tradução da frase inteira ("Traduzir a frase", como no desktop). */
export async function translateText(text: string, target: TranslateTarget | null): Promise<string | null> {
  if (!target) return null
  const clean = text.replace(/\s+/g, ' ').trim().slice(0, 480)
  if (!clean) return null
  const hash = await digestStringAsync(CryptoDigestAlgorithm.SHA1, clean)
  const key = `trs:en>${target}:${hash}`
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
  const add = (s: string) => {
    if (s.length >= 2 && !out.includes(s)) out.push(s)
  }
  const dbl = (s: string) => s.length > 2 && s[s.length - 1] === s[s.length - 2]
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

export async function lookup(raw: string, target: TranslateTarget | null): Promise<DictEntry> {
  const term = normalizeWord(raw)
  const base: DictEntry = { term, headword: term, phonetic: null, audio: {}, meanings: [], translations: [], status: 'not-found', fromCache: false }
  if (!term) return base

  let def: Definition | null = null
  let offline = false
  let fromCache = true
  for (const cand of candidates(term)) {
    const key = `def:en:${cand}`
    const hit = cacheGet<Definition | { notFound: true }>(key)
    if (hit) {
      if ('notFound' in hit.value) {
        if (Date.now() - hit.fetchedAt < NOT_FOUND_TTL) continue
      } else if (hit.value.audio) {
        def = hit.value
        break
      }
      // verbete guardado por uma versão antiga, sem as gravações: busca de novo se der
    }
    fromCache = false
    const r = await freeDictionary(cand)
    if (r.status === 'ok') {
      cacheSet(key, r.data)
      def = r.data
      break
    }
    if (r.status === 'offline') {
      offline = true
      if (hit && !('notFound' in hit.value)) {
        def = { ...hit.value, audio: {} }
        fromCache = true
      }
      break
    }
    cacheSet(key, { notFound: true })
  }

  const translations = target ? ((await translateWord(def?.headword ?? term, target)) ?? []) : []
  getDb().runSync('UPDATE vocabulary SET lookup_count = lookup_count + 1 WHERE term = ?', term)
  if (def) return { ...base, ...def, audio: def.audio ?? {}, translations, status: 'ok', fromCache }
  return { ...base, translations, status: offline ? 'offline' : 'not-found', fromCache }
}

/** "Limpar cache" dos Ajustes, como no desktop: definições e traduções guardadas. */
export function clearDictionaryCache(): void {
  getDb().runSync('DELETE FROM dictionary_cache')
}
