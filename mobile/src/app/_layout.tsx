import { Fraunces_600SemiBold } from '@expo-google-fonts/fraunces/600SemiBold'
import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular'
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium'
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold'
import { Literata_400Regular } from '@expo-google-fonts/literata/400Regular'
import { Literata_400Regular_Italic } from '@expo-google-fonts/literata/400Regular_Italic'
import { useFonts } from 'expo-font'
import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { I18nProvider } from '@/i18n'
import { useTheme } from '@/theme/useTheme'

// Raiz: pilha com as abas (grupo (tabs)) e as telas que abrem por cima.
export default function RootLayout() {
  // Fontes empacotadas no app (nada é baixado em tempo de execução).
  const [loaded] = useFonts({
    'Fraunces-SemiBold': Fraunces_600SemiBold,
    'Inter-Regular': Inter_400Regular,
    'Inter-Medium': Inter_500Medium,
    'Inter-SemiBold': Inter_600SemiBold,
    'Literata-Regular': Literata_400Regular,
    'Literata-Italic': Literata_400Regular_Italic,
  })
  const { c } = useTheme()
  if (!loaded) return null

  return (
    <I18nProvider>
      <StatusBar style="auto" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.bgCanvas } }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="boas-vindas" options={{ gestureEnabled: false }} />
        <Stack.Screen name="privacidade" options={{ gestureEnabled: false }} />
        <Stack.Screen name="adicionar" options={{ presentation: 'formSheet', sheetGrabberVisible: true, sheetAllowedDetents: [0.85] }} />
        <Stack.Screen name="leitor/[id]" />
        <Stack.Screen name="entrar" options={{ presentation: 'modal' }} />
      </Stack>
    </I18nProvider>
  )
}
