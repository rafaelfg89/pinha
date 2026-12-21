/**
 * Formatação para a tela, em pt-BR. Funções puras, com teste.
 */

const int = new Intl.NumberFormat('pt-BR')
const pct = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 0 })
export const plural = (n: number, one: string, many: string) => `${int.format(n)} ${n === 1 ? one : many}`
const dec = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })

export const formatInt = (n: number) => int.format(n)
export const formatPercent = (ratio: number | null) => (ratio === null ? '—' : pct.format(ratio))
export const formatDecimal = (n: number) => dec.format(n)

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${dec.format(value)} ${units[unit]}`
}

export function formatMoney(cents: number, currency: string): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency }).format(cents / 100)
}

/**
 * Lê data da API. As consultas de SQL direto devolvem o texto do Postgres
 * (`2026-12-20 21:21:56.164749+00`), que o `Date` do navegador recusa por
 * causa do espaço e do fuso de dois dígitos; as do Drizzle, ISO. Aceita os dois.
 */
export function parseDate(value: string): Date {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return new Date(`${value}T12:00:00`)
  return new Date(value.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00'))
}

export function formatDate(iso: string): string {
  const d = parseDate(iso)
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })
}

export function formatDateTime(iso: string): string {
  const d = parseDate(iso)
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}

/** Os nomes que o backoffice mostra para as chaves estáveis da API. */
export const LABELS: Record<string, string> = {
  app_opened: 'Abriu o app',
  book_imported: 'Importou livro',
  book_opened: 'Abriu livro',
  word_looked_up: 'Consultou palavra',
  read_5_minutes: 'Leu 5 min',
  reading_session_ended: 'Sessão de leitura',
  book_reading_updated: 'Atualizou livro',
  reading_profile_updated: 'Atualizou hábitos',
  word_saved: 'Salvou palavra',
  word_removed: 'Removeu palavra',
  phrase_translated: 'Traduziu frase',
  reader_settings_changed: 'Ajustou leitura',
  resume_back_to_start: 'Voltou ao início',
  paywall_viewed: 'Viu a oferta',
  checkout_started: 'Começou a compra',
  signup_completed: 'Criou conta',
  login_completed: 'Entrou',
  logout: 'Saiu',
  sync_completed: 'Sincronizou',
  book_open_failed: 'Livro não abriu',
  import_failed: 'Importação falhou',
  sync_failed: 'Sync falhou',
  upload_failed: 'Envio falhou',
  login_failed: 'Entrada falhou',
  purchase_failed: 'Compra falhou',
  lookup_failed: 'Consulta falhou',
  apple: 'App Store',
  google: 'Google Play',
  microsoft: 'Microsoft Store',
  ios: 'iOS',
  android: 'Android',
  windows: 'Windows',
  web: 'Web',
}

export const label = (key: string) => LABELS[key] ?? key
