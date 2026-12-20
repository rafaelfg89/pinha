import { app } from 'electron'
import { resolveLocale, tr, type Locale, type Vars } from '@shared/i18n'
import { getSettings } from './services/settings'

/** Idioma atual do app (ajuste do usuário ou idioma do Windows). */
export function currentLocale(): Locale {
  return resolveLocale(getSettings().language, app.getLocale())
}

export function t(key: string, vars?: Vars): string {
  return tr(currentLocale(), key, vars)
}

/** Idioma de destino da tradução no dicionário, ou null para não traduzir. */
export function translationTarget(): 'pt-BR' | 'es' | null {
  const s = getSettings()
  if (s.translateTo === 'none') return null
  if (s.translateTo === 'pt-BR' || s.translateTo === 'es') return s.translateTo
  const ui = currentLocale()
  return ui === 'en' ? null : ui
}
