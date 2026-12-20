import { Fraunces_600SemiBold } from '@expo-google-fonts/fraunces/600SemiBold'
import { Fraunces_700Bold } from '@expo-google-fonts/fraunces/700Bold'
import { Fraunces_900Black } from '@expo-google-fonts/fraunces/900Black'
import { Literata_400Regular } from '@expo-google-fonts/literata/400Regular'
import { Literata_400Regular_Italic } from '@expo-google-fonts/literata/400Regular_Italic'
import { ShantellSans_400Regular } from '@expo-google-fonts/shantell-sans/400Regular'
import { ShantellSans_500Medium } from '@expo-google-fonts/shantell-sans/500Medium'
import { ShantellSans_700Bold } from '@expo-google-fonts/shantell-sans/700Bold'
import { useFonts } from 'expo-font'
import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useEffect } from 'react'
import { ToastProvider } from '@/components/Toast'
import { purgeRemoved } from '@/data/library'
import { I18nProvider } from '@/i18n'
import { useTheme } from '@/theme/useTheme'

// Raiz: pilha com as abas (grupo (tabs)) e as telas que abrem por cima.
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
  // Livros tirados da biblioteca há mais de 30 dias saem de vez (arquivo e índice).
  useEffect(() => {
    try {
      purgeRemoved()
    } catch {
      // limpeza é oportunista: tenta de novo na próxima abertura
    }
  }, [])
  if (!loaded) return null

  return (
    <I18nProvider>
      <ToastProvider>
        <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: c.paper },
          }}
        >
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="welcome" options={{ gestureEnabled: false }} />
          <Stack.Screen name="goal" />
          <Stack.Screen name="privacy" options={{ gestureEnabled: false }} />
          <Stack.Screen
            name="add"
            options={{
              presentation: 'formSheet',
              sheetGrabberVisible: true,
              sheetAllowedDetents: [0.85],
            }}
          />
          <Stack.Screen name="reader/[id]" />
          <Stack.Screen name="word/[term]" />
          <Stack.Screen name="sign-in" options={{ presentation: 'modal' }} />
        </Stack>
      </ToastProvider>
    </I18nProvider>
  )
}
