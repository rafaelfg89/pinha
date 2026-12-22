// Android: monta o conteúdo da notificação "ao vivo" e entrega ao módulo Kotlin
// (ReadingLiveModule). No Android 16+ ela vira Live Update (ProgressStyle + chip
// na barra de status); abaixo disso, notificação contínua com cronômetro.
//
// Sem serviço em primeiro plano, o app pode estar suspenso quando a fase muda.
// Por isso o app manda também as próximas fases já montadas, com a hora de
// cada uma; o Kotlin agenda um alarme e troca a notificação sozinho.

import { Linking } from 'react-native'
import { phaseTexts } from './phaseNames'
import { blockOfSegment, clip, formatClock, linkId, pageProgress, parseSessionActionUrl, planPosition, sessionUrl } from './surfaceModel'
import type { LiveAction, LiveActionEvent, LiveSurfaceState, LiveSubscription, ReadingLiveSurface } from './types'

const EMBER = '#E25A10'
const SAGE = '#9AAE8E'
const FOREST = '#223D31'

/** Limites recomendados para Live Updates (título e texto). */
const TITLE_MAX = 30
const TEXT_MAX = 40
/** Depois do fim do plano, a notificação de "concluída" some sozinha. */
const DONE_TIMEOUT_MS = 30 * 60 * 1000

export interface AndroidNotificationAction {
  action: LiveAction
  label: string
  url: string
}

export interface AndroidProgressSegment {
  length: number
  color: string
}

/** O que o Kotlin recebe (LivePayload.kt lê estes campos do JSON). */
export interface AndroidNotificationPayload {
  title: string
  text: string
  subText: string | null
  /** 'reading' | 'rest' | 'paused' | 'done' — escolhe ícones. */
  phase: string
  ongoing: boolean
  /** Pede promoção a Live Update (Android 16+). */
  promote: boolean
  accentColor: string
  /** Base do cronômetro (epoch ms) ou null para sem cronômetro. */
  chronometerBase: number | null
  countDown: boolean
  /** Texto curto do chip (≤ 7 caracteres); só quando não há cronômetro correndo. */
  criticalText: string | null
  showProgress: boolean
  progress: number
  progressMax: number
  segments: AndroidProgressSegment[]
  contentUrl: string
  actions: AndroidNotificationAction[]
  /** Some sozinha depois deste tempo (ms); null = fica até o app tirar. */
  timeoutAfterMs: number | null
}

export interface AndroidSchedule {
  current: AndroidNotificationPayload
  /** Fases seguintes, na ordem, com a hora (epoch ms) em que entram. */
  upcoming: { at: number; payload: AndroidNotificationPayload }[]
}

export interface NativeReadingLive {
  /** JSON de AndroidSchedule. */
  show(scheduleJson: string): Promise<void>
  dismiss(): Promise<void>
  canPostPromotedNotifications(): boolean
}

function actionsFor(state: LiveSurfaceState): AndroidNotificationAction[] {
  if (state.phase === 'done') return []
  const first: AndroidNotificationAction =
    state.phase === 'reading'
      ? { action: 'pause', label: state.labels.pause, url: sessionUrl(linkId(state), 'pause', state.sessionId) }
      : // No descanso, "retomar" volta a ler agora; na pausa, continua de onde parou.
        { action: 'resume', label: state.labels.resume, url: sessionUrl(linkId(state), 'resume', state.sessionId) }
  // A chave da sessão vai junto: a tela só obedece sem perguntar a quem a conhece (B10).
  return [first, { action: 'stop', label: state.labels.stop, url: sessionUrl(linkId(state), 'stop', state.sessionId) }]
}

export function buildAndroidPayload(state: LiveSurfaceState): AndroidNotificationPayload {
  const running = state.phase === 'reading' || state.phase === 'rest'
  const done = state.phase === 'done'

  let chronometerBase: number | null = null
  let countDown = false
  if (running && state.mode === 'pomodoro' && state.phaseEndsAt !== null) {
    chronometerBase = state.phaseEndsAt
    countDown = true
  } else if (running && state.mode === 'free') {
    chronometerBase = state.countUpFrom
  }

  // Barra: plano do pomodoro em segmentos (leitura em brasa, descanso em sálvia);
  // no modo livre, as páginas lidas, quando o livro tem total de páginas.
  let segments: AndroidProgressSegment[] = []
  let progress = 0
  let progressMax = 0
  if (state.mode === 'pomodoro' && state.segments.length > 0) {
    segments = state.segments.map(s => ({ length: Math.max(1, Math.round(s.seconds)), color: s.kind === 'reading' ? EMBER : SAGE }))
    progressMax = segments.reduce((sum, s) => sum + s.length, 0)
    progress = Math.round(Math.max(0, Math.min(1, state.planProgress)) * progressMax)
  } else {
    const pages = pageProgress(state)
    if (pages !== null && state.pageCount) {
      progressMax = state.pageCount
      progress = Math.round(pages * state.pageCount)
      segments = [{ length: progressMax, color: EMBER }]
    }
  }

  return {
    title: clip(state.labels.phase, TITLE_MAX),
    text: clip(state.bookTitle, TEXT_MAX),
    subText: state.labels.today || null,
    phase: state.phase,
    ongoing: !done,
    promote: !done,
    accentColor: state.phase === 'rest' ? FOREST : EMBER,
    chronometerBase,
    countDown,
    // Com o cronômetro correndo, o chip mostra o tempo sozinho (e vai contando).
    criticalText: running || done ? null : formatClock(state.readSeconds).slice(0, 7),
    showProgress: progressMax > 0,
    progress,
    progressMax,
    segments,
    contentUrl: sessionUrl(linkId(state)),
    actions: actionsFor(state),
    timeoutAfterMs: done ? DONE_TIMEOUT_MS : null,
  }
}

/** Estado simulado de cada fase futura do pomodoro, se a sessão seguir sem pausa. */
export function buildAndroidSchedule(state: LiveSurfaceState): AndroidSchedule {
  const current = buildAndroidPayload(state)
  const position = planPosition(state)
  if (!position || position.endsAt === null) return { current, upcoming: [] }

  const texts = phaseTexts()
  const total = position.totalSeconds
  const upcoming: AndroidSchedule['upcoming'] = []
  let elapsedPlan = 0
  for (let i = 0; i <= position.index; i++) elapsedPlan += state.segments[i].seconds
  let readSeconds = state.readSeconds + (position.segment.kind === 'reading' ? Math.max(0, (position.endsAt - Date.now()) / 1000) : 0)
  let start = position.endsAt

  for (let i = position.index + 1; i < state.segments.length; i++) {
    const segment = state.segments[i]
    const end = start + segment.seconds * 1000
    const block = blockOfSegment(i)
    const future: LiveSurfaceState = {
      ...state,
      phase: segment.kind,
      block,
      phaseEndsAt: end,
      readSeconds: Math.round(readSeconds),
      planProgress: total ? elapsedPlan / total : 0,
      labels: {
        ...state.labels,
        phase: segment.kind === 'reading' ? texts.reading(block, state.blocks) : texts.rest(segment.seconds),
        caption: '',
        // O "lidos hoje" do app ficaria velho; nas fases futuras a linha some.
        today: '',
      },
    }
    upcoming.push({ at: start, payload: buildAndroidPayload(future) })
    if (segment.kind === 'reading') readSeconds += segment.seconds
    elapsedPlan += segment.seconds
    start = end
  }

  const finished: LiveSurfaceState = {
    ...state,
    phase: 'done',
    block: state.blocks,
    phaseEndsAt: null,
    readSeconds: Math.round(readSeconds),
    planProgress: 1,
    labels: { ...state.labels, phase: texts.done, caption: '', today: '' },
  }
  upcoming.push({ at: start, payload: buildAndroidPayload(finished) })
  return { current, upcoming }
}

let initialUrlChecked = false

function listenToActionLinks(listener: (event: LiveActionEvent) => void): LiveSubscription {
  const handle = (url: string | null | undefined) => {
    const parsed = url ? parseSessionActionUrl(url) : null
    if (parsed) listener({ action: parsed.action, id: parsed.id, key: parsed.key })
  }
  const subscription = Linking.addEventListener('url', ({ url }) => handle(url))
  // App aberto do zero por um botão da notificação: o link chega como URL inicial.
  if (!initialUrlChecked) {
    initialUrlChecked = true
    Linking.getInitialURL()
      .then(handle)
      .catch(() => {})
  }
  return subscription
}

export function createAndroidSurface(native: NativeReadingLive): ReadingLiveSurface & { canPostPromotedNotifications(): boolean } {
  const show = (state: LiveSurfaceState) => native.show(JSON.stringify(buildAndroidSchedule(state)))
  return {
    start: show,
    update: show,
    end: () => native.dismiss(),
    addActionListener: listenToActionLinks,
    canPostPromotedNotifications: () => {
      try {
        return native.canPostPromotedNotifications()
      } catch {
        return false
      }
    },
  }
}
