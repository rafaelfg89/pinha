// iOS: Live Activity (tela de bloqueio + ilha dinâmica) e widgets acessórios da
// tela de bloqueio, com expo-widgets. Só é carregado quando o módulo nativo
// ExpoWidgets existe (build de desenvolvimento/produção; nunca no Expo Go).

import { addUserInteractionListener, type LiveActivity } from 'expo-widgets'
import { phaseTexts } from './phaseNames'
import { darken, formatClock, linkId, pageProgress, planPosition, sessionUrl, type PlanPosition } from './surfaceModel'
import type { LiveAction, LiveActionEvent, LiveSurfaceState, LiveSubscription, ReadingLiveSurface } from './types'
import ReadingLockScreen from './widgets/ReadingLockScreenWidget'
import ReadingSessionActivity from './widgets/ReadingSessionActivity'
import type { ActivityBarSegment, ActivityPhaseView, LockScreenWidgetProps, ReadingActivityProps } from './widgets/widgetProps'

/** Contagem progressiva do modo livre: o relógio sobe a partir de `countUpFrom`. */
const COUNT_UP_SPAN_MS = 24 * 60 * 60 * 1000
/** Depois do fim do plano, o widget volta ao estado de espera. */
const IDLE_AFTER_DONE_MS = 30 * 60 * 1000

function barFor(state: LiveSurfaceState, currentIndex: number, allDone: boolean): ActivityBarSegment[] {
  return state.segments.map((s, i) => ({
    kind: s.kind,
    status: allDone || i < currentIndex ? 'done' : i === currentIndex ? 'current' : 'next',
  }))
}

/** Segundos que faltam no segmento atual quando a sessão está parada. */
function remainingWhenStopped(state: LiveSurfaceState, position: PlanPosition): number {
  const elapsed = state.planProgress * position.totalSeconds
  let segmentEnd = 0
  for (let i = 0; i <= position.index; i++) segmentEnd += state.segments[i].seconds
  return Math.max(0, Math.min(position.segment.seconds, segmentEnd - elapsed))
}

function currentView(state: LiveSurfaceState, position: PlanPosition | null): ActivityPhaseView {
  const base = {
    kind: state.phase,
    label: state.labels.phase,
    caption: state.labels.caption,
    timerStart: null as number | null,
    timerEnd: null as number | null,
    countsDown: true,
    staticTime: formatClock(state.readSeconds),
    bar: [] as ActivityBarSegment[],
    barStart: null as number | null,
    barEnd: null as number | null,
    barFraction: 0,
  }
  if (!position) {
    // Modo livre: relógio corrido (ou parado na pausa).
    if (state.phase === 'reading') return { ...base, timerStart: state.countUpFrom, timerEnd: state.countUpFrom + COUNT_UP_SPAN_MS, countsDown: false }
    return base
  }
  const allDone = state.phase === 'done'
  const bar = barFor(state, position.index, allDone)
  if (position.startsAt !== null && position.endsAt !== null) {
    return { ...base, bar, timerStart: position.startsAt, timerEnd: position.endsAt, barStart: position.startsAt, barEnd: position.endsAt }
  }
  if (allDone) return { ...base, bar, barFraction: 1 }
  const remaining = remainingWhenStopped(state, position)
  return { ...base, bar, staticTime: formatClock(remaining), barFraction: 1 - remaining / Math.max(1, position.segment.seconds) }
}

/** A fase depois da atual, para quando a atual acabar sem o app atualizar. */
function nextView(state: LiveSurfaceState, position: PlanPosition | null): ActivityPhaseView | null {
  if (!position || position.endsAt === null) return null
  const texts = phaseTexts()
  const nextIndex = position.index + 1
  if (nextIndex >= state.segments.length) {
    const remainingRead = position.segment.kind === 'reading' ? (position.endsAt - Date.now()) / 1000 : 0
    return {
      kind: 'done',
      label: texts.done,
      caption: '',
      timerStart: null,
      timerEnd: null,
      countsDown: true,
      staticTime: formatClock(state.readSeconds + Math.max(0, remainingRead)),
      bar: barFor(state, nextIndex, true),
      barStart: null,
      barEnd: null,
      barFraction: 1,
    }
  }
  const segment = state.segments[nextIndex]
  const start = position.endsAt
  const end = start + segment.seconds * 1000
  const lastSegment = nextIndex === state.segments.length - 1
  return {
    kind: segment.kind,
    label: segment.kind === 'reading' ? texts.reading(Math.floor(nextIndex / 2) + 1, state.blocks) : texts.rest(segment.seconds),
    caption: segment.kind === 'rest' ? texts.untilReading : lastSegment ? texts.untilEnd : texts.untilRest,
    timerStart: start,
    timerEnd: end,
    countsDown: true,
    staticTime: formatClock(segment.seconds),
    bar: barFor(state, nextIndex, false),
    barStart: start,
    barEnd: end,
    barFraction: 0,
  }
}

function activityProps(state: LiveSurfaceState): ReadingActivityProps {
  const position = planPosition(state)
  return {
    bookTitle: state.bookTitle,
    bookAuthor: state.bookAuthor ?? '',
    coverColor: state.coverColor,
    spineColor: darken(state.coverColor),
    today: state.labels.today,
    pauseLabel: state.labels.pause,
    resumeLabel: state.labels.resume,
    stopLabel: state.labels.stop,
    pageProgress: pageProgress(state) ?? -1,
    now: currentView(state, position),
    next: nextView(state, position),
  }
}

/** Fim da fase atual: o sistema marca o conteúdo como velho e mostra `next`. */
function staleDateFor(state: LiveSurfaceState): Date | undefined {
  return state.phaseEndsAt !== null && (state.phase === 'reading' || state.phase === 'rest') ? new Date(state.phaseEndsAt) : undefined
}

// ---------- Widgets acessórios ----------

function idleWidgetProps(): LockScreenWidgetProps {
  return {
    kind: 'idle',
    label: phaseTexts().idle,
    word: 'Pinha Book',
    bookTitle: '',
    timerStart: null,
    timerEnd: null,
    countsDown: true,
    staticTime: '',
    ringFraction: 0,
    url: 'pinhabook://',
  }
}

/** Uma entrada por troca de fase, para o widget acompanhar o plano sozinho. */
function widgetTimeline(state: LiveSurfaceState): { date: Date; props: LockScreenWidgetProps }[] {
  const texts = phaseTexts()
  const url = sessionUrl(linkId(state))
  const now = Date.now()
  const position = planPosition(state)
  const current = currentView(state, position)
  const word = state.phase === 'rest' ? texts.restWord : state.phase === 'paused' ? texts.paused : state.phase === 'done' ? texts.done : texts.readingFree
  const shortLabel = (kind: 'reading' | 'rest', index: number, seconds: number) =>
    kind === 'reading' ? texts.readingShort(Math.floor(index / 2) + 1, state.blocks) : texts.rest(seconds)

  const label =
    state.phase === 'paused'
      ? texts.paused
      : state.phase === 'done'
        ? texts.done
        : position
          ? shortLabel(position.segment.kind, position.index, position.segment.seconds)
          : texts.readingFree

  const entries: { date: Date; props: LockScreenWidgetProps }[] = [
    {
      date: new Date(now),
      props: {
        kind: state.phase,
        label,
        word,
        bookTitle: state.bookTitle,
        timerStart: current.timerStart,
        timerEnd: current.timerEnd,
        countsDown: current.countsDown,
        staticTime: current.staticTime,
        ringFraction: position ? current.barFraction : (pageProgress(state) ?? 0),
        url,
      },
    },
  ]

  if (position && position.endsAt !== null) {
    let start = position.endsAt
    for (let i = position.index + 1; i < state.segments.length; i++) {
      const segment = state.segments[i]
      const end = start + segment.seconds * 1000
      entries.push({
        date: new Date(start),
        props: {
          kind: segment.kind,
          label: shortLabel(segment.kind, i, segment.seconds),
          word: segment.kind === 'rest' ? texts.restWord : texts.readingFree,
          bookTitle: state.bookTitle,
          timerStart: start,
          timerEnd: end,
          countsDown: true,
          staticTime: formatClock(segment.seconds),
          ringFraction: 0,
          url,
        },
      })
      start = end
    }
    entries.push({
      date: new Date(start),
      props: { ...entries[entries.length - 1].props, kind: 'done', label: texts.done, word: texts.done, timerStart: null, timerEnd: null, staticTime: '', ringFraction: 1 },
    })
    entries.push({ date: new Date(start + IDLE_AFTER_DONE_MS), props: idleWidgetProps() })
  }
  return entries
}

function refreshWidget(state: LiveSurfaceState | null) {
  try {
    if (state) ReadingLockScreen.updateTimeline(widgetTimeline(state))
    else ReadingLockScreen.updateSnapshot(idleWidgetProps())
  } catch {
    // Widget ainda não instalado pelo usuário ou sem App Group: segue sem ele.
  }
}

// ---------- Live Activity ----------

let activity: LiveActivity<ReadingActivityProps> | null = null
let activeLinkId: string | null = null

function runningActivities(): LiveActivity<ReadingActivityProps>[] {
  try {
    return ReadingSessionActivity.getInstances() as LiveActivity<ReadingActivityProps>[]
  } catch {
    return []
  }
}

async function endAll(): Promise<void> {
  const all = activity ? [activity, ...runningActivities().filter(a => a.getId() !== activity?.getId())] : runningActivities()
  activity = null
  await Promise.all(all.map(a => a.end('immediate').catch(() => {})))
}

async function start(state: LiveSurfaceState): Promise<void> {
  activeLinkId = linkId(state)
  refreshWidget(state)
  // Uma sessão por vez: fecha qualquer atividade que tenha sobrado.
  await endAll()
  if (state.phase === 'done') return
  activity = ReadingSessionActivity.start(activityProps(state), sessionUrl(linkId(state)), staleDateFor(state))
}

async function update(state: LiveSurfaceState): Promise<void> {
  activeLinkId = linkId(state)
  refreshWidget(state)
  const target = activity ?? runningActivities()[0] ?? null
  if (!target) {
    if (state.phase !== 'done') await start(state)
    return
  }
  activity = target
  if (state.phase === 'done') {
    // Fica um pouco na tela de bloqueio com o resumo e some sozinha.
    await target.end('default', activityProps(state))
    activity = null
    return
  }
  await target.update(activityProps(state), staleDateFor(state))
}

async function end(): Promise<void> {
  activeLinkId = null
  refreshWidget(null)
  await endAll()
}

const TARGETS: readonly LiveAction[] = ['pause', 'resume', 'stop']

function addActionListener(listener: (event: LiveActionEvent) => void): LiveSubscription {
  // Os botões da ilha dinâmica rodam um LiveActivityIntent dentro do processo do app.
  return addUserInteractionListener(event => {
    const action = event.target as LiveAction
    if (TARGETS.includes(action)) listener({ action, id: activeLinkId })
  })
}

export function createIosSurface(): ReadingLiveSurface {
  return { start, update, end, addActionListener }
}
