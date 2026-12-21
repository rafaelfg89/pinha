// Textos curtos que o iOS precisa para fases que ainda não chegaram (a próxima
// fase da Live Activity e as entradas futuras da linha do tempo dos widgets da
// tela de bloqueio). A fase atual sempre usa os textos que o app manda prontos.
//
// O idioma segue a mesma regra do app: a escolha salva em "language"
// (expo-sqlite/kv-store) ou, sem escolha, o idioma do sistema.

import { getLocales } from 'expo-localization'
import { Storage } from 'expo-sqlite/kv-store'

type Locale = 'pt-BR' | 'en' | 'es'

interface PhaseTexts {
  reading: string
  readingShort: string
  rest: string
  readingFree: string
  restWord: string
  paused: string
  done: string
  untilRest: string
  untilEnd: string
  untilReading: string
  idle: string
}

const TEXTS: Record<Locale, PhaseTexts> = {
  'pt-BR': {
    reading: 'Leitura · bloco {block} de {blocks}',
    readingShort: 'Leitura · {block} de {blocks}',
    rest: 'Descanso · {min} min',
    readingFree: 'Leitura',
    restWord: 'Descanso',
    paused: 'Em pausa',
    done: 'Sessão concluída',
    untilRest: 'para o descanso',
    untilEnd: 'para terminar',
    untilReading: 'para voltar a ler',
    idle: 'Que tal umas páginas?',
  },
  en: {
    reading: 'Reading · block {block} of {blocks}',
    readingShort: 'Reading · {block} of {blocks}',
    rest: 'Break · {min} min',
    readingFree: 'Reading',
    restWord: 'Break',
    paused: 'Paused',
    done: 'Session complete',
    untilRest: 'until your break',
    untilEnd: 'until the end',
    untilReading: 'until reading again',
    idle: 'Time for a few pages?',
  },
  es: {
    reading: 'Lectura · bloque {block} de {blocks}',
    readingShort: 'Lectura · {block} de {blocks}',
    rest: 'Descanso · {min} min',
    readingFree: 'Lectura',
    restWord: 'Descanso',
    paused: 'En pausa',
    done: 'Sesión terminada',
    untilRest: 'para el descanso',
    untilEnd: 'para terminar',
    untilReading: 'para volver a leer',
    idle: '¿Unas páginas?',
  },
}

function currentLocale(): Locale {
  let saved: string | null = null
  try {
    saved = Storage.getItemSync('language')
  } catch {
    saved = null
  }
  if (saved === 'pt-BR' || saved === 'en' || saved === 'es') return saved
  const tag = (getLocales()[0]?.languageTag ?? '').toLowerCase()
  if (tag.startsWith('pt')) return 'pt-BR'
  if (tag.startsWith('es')) return 'es'
  return 'en'
}

function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m))
}

export function phaseTexts() {
  const texts = TEXTS[currentLocale()]
  return {
    reading: (block: number, blocks: number) => fill(texts.reading, { block, blocks }),
    readingShort: (block: number, blocks: number) => fill(texts.readingShort, { block, blocks }),
    rest: (seconds: number) => fill(texts.rest, { min: Math.round(seconds / 60) }),
    readingFree: texts.readingFree,
    restWord: texts.restWord,
    paused: texts.paused,
    done: texts.done,
    untilRest: texts.untilRest,
    untilEnd: texts.untilEnd,
    untilReading: texts.untilReading,
    idle: texts.idle,
  }
}
