import { createContext, useContext, useEffect, useMemo } from 'react'
import { intlLocale, resolveLocale, tr, type Locale, type Vars } from '@shared/i18n'
import { useQuery } from './lib/store'

// Idioma atual em nível de módulo, para funções fora de componentes (format.ts).
// É atualizado pelo I18nProvider antes de renderizar os filhos.
let current: Locale = resolveLocale('system', navigator.language)

/** Tradução no idioma atual. Em componentes, prefira `useI18n().t` (re-renderiza ao trocar). */
export function t(key: string, vars?: Vars): string {
  return tr(current, key, vars)
}
export function getLocale(): Locale {
  return current
}
/** Locale para Intl/toLocaleDateString ("pt-BR", "en-US", "es-ES"). */
export function getIntlLocale(): string {
  return intlLocale(current)
}

interface I18n {
  locale: Locale
  t: (key: string, vars?: Vars) => string
}
const Ctx = createContext<I18n>({ locale: current, t })

export function I18nProvider({ children }: { children: React.ReactNode }): React.ReactNode {
  const { data } = useQuery('settings', () => window.folio.settings.get())
  const locale = resolveLocale(data?.language, navigator.language)
  current = locale
  useEffect(() => {
    // O leitor de tela usa o atributo lang para escolher a voz e a pronúncia.
    document.documentElement.lang = intlLocale(locale)
  }, [locale])
  const value = useMemo<I18n>(() => ({ locale, t: (k, v) => tr(locale, k, v) }), [locale])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useI18n(): I18n {
  return useContext(Ctx)
}
