import { Fraunces_600SemiBold } from '@expo-google-fonts/fraunces/600SemiBold'
import { Fraunces_700Bold } from '@expo-google-fonts/fraunces/700Bold'
import { Fraunces_900Black } from '@expo-google-fonts/fraunces/900Black'
import { Literata_400Regular } from '@expo-google-fonts/literata/400Regular'
import { Literata_400Regular_Italic } from '@expo-google-fonts/literata/400Regular_Italic'
import { ShantellSans_400Regular } from '@expo-google-fonts/shantell-sans/400Regular'
import { ShantellSans_500Medium } from '@expo-google-fonts/shantell-sans/500Medium'
import { ShantellSans_700Bold } from '@expo-google-fonts/shantell-sans/700Bold'
import { useFonts } from 'expo-font'
import * as Notifications from 'expo-notifications'
import { router, Stack, useSegments, type Href } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useEffect } from 'react'
import { ClubNoticesBridge } from '@/components/ClubNoticesBridge'
import { CloudNotices } from '@/components/CloudNotices'
import { DialogProvider } from '@/components/Dialog'
import { ToastProvider } from '@/components/Toast'
import { initAccount, useAccount } from '@/data/account'
import { clubRouteFor } from '@/data/clubNotices'
import { initCloud } from '@/data/cloud'
import { initCloudBackground } from '@/data/cloudBackground'
import { purgeRemoved } from '@/data/library'
import { initSync } from '@/data/sync'
import { initTelemetry, track } from '@/data/telemetry'
import type { ScreenName } from '@/data/telemetryEvents'
import { onLiveAction } from '@/reading/liveSurface'
import { applyLiveAction, getActiveSession } from '@/reading/session'
import { I18nProvider, useI18n } from '@/i18n'
import { useTheme } from '@/theme/useTheme'

// Raiz: pilha com as abas (grupo (tabs)) e as telas que abrem por cima.
/** Botões da Live Activity (iOS): aplica a ação e abre o cronômetro. */
function LiveActionBridge() {
  const { t } = useI18n()
  useEffect(
    () =>
      onLiveAction(action => {
        const s = getActiveSession()
        void applyLiveAction(action, t)
        if (s && action === 'stop') router.push({ pathname: '/session/[bookId]', params: { bookId: s.bookId } })
      }),
    [t],
  )
  return null
}

/** Nome de cada rota na lista fechada de telas. Rota fora daqui não é medida. */
const SCREEN_NAMES: Record<string, ScreenName> = {
  '(tabs)': 'home',
  '(tabs)/library': 'library',
  '(tabs)/saved': 'saved_words',
  stats: 'stats',
  '(tabs)/settings': 'settings',
  'reader/[id]': 'reader',
  'sign-in': 'login',
  'paper/[id]': 'paper_book',
  'paper/notes/[id]': 'paper_notes',
  'session/[bookId]': 'reading_session',
  finished: 'finished',
}

function useScreenViews() {
  const screen = SCREEN_NAMES[useSegments().join('/')]
  useEffect(() => {
    if (screen) track('screen_viewed', { screen })
  }, [screen])
}

export default function RootLayout() {
  // Fontes empacotadas no app (nada é baixado em tempo de execução). UI v2:
  // Fraunces nos títulos, Shantell Sans na interface, PinhaHand (Shantell
  // Informal, gerada em assets/fonts) no acento manuscrito; Literata só no leitor.
  const [loaded] = useFonts({
    'Fraunces-SemiBold': Fraunces_600SemiBold,
    'Fraunces-Bold': Fraunces_700Bold,
    'Fraunces-Black': Fraunces_900Black,
    'Shantell-Regular': ShantellSans_400Regular,
    'Shantell-Medium': ShantellSans_500Medium,
    'Shantell-Bold': ShantellSans_700Bold,
    'PinhaHand-Bold': require('../../assets/fonts/PinhaHand-Bold.ttf'),
    'PinhaHand-SemiBold': require('../../assets/fonts/PinhaHand-SemiBold.ttf'),
    'Literata-Regular': Literata_400Regular,
    'Literata-Italic': Literata_400Regular_Italic,
  })
  const { c, scheme } = useTheme()
  const { account, termsAccepted } = useAccount()
  const needsTerms = !!account && !termsAccepted
  useEffect(() => {
    initAccount()
    const stops = [initTelemetry(), initSync(), initCloud(), initCloudBackground()]
    return () => stops.forEach(stop => stop())
  }, [])
  useScreenViews()
  // Livros tirados da biblioteca há mais de 30 dias saem de vez (arquivo e índice).
  useEffect(() => {
    try {
      purgeRemoved()
    } catch {
      // limpeza é oportunista: tenta de novo na próxima abertura
    }
  }, [])
  // Toque no aviso de troca de fase (ou na notificação da sessão): abre o cronômetro.
  // Aviso dos clubes (lembrete de encontro, sala aberta, resposta): abre o clube.
  const response = Notifications.useLastNotificationResponse()
  useEffect(() => {
    const data = response?.notification.request.content.data
    const url = data?.url
    if (typeof url === 'string' && url.startsWith('pinhabook://session/')) {
      const bookId = url.slice('pinhabook://session/'.length).split('?')[0]
      if (bookId) router.push({ pathname: '/session/[bookId]', params: { bookId } })
      return
    }
    const club = clubRouteFor(data)
    if (club) router.push(club as Href)
  }, [response])
  if (!loaded) return null

  return (
    <I18nProvider>
      <ToastProvider>
        <DialogProvider>
          <LiveActionBridge />
          <CloudNotices />
          <ClubNoticesBridge />
        <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: c.paper },
          }}
        >
          <Stack.Protected guard={!needsTerms}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="welcome" options={{ gestureEnabled: false }} />
            <Stack.Screen name="goal" />
            <Stack.Screen
              name="add"
              options={{
                presentation: 'formSheet',
                sheetGrabberVisible: true,
                sheetAllowedDetents: [0.45],
              }}
            />
            <Stack.Screen name="settings/[section]" />
            <Stack.Screen name="reader/[id]" />
            <Stack.Screen name="word/[term]" />
            <Stack.Screen
              name="paper/new"
              options={{
                presentation: 'formSheet',
                sheetGrabberVisible: true,
                sheetAllowedDetents: [0.92],
              }}
            />
            <Stack.Screen name="paper/[id]" />
            <Stack.Screen name="paper/notes/[id]" />
            <Stack.Screen name="session/[bookId]" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
            <Stack.Screen name="finished" />
            <Stack.Screen name="sign-in" options={{ presentation: 'modal' }} />
            <Stack.Screen name="stats" />
            <Stack.Screen name="clubs/[id]/index" />
            <Stack.Screen name="clubs/[id]/stage/[stageId]" />
            <Stack.Screen name="clubs/[id]/meeting/[meetingId]" />
            <Stack.Screen name="clubs/[id]/meeting/new" />
            <Stack.Screen name="clubs/[id]/members" />
            <Stack.Screen name="clubs/[id]/invites" />
            <Stack.Screen name="clubs/[id]/books" />
            <Stack.Screen name="clubs/[id]/links" />
            <Stack.Screen name="clubs/[id]/settings" />
            <Stack.Screen name="clubs/discover/index" />
            <Stack.Screen name="clubs/discover/[id]" />
            <Stack.Screen name="clubs/[id]/report/[targetId]" options={{ presentation: 'modal' }} />
            <Stack.Screen name="clubs/new" options={{ presentation: 'modal' }} />
            <Stack.Screen name="clubs/profile" options={{ presentation: 'modal' }} />
            <Stack.Screen name="clubs/join" options={{ presentation: 'modal' }} />
            <Stack.Screen name="clubs/invite/[code]" options={{ presentation: 'modal' }} />
          </Stack.Protected>
          {/* Conta sem aceite: só os termos (e os documentos) existem na pilha. */}
          <Stack.Protected guard={needsTerms}>
            <Stack.Screen name="terms" options={{ gestureEnabled: false }} />
          </Stack.Protected>
          <Stack.Screen name="legal/[document]" options={{ presentation: 'modal' }} />
        </Stack>
        </DialogProvider>
      </ToastProvider>
    </I18nProvider>
  )
}
