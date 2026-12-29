import { createTranslator, type Locale, type Messages, type Vars } from './core'
import { account } from './messages/account'
import { cloud } from './messages/cloud'
import { clubs } from './messages/clubs'
import { common } from './messages/common'
import { lookup } from './messages/lookup'
import { main } from './messages/main'
import { paper } from './messages/paper'
import { reader } from './messages/reader'
import { saved } from './messages/saved'
import { shell } from './messages/shell'
import { streak } from './messages/streak'

export * from './core'

const namespaces = [common, main, shell, reader, saved, paper, account, cloud, lookup, clubs, streak]

function merge(locale: Locale): Messages {
  const out: Messages = {}
  for (const ns of namespaces) {
    for (const [k, v] of Object.entries(ns[locale] as Messages)) {
      if (k in out) throw new Error(`i18n: chave duplicada "${k}"`)
      out[k] = v
    }
  }
  return out
}

const ALL: Record<Locale, Messages> = { 'pt-BR': merge('pt-BR'), en: merge('en'), es: merge('es') }
const translate = createTranslator(ALL)

/** Tradução com idioma explícito (main process, testes). */
export function tr(locale: Locale, key: string, vars?: Vars): string {
  return translate(locale, key, vars)
}

/** Chaves existentes no catálogo de referência (pt-BR), para conferência. */
export function allKeys(): string[] {
  return Object.keys(ALL['pt-BR'])
}
