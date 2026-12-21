import { useI18n } from '@/i18n'
import type { TranslateTarget } from './dictionary'
import { settings, useSetting } from './settings'

/**
 * Idioma para o qual o dicionário traduz (mesmo cálculo do desktop), ou null.
 * 'auto' segue o idioma do app; com o app em inglês não há tradução.
 */
export function useTranslationTarget(): TranslateTarget | null {
  const { locale } = useI18n()
  const pref = useSetting(settings.translateTo)
  if (pref === 'none') return null
  if (pref === 'pt-BR' || pref === 'es') return pref
  return locale === 'en' ? null : locale
}
