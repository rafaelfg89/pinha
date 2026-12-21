// Superfícies "ao vivo" da sessão de leitura fora do app:
// - iOS: Live Activity (tela de bloqueio + ilha dinâmica) e widgets acessórios.
// - Android 16+: Live Update (notificação promovida com ProgressStyle e chip na
//   barra de status); abaixo do 16, notificação contínua com cronômetro.
//
// O app chama só estas funções. A parte nativa (módulo local em
// modules/reading-live e o alvo de widget do iOS) é opcional: no Expo Go ou
// em plataformas sem suporte, tudo vira no-op e a sessão segue normal.

import { Platform } from 'react-native'

export type LivePhase = 'reading' | 'rest' | 'paused' | 'done'

export interface LiveSegment {
  kind: 'reading' | 'rest'
  /** Duração planejada do bloco, em segundos. */
  seconds: number
}

export interface LiveSurfaceState {
  sessionId: string
  /** Livro da sessão: os links do widget abrem /session/<bookId>. */
  bookId: string
  bookTitle: string
  bookAuthor: string | null
  /** Cor da capa (hex da paleta v2), usada na mini capa e no marcador. */
  coverColor: string
  mode: 'free' | 'pomodoro'
  phase: LivePhase
  /** Bloco atual (1-based) e total; no modo livre, 1 e 1. */
  block: number
  blocks: number
  /** Fim da fase atual (epoch ms) para a contagem regressiva; null no modo livre. */
  phaseEndsAt: number | null
  /** Início "efetivo" para a contagem progressiva (epoch ms, já descontando pausas). */
  countUpFrom: number
  /** Segundos lidos nesta sessão até agora (congelado quando pausado). */
  readSeconds: number
  /** Segundos lidos hoje, somando todas as sessões. */
  readSecondsToday: number
  /** Plano completo do pomodoro, na ordem; vazio no modo livre. */
  segments: LiveSegment[]
  /** Fração do plano já percorrida (0–1), para o marcador da barra. */
  planProgress: number
  currentPage: number | null
  pageCount: number | null
  /** Textos já traduzidos (a parte nativa não tem acesso ao catálogo de idiomas). */
  labels: {
    phase: string
    caption: string
    pause: string
    resume: string
    stop: string
    today: string
  }
}

export type LiveAction = 'pause' | 'resume' | 'stop'

interface NativeModule {
  start(state: LiveSurfaceState): Promise<void>
  update(state: LiveSurfaceState): Promise<void>
  end(): Promise<void>
  addActionListener?(cb: (e: { action: LiveAction; id: string }) => void): { remove(): void }
}

let native: NativeModule | null | undefined

function load(): NativeModule | null {
  if (native !== undefined) return native
  try {
    // Carregado sob demanda: o módulo só existe em builds de desenvolvimento/produção.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    native = (require('../../modules/reading-live') as { default?: NativeModule; ReadingLive?: NativeModule }).ReadingLive ?? null
  } catch {
    native = null
  }
  return native
}

export async function startLiveSurface(state: LiveSurfaceState): Promise<void> {
  try {
    await load()?.start(state)
  } catch {
    // A sessão continua mesmo se o sistema recusar a atividade.
  }
}

export async function updateLiveSurface(state: LiveSurfaceState): Promise<void> {
  try {
    await load()?.update(state)
  } catch {
    // idem
  }
}

/**
 * Botões Pausar/Continuar/Encerrar da Live Activity (iOS 17+, LiveActivityIntent,
 * sem abrir o app). No Android os botões abrem o link /session/<bookId>?action=…,
 * que a própria tela da sessão trata — por isso aqui só o iOS é ouvido.
 */
export function onLiveAction(cb: (action: LiveAction) => void): () => void {
  if (Platform.OS !== 'ios') return () => {}
  const sub = load()?.addActionListener?.(e => cb(e.action))
  return () => sub?.remove()
}

export async function endLiveSurface(): Promise<void> {
  try {
    await load()?.end()
  } catch {
    // idem
  }
}
