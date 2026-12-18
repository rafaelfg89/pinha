import type { DictEntry } from '@shared/types'

let current: HTMLAudioElement | null = null

function voiceFor(lang: string): SpeechSynthesisVoice | undefined {
  const voices = speechSynthesis.getVoices()
  return (
    voices.find((v) => v.lang === lang && /natural|online/i.test(v.name)) ??
    voices.find((v) => v.lang === lang) ??
    voices.find((v) => v.lang.startsWith(lang.slice(0, 2)))
  )
}

/** Fala com as vozes do Windows (funciona offline). */
export function speak(text: string, lang = 'en-US', rate = 1): void {
  speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.lang = lang
  u.rate = rate
  const v = voiceFor(lang)
  if (v) u.voice = v
  speechSynthesis.speak(u)
}

export function stopSpeaking(): void {
  speechSynthesis.cancel()
  current?.pause()
}

/** Toca o áudio do dicionário (US/UK) e cai para a voz do sistema se não houver arquivo ou rede. */
export function pronounce(entry: DictEntry | null, word: string, accent: 'us' | 'uk', rate = 1): void {
  const url = entry?.audio[accent] ?? (accent === 'us' ? entry?.audio.other : undefined)
  const fallback = (): void => speak(entry?.headword ?? word, accent === 'us' ? 'en-US' : 'en-GB', rate === 1 ? 0.95 : 0.6)
  if (!url) return fallback()
  current?.pause()
  const a = new Audio(url)
  a.playbackRate = rate
  a.preservesPitch = true
  current = a
  a.play().catch(fallback)
}

// As vozes carregam de forma assíncrona no Chromium.
if (typeof speechSynthesis !== 'undefined') speechSynthesis.getVoices()
