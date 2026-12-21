import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio'
import * as Speech from 'expo-speech'
import type { DictEntry } from '@/data/dictionary'

// Pronúncia — mesmo comportamento do desktop (src/renderer/src/lib/speech.ts):
// toca a gravação do dicionário (US ou UK); "0.5×" é a mesma gravação na metade
// da velocidade, mantendo o tom. Sem gravação ou sem rede, cai para a voz do
// sistema (0,95 na velocidade normal, 0,6 na lenta). Funciona com o aparelho no silencioso.

const LOAD_TIMEOUT = 4000

let current: AudioPlayer | null = null
let stopCurrent: (() => void) | null = null
let modeReady = false

function ensureMode() {
  if (modeReady) return
  modeReady = true
  void setAudioModeAsync({ playsInSilentMode: true }).catch(() => {})
}

/** Fala com a voz do sistema (funciona offline). */
export function speak(text: string, lang = 'en-US', rate = 1): void {
  stopSpeaking()
  Speech.speak(text, { language: lang, rate })
}

export function stopSpeaking(): void {
  void Speech.stop()
  stopCurrent?.()
}

/** Toca o áudio do dicionário e cai para a voz do sistema se não houver arquivo ou rede. */
export function pronounce(entry: DictEntry | null, word: string, accent: 'us' | 'uk', rate = 1): void {
  const url = entry?.audio[accent] ?? (accent === 'us' ? entry?.audio.other : undefined)
  const fallback = () => speak(entry?.headword ?? word, accent === 'us' ? 'en-US' : 'en-GB', rate === 1 ? 0.95 : 0.6)
  if (!url) return fallback()
  stopSpeaking()
  ensureMode()

  const player = createAudioPlayer(url)
  current = player
  let started = false
  let done = false
  const cleanup = () => {
    if (done) return
    done = true
    clearTimeout(timer)
    sub.remove()
    try {
      player.remove()
    } catch {
      // já liberado
    }
    if (current === player) {
      current = null
      stopCurrent = null
    }
  }
  stopCurrent = cleanup
  const timer = setTimeout(() => {
    if (!started) {
      cleanup()
      fallback()
    }
  }, LOAD_TIMEOUT)
  const sub = player.addListener('playbackStatusUpdate', s => {
    if (s.error) {
      const failedBeforeStart = !started
      cleanup()
      if (failedBeforeStart) fallback()
      return
    }
    if (s.isLoaded && !started) {
      started = true
      player.shouldCorrectPitch = true
      player.setPlaybackRate(rate, 'high')
      player.play()
    }
    if (s.didJustFinish) cleanup()
  })
}
