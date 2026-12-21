// Live Activity da sessão de leitura (iOS 16.2+): banner da tela de bloqueio e
// ilha dinâmica. Desenho: Figma "Widgets · tela de bloqueio" (W01, W02, W03).
//
// ATENÇÃO: a função marcada com 'widget' é serializada e roda num runtime
// isolado dentro da extensão. Ela não enxerga nada fora do próprio corpo (nem
// constantes do arquivo), não usa hooks e só pode usar componentes e
// modificadores de @expo/ui/swift-ui, com os nomes originais (sem apelidos).

import {
  Button,
  Capsule,
  HStack,
  Image,
  ProgressView,
  Rectangle,
  RoundedRectangle,
  Spacer,
  Text,
  VStack,
  ZStack,
} from '@expo/ui/swift-ui'
import {
  activityBackgroundTint,
  buttonStyle,
  clipShape,
  controlSize,
  font,
  foregroundStyle,
  frame,
  labelsHidden,
  lineLimit,
  minimumScaleFactor,
  monospacedDigit,
  multilineTextAlignment,
  opacity,
  padding,
  progressViewStyle,
  tint,
} from '@expo/ui/swift-ui/modifiers'
import { createLiveActivity, type LiveActivityEnvironment } from 'expo-widgets'
import type { ReadingActivityProps } from './widgetProps'

const ReadingSessionActivity = (props: ReadingActivityProps, environment: LiveActivityEnvironment) => {
  'widget'
  // Paleta v2
  const PAPER = '#F6EEE3'
  const INK = '#161513'
  const EMBER = '#E25A10'
  const EMBER_TEXT = '#B04A10'
  const FOREST = '#223D31'
  const CREAM = '#F6EEE3'
  const SAGE = '#9AAE8E'
  const TRACK = '#E2D7C6'
  const ISLAND_TRACK = '#3A3A3C'
  const MUTED_LIGHT = '#6B6359'
  const MUTED_DARK = '#B9AE9F'
  const WIDE = 9999

  // Fase acabou e o app ainda não atualizou: mostra a próxima, já calculada.
  const view = environment.isStale && props.next ? props.next : props.now
  const isRest = view.kind === 'rest'
  const dark = environment.colorScheme === 'dark'

  const background = isRest ? FOREST : dark ? INK : PAPER
  const textColor = isRest || dark ? CREAM : INK
  const mutedColor = isRest ? SAGE : dark ? MUTED_DARK : MUTED_LIGHT
  const accent = isRest ? SAGE : dark ? EMBER : EMBER_TEXT
  const track = isRest ? '#3B5747' : dark ? ISLAND_TRACK : TRACK
  const doneColor = isRest || dark ? CREAM : INK
  const icon = view.kind === 'rest' ? 'cup.and.saucer.fill' : view.kind === 'paused' ? 'pause.fill' : view.kind === 'done' ? 'checkmark' : 'book.fill'

  function renderTime(size: number, color: string, width: number) {
    const modifiers = [
      font({ size, weight: 'black', design: 'serif' }),
      monospacedDigit(),
      foregroundStyle(color),
      multilineTextAlignment('trailing'),
      lineLimit(1),
      minimumScaleFactor(0.6),
      frame({ width, alignment: 'trailing' }),
    ]
    if (view.timerStart !== null && view.timerEnd !== null) {
      return <Text timerInterval={{ lower: new Date(view.timerStart), upper: new Date(view.timerEnd) }} countsDown={view.countsDown} modifiers={modifiers} />
    }
    return <Text modifiers={modifiers}>{view.staticTime}</Text>
  }

  function renderCover(width: number, height: number) {
    return (
      <ZStack alignment="leading" modifiers={[frame({ width, height }), clipShape('roundedRectangle', 3)]}>
        <RoundedRectangle cornerRadius={3} modifiers={[foregroundStyle(props.coverColor), frame({ width, height })]} />
        <Rectangle modifiers={[foregroundStyle(props.spineColor), frame({ width: Math.max(3, Math.round(width * 0.1)), height })]} />
      </ZStack>
    )
  }

  function renderPhaseLine(size: number, color: string) {
    return (
      <HStack spacing={4}>
        <Image systemName={icon} size={size - 1} color={color} />
        <Text modifiers={[font({ size, weight: 'bold' }), foregroundStyle(color), lineLimit(1)]}>{view.label}</Text>
      </HStack>
    )
  }

  // Barra do plano: leitura feita em tinta, atual em brasa (anda sozinha), próximas
  // em papel escuro; descansos em sálvia, mais curtos.
  function renderBar(height: number, trackColor: string, doneReading: string) {
    if (view.bar.length === 0) {
      if (props.pageProgress < 0) return null
      return (
        <ProgressView value={props.pageProgress} modifiers={[progressViewStyle('linear'), tint(EMBER), labelsHidden(), frame({ maxWidth: WIDE })]} />
      )
    }
    return (
      <HStack spacing={3} modifiers={[frame({ maxWidth: WIDE })]}>
        {view.bar.map((segment, i) => {
          const restSegment = segment.kind === 'rest'
          const sizing = restSegment ? frame({ width: 12, height }) : frame({ maxWidth: WIDE, minHeight: height, maxHeight: height })
          if (segment.status === 'current') {
            const live = view.barStart !== null && view.barEnd !== null
            return live ? (
              <ProgressView
                key={'s' + i}
                timerInterval={{ lower: new Date(view.barStart as number), upper: new Date(view.barEnd as number) }}
                countsDown={false}
                modifiers={[progressViewStyle('linear'), tint(restSegment ? SAGE : EMBER), labelsHidden(), sizing]}
              />
            ) : (
              <ProgressView
                key={'s' + i}
                value={view.barFraction}
                modifiers={[progressViewStyle('linear'), tint(restSegment ? SAGE : EMBER), labelsHidden(), sizing]}
              />
            )
          }
          const color = restSegment ? SAGE : segment.status === 'done' ? doneReading : trackColor
          const fade = restSegment && segment.status === 'next' ? 0.45 : 1
          return <Capsule key={'s' + i} modifiers={[foregroundStyle(color), opacity(fade), sizing]} />
        })}
      </HStack>
    )
  }

  function renderButtons() {
    const paused = view.kind !== 'reading'
    return (
      <HStack spacing={8}>
        <Button
          label={paused ? props.resumeLabel : props.pauseLabel}
          systemImage={paused ? 'play.fill' : 'pause.fill'}
          target={paused ? 'resume' : 'pause'}
          modifiers={[buttonStyle('bordered'), controlSize('small'), tint(CREAM), frame({ maxWidth: WIDE })]}
        />
        <Button label={props.stopLabel} systemImage="stop.fill" target="stop" modifiers={[buttonStyle('bordered'), controlSize('small'), tint(CREAM), frame({ maxWidth: WIDE })]} />
      </HStack>
    )
  }

  const islandAccent = isRest ? SAGE : EMBER
  const ringTimer = view.barStart !== null && view.barEnd !== null

  function renderRing(size: number) {
    if (ringTimer) {
      return (
        <ProgressView
          timerInterval={{ lower: new Date(view.barStart as number), upper: new Date(view.barEnd as number) }}
          countsDown={false}
          modifiers={[progressViewStyle('circular'), tint(islandAccent), labelsHidden(), frame({ width: size, height: size })]}
        />
      )
    }
    return <Image systemName={icon} size={size - 4} color={islandAccent} />
  }

  return {
    banner: (
      <VStack alignment="leading" spacing={10} modifiers={[padding({ all: 16 }), activityBackgroundTint(background)]}>
        <HStack alignment="top" spacing={12}>
          {renderCover(38, 53)}
          <VStack alignment="leading" spacing={3}>
            {renderPhaseLine(13, accent)}
            <Text modifiers={[font({ size: 16, weight: 'bold', design: 'serif' }), foregroundStyle(textColor), lineLimit(2)]}>{props.bookTitle}</Text>
          </VStack>
          <Spacer minLength={4} />
          <VStack alignment="trailing" spacing={0}>
            {renderTime(40, textColor, 128)}
            <Text modifiers={[font({ size: 11 }), foregroundStyle(mutedColor), lineLimit(1)]}>{view.caption}</Text>
          </VStack>
        </HStack>
        {renderBar(5, track, doneColor)}
        <HStack>
          <Text modifiers={[font({ size: 11 }), foregroundStyle(mutedColor), lineLimit(1)]}>{props.today}</Text>
          <Spacer />
          <Text modifiers={[font({ size: 11, weight: 'bold', design: 'serif' }), foregroundStyle(textColor)]}>Pinha Book</Text>
        </HStack>
      </VStack>
    ),
    compactLeading: renderRing(18),
    compactTrailing: renderTime(14, islandAccent, 52),
    minimal: renderRing(18),
    expandedLeading: <VStack modifiers={[padding({ leading: 4, top: 4 })]}>{renderCover(30, 42)}</VStack>,
    expandedCenter: (
      <VStack alignment="leading" spacing={2}>
        {renderPhaseLine(12, islandAccent)}
        <Text modifiers={[font({ size: 14, weight: 'bold', design: 'serif' }), foregroundStyle(CREAM), lineLimit(1)]}>{props.bookTitle}</Text>
      </VStack>
    ),
    expandedTrailing: <VStack modifiers={[padding({ trailing: 4, top: 4 })]}>{renderTime(28, islandAccent, 96)}</VStack>,
    expandedBottom: (
      <VStack spacing={10} modifiers={[padding({ horizontal: 4, top: 4 })]}>
        {renderBar(4, ISLAND_TRACK, CREAM)}
        {view.kind === 'done' ? null : renderButtons()}
      </VStack>
    ),
  }
}

export default createLiveActivity<ReadingActivityProps>('ReadingSession', ReadingSessionActivity)
