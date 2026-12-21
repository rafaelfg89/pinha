/**
 * A lista fechada de eventos: o contrato entre os apps e o servidor.
 *
 * **Evento que não está aqui não entra**, e propriedade que não está aqui é
 * descartada antes de gravar. Nem um bug no app consegue mandar nome de
 * arquivo, trecho, nota ou palavra consultada.
 *
 * Só dois campos são texto: `title` e `author` de `book_reading_updated`
 * (decisão do dono do produto em 21/12/2026: as contas gratuitas geram dados
 * de leitura). Eles têm tamanho máximo e só entram com `requiresAccount`: conta
 * aberta e consentimento registrado, que os apps pedem no aceite dos termos.
 * Todo o resto continua enum, número com faixa ou booleano.
 *
 * Este arquivo é dado puro (sem Zod) de propósito: os apps copiam este mesmo
 * arquivo para validar antes de enfileirar, e o servidor monta o Zod a partir
 * dele (`ingest.ts`). Mudou a lista, sobe `EVENT_SCHEMA_VERSION` e atualiza
 * `docs/DADOS-E-RASTREAMENTO.md` na mesma entrega.
 *
 * Nomes em inglês, `objeto_ação_no_passado`, como no Bardofolk.
 */

export const EVENT_SCHEMA_VERSION = 2

export type PropSpec =
  | { type: 'enum'; values: readonly string[] }
  | { type: 'int'; min: number; max: number }
  | { type: 'bool' }
  /** Texto curto, limpo e cortado em `max` caracteres. Use só com `requiresAccount`. */
  | { type: 'text'; max: number; optional?: boolean }

export type EventSpec = {
  /** A pergunta de negócio que o evento responde. Evento sem pergunta não deveria existir. */
  answers: string
  props: Record<string, PropSpec>
  /** Só o servidor emite (o app que mandar é recusado). */
  serverOnly?: boolean
  /** Fala da leitura de alguém: só entra com sessão válida e consentimento da conta. */
  requiresAccount?: boolean
}

const e = (...values: string[]) => ({ type: 'enum', values }) as const
const int = (min: number, max: number) => ({ type: 'int', min, max }) as const
const bool = { type: 'bool' } as const
const text = (max: number, optional = false) => ({ type: 'text', max, optional }) as const

const FILE_FORMATS = ['pdf', 'epub', 'mobi', 'azw3', 'fb2', 'cbz', 'txt'] as const
const format = e(...FILE_FORMATS)
const kind = e('word', 'phrase')
const method = e('google', 'apple')

/** Códigos de falha, fechados. `error_code` livre seria um campo de texto disfarçado. */
export const ERROR_CODES = [
  'drm_protected',
  'unsupported_format',
  'corrupt_file',
  'too_large',
  'network',
  'timeout',
  'server_error',
  'quota_exceeded',
  'not_found',
  'permission_denied',
  'auth_cancelled',
  'auth_failed',
  'payment_cancelled',
  'payment_failed',
  'conflict',
  'unknown',
] as const
const errorCode = { error_code: e(...ERROR_CODES) }

export const SCREENS = [
  'welcome',
  'consent',
  'terms',
  'home',
  'library',
  'add_book',
  'reader',
  'dictionary',
  'saved_words',
  'stats',
  'settings',
  'privacy',
  'account',
  'login',
  'paywall',
  'cloud',
  'paper_book',
  'paper_notes',
  'reading_session',
  'finished',
] as const

export const EVENTS: Record<string, EventSpec> = {
  app_opened: { answers: 'Quantas pessoas usam o app, e com que tema', props: { theme: e('light', 'dark', 'sepia', 'system') } },
  analytics_consent_set: { answers: 'Quanta gente aceita as estatísticas', props: { granted: bool } },

  book_imported: {
    answers: 'Que livros entram, e por qual caminho',
    props: {
      format,
      method: e('file_picker', 'share', 'drag_drop', 'folder', 'cloud'),
      pages_bucket: e('1-50', '51-200', '201-500', '500+', 'unknown'),
      size_bucket: e('<1MB', '1-10MB', '10-50MB', '50MB+'),
      has_text_layer: bool,
    },
  },
  book_opened: {
    answers: 'A retomada funciona? Que formatos são lidos',
    props: {
      format,
      source: e('library', 'continue', 'share', 'cloud'),
      resumed: bool,
      progress_bucket: e('0', '1-25', '26-50', '51-75', '76-99', '100'),
    },
  },
  resume_back_to_start: { answers: 'Quantas retomadas erraram o lugar', props: {} },
  reading_session_ended: {
    answers: 'Quanto se lê por sessão',
    props: { format: e(...FILE_FORMATS, 'paper'), minutes: int(0, 600), pages_read: int(0, 5000) },
  },

  // Uma vez por dia no app, só os livros que mudaram desde o último envio.
  book_reading_updated: {
    answers: 'Que livros as pessoas leem, e até onde vão',
    requiresAccount: true,
    props: {
      title: text(200),
      author: text(120, true),
      medium: e('digital', 'paper'),
      status: e('want', 'reading', 'finished'),
      pages: int(0, 100_000),
      progress: int(0, 100),
      minutes: int(0, 1_000_000),
    },
  },
  // O retrato do dia: médias e quantidades, sem dizer que livros são.
  reading_profile_updated: {
    answers: 'Quanto e com que frequência se lê, e quantos livros cada um tem',
    requiresAccount: true,
    props: {
      books_total: int(0, 100_000),
      books_reading: int(0, 100_000),
      books_finished: int(0, 100_000),
      books_finished_year: int(0, 100_000),
      active_days_30: int(0, 30),
      minutes_30: int(0, 43_200),
      avg_minutes_active_day: int(0, 1_440),
      streak: int(0, 100_000),
      daily_goal_minutes: int(0, 1_440),
    },
  },

  word_looked_up: {
    answers: 'O dicionário é usado, e responde',
    props: { kind, result: e('found', 'not_found', 'error'), from_cache: bool },
  },
  word_saved: { answers: 'Quantas consultas viram estudo', props: { kind } },
  word_removed: { answers: 'Quantas palavras salvas são descartadas', props: { kind } },
  phrase_translated: { answers: 'A tradução de frase é usada', props: {} },
  reader_settings_changed: {
    answers: 'Que ajustes de leitura importam',
    props: { setting: e('font', 'size', 'theme', 'spacing', 'layout') },
  },
  screen_viewed: { answers: 'Por onde as pessoas andam no app', props: { screen: e(...SCREENS) } },

  signup_completed: { answers: 'Quantas contas novas, e por qual provedor', props: { method } },
  login_completed: { answers: 'Qual provedor as pessoas usam', props: { method } },
  logout: { answers: 'Quanta gente sai da conta', props: { method } },

  paywall_viewed: {
    answers: 'O que leva as pessoas à oferta do Pinha Nuvem',
    props: { trigger: e('upload', 'sync', 'settings', 'onboarding', 'quota') },
  },
  checkout_started: {
    answers: 'Quanto da oferta vira tentativa de compra',
    props: { period: e('monthly', 'yearly'), store: e('apple', 'google', 'microsoft') },
  },
  sync_completed: {
    answers: 'A sincronização funciona e é rápida',
    props: { changes: int(0, 100_000), conflicts: int(0, 100_000), duration_ms: int(0, 600_000) },
    serverOnly: true,
  },

  book_open_failed: { answers: 'Por que livros não abrem', props: errorCode },
  import_failed: { answers: 'Por que importações falham', props: errorCode },
  sync_failed: { answers: 'Por que a sincronização falha', props: errorCode },
  upload_failed: { answers: 'Por que envios para a nuvem falham', props: errorCode },
  login_failed: { answers: 'Por que entradas falham', props: errorCode },
  purchase_failed: { answers: 'Por que compras falham', props: errorCode },
  lookup_failed: { answers: 'Por que consultas ao dicionário falham', props: errorCode },
}

export const FAILURE_EVENTS = Object.keys(EVENTS).filter((n) => n.endsWith('_failed'))
