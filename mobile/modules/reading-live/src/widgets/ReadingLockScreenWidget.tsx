// Widgets acessórios da tela de bloqueio do iOS (circular, retangular e em
// linha). O sistema desenha em modo "vibrant" (monocromático), então as cores
// aqui são só hierarquia: primária, secundária e o fundo acessório.
//
// A linha do tempo (uma entrada por troca de fase) é montada pelo app em
// src/ios.ts; o relógio usa Text(timerInterval:), que anda sem atualizações.
//
// ATENÇÃO: a função com 'widget' roda isolada (veja ReadingSessionActivity.tsx).

import { AccessoryWidgetBackground, Gauge, HStack, Image, ProgressView, Text, VStack, ZStack } from '@expo/ui/swift-ui'
import {
  containerBackground,
  font,
  foregroundStyle,
  frame,
  gaugeStyle,
  labelsHidden,
  lineLimit,
  minimumScaleFactor,
  monospacedDigit,
  progressViewStyle,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers'
import { createWidget, type WidgetEnvironment } from 'expo-widgets'
import type { LockScreenWidgetProps } from './widgetProps'

const ReadingLockScreen = (props: LockScreenWidgetProps, environment: WidgetEnvironment) => {
  'widget'
  const family = environment.widgetFamily
  const live = props.timerStart !== null && props.timerEnd !== null
  const icon = props.kind === 'rest' ? 'cup.and.saucer.fill' : props.kind === 'paused' ? 'pause.fill' : props.kind === 'done' ? 'checkmark' : 'book.fill'
  const root = [containerBackground('clear', 'widget'), widgetURL(props.url)]

  function renderTime(size: number) {
    const modifiers = [font({ size, weight: 'black', design: 'serif' }), monospacedDigit(), lineLimit(1), minimumScaleFactor(0.5)]
    if (live) {
      return <Text timerInterval={{ lower: new Date(props.timerStart as number), upper: new Date(props.timerEnd as number) }} countsDown={props.countsDown} modifiers={modifiers} />
    }
    return <Text modifiers={modifiers}>{props.staticTime}</Text>
  }

  if (family === 'accessoryInline') {
    if (props.kind === 'idle') {
      return (
        <HStack modifiers={root}>
          <Image systemName="book.fill" />
          <Text>{props.label}</Text>
        </HStack>
      )
    }
    // "Leitura 18:42 · Memórias póstumas…"
    return (
      <HStack modifiers={root}>
        <Image systemName={icon} />
        <Text>
          <Text>{props.word + ' '}</Text>
          {live ? (
            <Text timerInterval={{ lower: new Date(props.timerStart as number), upper: new Date(props.timerEnd as number) }} countsDown={props.countsDown} />
          ) : (
            <Text>{props.staticTime}</Text>
          )}
          <Text>{' · ' + props.bookTitle}</Text>
        </Text>
      </HStack>
    )
  }

  if (family === 'accessoryCircular') {
    const ring = live ? (
      <ProgressView
        timerInterval={{ lower: new Date(props.timerStart as number), upper: new Date(props.timerEnd as number) }}
        countsDown={false}
        modifiers={[progressViewStyle('circular'), labelsHidden()]}
      />
    ) : (
      <Gauge value={props.ringFraction} min={0} max={1} modifiers={[gaugeStyle('circularCapacity'), labelsHidden()]} />
    )
    return (
      <ZStack modifiers={root}>
        <AccessoryWidgetBackground />
        {props.kind === 'idle' ? <Image systemName="book.fill" size={20} /> : ring}
        {props.kind === 'idle' ? null : (
          <VStack spacing={0} modifiers={[frame({ width: 40 })]}>
            <Image systemName={icon} size={9} />
            {renderTime(13)}
          </VStack>
        )}
      </ZStack>
    )
  }

  // accessoryRectangular
  if (props.kind === 'idle') {
    return (
      <VStack alignment="leading" spacing={2} modifiers={[...root, frame({ maxWidth: 9999, alignment: 'leading' })]}>
        <HStack spacing={4}>
          <Image systemName="book.fill" size={12} />
          <Text modifiers={[font({ size: 13, weight: 'bold', design: 'serif' })]}>Pinha Book</Text>
        </HStack>
        <Text modifiers={[font({ size: 13 }), lineLimit(2)]}>{props.label}</Text>
      </VStack>
    )
  }
  return (
    <VStack alignment="leading" spacing={0} modifiers={[...root, frame({ maxWidth: 9999, alignment: 'leading' })]}>
      <HStack spacing={4}>
        <Image systemName={icon} size={11} />
        <Text modifiers={[font({ size: 12, weight: 'semibold' }), lineLimit(1)]}>{props.label}</Text>
      </HStack>
      {renderTime(26)}
      <Text modifiers={[font({ size: 12, weight: 'semibold', design: 'serif' }), foregroundStyle({ type: 'hierarchical', style: 'secondary' }), lineLimit(1)]}>
        {props.bookTitle}
      </Text>
    </VStack>
  )
}

export default createWidget<LockScreenWidgetProps>('ReadingLockScreen', ReadingLockScreen, {
  kind: 'idle',
  label: 'Que tal umas páginas?',
  word: 'Pinha Book',
  bookTitle: '',
  timerStart: null,
  timerEnd: null,
  countsDown: true,
  staticTime: '',
  ringFraction: 0,
  url: 'pinhabook://',
})
