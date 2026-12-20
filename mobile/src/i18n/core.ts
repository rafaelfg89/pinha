// CÓPIA de ../../../src/shared/i18n/core.ts (desktop). Mantenha os dois iguais.
// Quando o código compartilhado virar um pacote do monorepo, este arquivo some.

// Módulo de idiomas próprio (sem biblioteca externa), usado pelo main e pelo renderer.
//
// - Mensagens com variáveis: "Página {page} de {total}".
// - Plural: chaves "<nome>_one" e "<nome>_other"; t('books', { count }) escolhe pela
//   regra do idioma (Intl.PluralRules).
// - O português (pt-BR) é a fonte: inglês e espanhol são tipados a partir dele, então
//   uma chave faltando quebra o typecheck.

export type Locale = 'pt-BR' | 'en' | 'es'
export type LanguageSetting = Locale | 'system'

export const LOCALES: { id: Locale; /** Nome no próprio idioma, para o seletor. */ native: string }[] = [
  { id: 'pt-BR', native: 'Português (Brasil)' },
  { id: 'en', native: 'English' },
  { id: 'es', native: 'Español' }
]

/** Mapeia o idioma do sistema ("pt-PT", "es-MX", "en-GB"…) para um idioma suportado. */
export function resolveLocale(setting: LanguageSetting | undefined, system: string | undefined): Locale {
  if (setting && setting !== 'system') return setting
  const s = (system ?? '').toLowerCase()
  if (s.startsWith('pt')) return 'pt-BR'
  if (s.startsWith('es')) return 'es'
  if (s.startsWith('en')) return 'en'
  return 'en'
}

export type Messages = Record<string, string>
export type Catalog<M extends Messages> = { 'pt-BR': M } & Record<Exclude<Locale, 'pt-BR'>, { [K in keyof M]: string }>
export type Vars = Record<string, string | number>

const pluralRules = new Map<Locale, Intl.PluralRules>()
/** Regra de reserva (CLDR) para motores sem Intl.PluralRules, como o Hermes no Android. */
function fallbackPlural(locale: Locale, n: number): string {
  const i = Math.floor(Math.abs(n))
  if (locale === 'pt-BR') return i === 0 || i === 1 ? 'one' : 'other'
  return n === 1 ? 'one' : 'other'
}
function pluralCategory(locale: Locale, n: number): string {
  if (typeof Intl === 'undefined' || typeof Intl.PluralRules !== 'function') return fallbackPlural(locale, n)
  let r = pluralRules.get(locale)
  if (!r) {
    r = new Intl.PluralRules(locale)
    pluralRules.set(locale, r)
  }
  return r.select(n)
}

export function format(template: string, vars?: Vars): string {
  if (!vars) return template
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m))
}

/** Cria uma função t() para um conjunto de catálogos já mesclados. */
export function createTranslator(all: Record<Locale, Messages>) {
  return function translate(locale: Locale, key: string, vars?: Vars): string {
    const msgs = all[locale] ?? all['pt-BR']
    let k = key
    if (vars && typeof vars.count === 'number') {
      const cat = pluralCategory(locale, vars.count)
      const withCat = `${key}_${cat}`
      if (withCat in msgs) k = withCat
      else if (`${key}_other` in msgs) k = `${key}_other`
    }
    const tpl = msgs[k] ?? all['pt-BR'][k] ?? key
    return format(tpl, vars)
  }
}

/** Formatação de números e datas no idioma escolhido. */
export function intlLocale(locale: Locale): string {
  return locale === 'en' ? 'en-US' : locale === 'es' ? 'es-ES' : 'pt-BR'
}
