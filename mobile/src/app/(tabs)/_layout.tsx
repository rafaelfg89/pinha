import { Redirect } from 'expo-router'
import { NativeTabs } from 'expo-router/native-tabs'
import { PAPER_ICONS } from '@/brand/assets'
import { settings, useSetting } from '@/data/settings'
import { useI18n } from '@/i18n'
import { useTheme } from '@/theme/useTheme'

// As cinco abas do Figma (07 · Mobile), com os ícones de papel em cores
// originais. Abas nativas: o sistema cuida de VoiceOver/TalkBack, tamanho de
// texto e do "Large Content Viewer". Aba ativa = indicador verde-sálvia.
export default function TabsLayout() {
  const { t } = useI18n()
  const { c } = useTheme()
  const onboarded = useSetting(settings.onboarded)
  if (!onboarded) return <Redirect href="/boas-vindas" />

  const tabs = [
    { name: 'index', icon: PAPER_ICONS.inicio, label: t('tab.home') },
    { name: 'biblioteca', icon: PAPER_ICONS.biblioteca, label: t('tab.library') },
    { name: 'salvos', icon: PAPER_ICONS.salvos, label: t('tab.saved') },
    { name: 'estatisticas', icon: PAPER_ICONS.estatisticas, label: t('tab.stats') },
    { name: 'ajustes', icon: PAPER_ICONS.ajustes, label: t('tab.settings') },
  ]
  return (
    <NativeTabs
      backgroundColor={c.bgSurface}
      indicatorColor={c.brandSageSoft}
      tintColor={c.textPrimary}
      labelStyle={{ color: c.textSecondary }}
      // Rótulo sempre visível (não só na aba ativa): o ícone sozinho não basta.
      labelVisibilityMode="labeled"
    >
      {tabs.map(tab => (
        <NativeTabs.Trigger key={tab.name} name={tab.name}>
          <NativeTabs.Trigger.Icon src={tab.icon} renderingMode="original" />
          <NativeTabs.Trigger.Label>{tab.label}</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
      ))}
    </NativeTabs>
  )
}
