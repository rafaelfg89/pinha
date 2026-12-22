import { Redirect } from 'expo-router'
import { Tabs } from 'expo-router/js-tabs'
import { AppNav } from '@/components/AppNav'
import { settings, useSetting } from '@/data/settings'
import { useI18n } from '@/i18n'
import { useWindowLayout } from '@/theme/layout'
import { useTheme } from '@/theme/useTheme'

// As cinco abas do Figma (07 · Mobile e 10 · Tablet e dobráveis). Desde 22/12/2026,
// Clubes no lugar de Estatísticas: as estatísticas abrem pelo cartão de dias seguidos no Início. Barra embaixo
// no celular; trilho lateral em janela média/larga ou baixa (AppNav). Um único
// navegador para todos os tamanhos: ao dobrar/desdobrar ou girar, só muda a
// posição da navegação — as telas e o que estava aberto continuam.
export default function TabsLayout() {
  const { t } = useI18n()
  const { c } = useTheme()
  const { rail } = useWindowLayout()
  const onboarded = useSetting(settings.onboarded)
  if (!onboarded) return <Redirect href="/welcome" />

  return (
    <Tabs
      tabBar={props => <AppNav {...props} />}
      screenOptions={{
        headerShown: false,
        tabBarPosition: rail ? 'left' : 'bottom',
        sceneStyle: { backgroundColor: c.paper },
      }}
    >
      <Tabs.Screen name="index" options={{ title: t('tab.home') }} />
      <Tabs.Screen name="library" options={{ title: t('tab.library') }} />
      <Tabs.Screen name="clubs" options={{ title: t('tab.clubs') }} />
      <Tabs.Screen name="saved" options={{ title: t('tab.saved') }} />
      <Tabs.Screen name="settings" options={{ title: t('tab.settings') }} />
    </Tabs>
  )
}
