// Props (JSON) que o app manda para a Live Activity e para o widget da tela de
// bloqueio do iOS. Datas vão como epoch ms: o runtime dos widgets só recebe JSON.

export type ActivityPhaseKind = 'reading' | 'rest' | 'paused' | 'done'

export interface ActivityBarSegment {
  kind: 'reading' | 'rest'
  status: 'done' | 'current' | 'next'
}

export interface ActivityPhaseView {
  kind: ActivityPhaseKind
  /** "Leitura · bloco 2 de 4" */
  label: string
  /** "para o descanso" */
  caption: string
  /** Intervalo do relógio (epoch ms); null mostra `staticTime` parado. */
  timerStart: number | null
  timerEnd: number | null
  countsDown: boolean
  staticTime: string
  /** Plano do pomodoro; vazio no modo livre. */
  bar: ActivityBarSegment[]
  /** Intervalo do segmento atual (para a parte em brasa andar sozinha). */
  barStart: number | null
  barEnd: number | null
  /** Fração do segmento atual quando parado (pausa). */
  barFraction: number
}

export interface ReadingActivityProps {
  bookTitle: string
  bookAuthor: string
  coverColor: string
  spineColor: string
  today: string
  pauseLabel: string
  resumeLabel: string
  stopLabel: string
  /** Fração de páginas lidas (modo livre); -1 quando não se sabe. */
  pageProgress: number
  now: ActivityPhaseView
  /**
   * A fase seguinte, já calculada. Quando a fase atual acaba sem o app
   * atualizar (app suspenso), o sistema marca o conteúdo como velho
   * (staleDate = fim da fase) e a atividade passa a mostrar esta.
   */
  next: ActivityPhaseView | null
}

export type LockScreenWidgetKind = 'idle' | ActivityPhaseKind

export interface LockScreenWidgetProps {
  kind: LockScreenWidgetKind
  /** "Leitura · 2 de 4" */
  label: string
  /** "Leitura" (linha única do widget em linha) */
  word: string
  bookTitle: string
  timerStart: number | null
  timerEnd: number | null
  countsDown: boolean
  staticTime: string
  /** Progresso parado do anel (0–1), quando não há relógio correndo. */
  ringFraction: number
  /** Link aberto ao tocar no widget. */
  url: string
}
