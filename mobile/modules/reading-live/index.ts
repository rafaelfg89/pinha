// Módulo local "reading-live": superfícies da sessão de leitura fora do app.
//
// - Android: módulo Kotlin próprio (notificação contínua / Live Update do Android 16).
// - iOS: Live Activity e widgets da tela de bloqueio via expo-widgets.
//
// Sem a parte nativa (Expo Go, web ou build antigo), `ReadingLive` é null e o
// app segue sem tela de bloqueio. Este arquivo precisa carregar em qualquer
// ambiente: nada nativo é exigido no topo, só sob demanda.

import { requireOptionalNativeModule } from 'expo'
import { Platform } from 'react-native'
import type { NativeReadingLive } from './src/android'
import type { ReadingLiveSurface } from './src/types'

export type { LiveAction, LiveActionEvent, LiveSubscription, ReadingLiveSurface } from './src/types'

function loadSurface(): ReadingLiveSurface | null {
  try {
    if (Platform.OS === 'android') {
      const native = requireOptionalNativeModule<NativeReadingLive>('ReadingLive')
      if (!native) return null
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      return (require('./src/android') as typeof import('./src/android')).createAndroidSurface(native)
    }
    if (Platform.OS === 'ios') {
      if (!requireOptionalNativeModule('ExpoWidgets')) return null
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      return (require('./src/ios') as typeof import('./src/ios')).createIosSurface()
    }
  } catch {
    // Parte nativa incompleta: melhor sem tela de bloqueio do que travar a sessão.
  }
  return null
}

export const ReadingLive: ReadingLiveSurface | null = loadSurface()
