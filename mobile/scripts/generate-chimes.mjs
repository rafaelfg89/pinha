// Gera os sons curtos das fases do cronômetro de leitura (assets/sounds/*.wav).
//
// Sons originais, sintetizados aqui: notas senoidais com parciais de sino e
// decaimento suave, para avisar sem assustar. WAV PCM 16 bits, mono, 44,1 kHz
// (formato aceito pelo iOS e pelo Android para sons de notificação).
//
// Uso: node scripts/generate-chimes.mjs

import { Buffer } from 'node:buffer'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SAMPLE_RATE = 44100
const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'sounds')

// Notas (Hz)
const C5 = 523.25
const E5 = 659.25
const G5 = 783.99
const A5 = 880.0
const C6 = 1046.5

// Parciais do "sino": proporção de frequência, volume relativo e quanto mais rápido some.
const PARTIALS = [
  { ratio: 1, gain: 1, decay: 1 },
  { ratio: 2, gain: 0.32, decay: 1.6 },
  { ratio: 3.01, gain: 0.12, decay: 2.4 },
  { ratio: 4.17, gain: 0.05, decay: 3.2 },
]

/** Uma nota de sino: ataque curto e decaimento exponencial. */
function bell(buffer, { freq, start, length, gain, decay }) {
  const from = Math.round(start * SAMPLE_RATE)
  const count = Math.round(length * SAMPLE_RATE)
  const attack = Math.round(0.012 * SAMPLE_RATE)
  for (let i = 0; i < count && from + i < buffer.length; i++) {
    const t = i / SAMPLE_RATE
    const env = (i < attack ? i / attack : 1) * Math.exp(-t * decay)
    let sample = 0
    for (const p of PARTIALS) sample += p.gain * Math.exp(-t * decay * (p.decay - 1)) * Math.sin(2 * Math.PI * freq * p.ratio * t)
    buffer[from + i] += sample * env * gain
  }
}

function render(seconds, notes) {
  const buffer = new Float64Array(Math.round(seconds * SAMPLE_RATE))
  for (const note of notes) bell(buffer, note)
  // Normaliza com folga (pico em -6 dBFS) e aplica um fade final de 40 ms.
  let peak = 0
  for (const v of buffer) peak = Math.max(peak, Math.abs(v))
  const scale = peak > 0 ? 0.5 / peak : 0
  const fade = Math.round(0.04 * SAMPLE_RATE)
  for (let i = 0; i < buffer.length; i++) {
    const tail = buffer.length - i
    buffer[i] *= scale * (tail < fade ? tail / fade : 1)
  }
  return buffer
}

function toWav(samples) {
  const dataSize = samples.length * 2
  const out = Buffer.alloc(44 + dataSize)
  out.write('RIFF', 0)
  out.writeUInt32LE(36 + dataSize, 4)
  out.write('WAVE', 8)
  out.write('fmt ', 12)
  out.writeUInt32LE(16, 16) // tamanho do bloco fmt
  out.writeUInt16LE(1, 20) // PCM
  out.writeUInt16LE(1, 22) // mono
  out.writeUInt32LE(SAMPLE_RATE, 24)
  out.writeUInt32LE(SAMPLE_RATE * 2, 28) // bytes por segundo
  out.writeUInt16LE(2, 32) // bytes por amostra
  out.writeUInt16LE(16, 34) // bits por amostra
  out.write('data', 36)
  out.writeUInt32LE(dataSize, 40)
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]))
    out.writeInt16LE(Math.round(v * 32767), 44 + i * 2)
  }
  return out
}

const CHIMES = {
  // Começo da leitura: duas notas subindo (dó → sol), convite para começar.
  reading_start: render(1.0, [
    { freq: C5, start: 0, length: 1.0, gain: 0.8, decay: 4.2 },
    { freq: G5, start: 0.16, length: 0.84, gain: 0.9, decay: 3.6 },
  ]),
  // Começo do descanso: duas notas descendo (lá → mi), mais macias.
  rest_start: render(1.1, [
    { freq: A5, start: 0, length: 1.1, gain: 0.7, decay: 4.4 },
    { freq: E5, start: 0.2, length: 0.9, gain: 0.85, decay: 3.2 },
  ]),
  // Fim da sessão: arpejo curto (dó, mi, sol, dó) que se resolve devagar.
  session_done: render(1.2, [
    { freq: C5, start: 0, length: 1.2, gain: 0.6, decay: 3.4 },
    { freq: E5, start: 0.12, length: 1.08, gain: 0.6, decay: 3.4 },
    { freq: G5, start: 0.24, length: 0.96, gain: 0.65, decay: 3.2 },
    { freq: C6, start: 0.36, length: 0.84, gain: 0.55, decay: 3.4 },
  ]),
}

mkdirSync(OUT_DIR, { recursive: true })
for (const [name, samples] of Object.entries(CHIMES)) {
  const file = join(OUT_DIR, `${name}.wav`)
  writeFileSync(file, toWav(samples))
  console.log(`${file} (${(samples.length / SAMPLE_RATE).toFixed(2)} s)`)
}
