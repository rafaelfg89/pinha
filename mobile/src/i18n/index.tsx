import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import { getLocales } from 'expo-localization'
import { Storage } from 'expo-sqlite/kv-store'
import { accountMessages } from './accountMessages'
import { clubMessages } from './clubMessages'
import { cloudMessages } from './cloudMessages'
import { createTranslator, intlLocale, resolveLocale, type LanguageSetting, type Locale, type Vars } from './core'
import { messages } from './messages'

export { LOCALES, intlLocale, type LanguageSetting, type Locale } from './core'

const translate = createTranslator({
  'pt-BR': { ...messages['pt-BR'], ...accountMessages['pt-BR'], ...cloudMessages['pt-BR'], ...clubMessages['pt-BR'] },
  en: { ...messages.en, ...accountMessages.en, ...cloudMessages.en, ...clubMessages.en },
  es: { ...messages.es, ...accountMessages.es, ...cloudMessages.es, ...clubMessages.es },
})
const STORAGE_KEY = 'language'

function deviceTag(): string | undefined {
  return getLocales()[0]?.languageTag
}

function readSetting(): LanguageSetting {
  const v = Storage.getItemSync(STORAGE_KEY)
  return v === 'pt-BR' || v === 'en' || v === 'es' ? v : 'system'
}

interface I18n {
  locale: Locale
  setting: LanguageSetting
  setLanguage: (s: LanguageSetting) => void
  t: (key: string, vars?: Vars) => string
}

const Ctx = createContext<I18n | null>(null)

/** Idioma do app: escolha salva no aparelho ou, por padrão, o idioma do sistema. */
export function I18nProvider({ children }: { children: ReactNode }) {
  const [setting, setSetting] = useState<LanguageSetting>(readSetting)
  const locale = resolveLocale(setting, deviceTag())
  const value = useMemo<I18n>(
    () => ({
      locale,
      setting,
      setLanguage: s => {
        Storage.setItemSync(STORAGE_KEY, s)
        setSetting(s)
      },
      t: (key, vars) => translate(locale, key, vars),
    }),
    [locale, setting],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useI18n(): I18n {
  const v = useContext(Ctx)
  if (!v) throw new Error('useI18n precisa estar dentro de <I18nProvider>')
  return v
}

/** Para `accessibilityLanguage`: o leitor de tela pronuncia no idioma certo. */
export const a11yLanguage = (l: Locale) => intlLocale(l)
