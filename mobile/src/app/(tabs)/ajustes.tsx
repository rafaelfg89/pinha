import Constants from 'expo-constants'
import { router } from 'expo-router'
import { ChevronRight } from 'lucide-react-native'
import { Text } from 'react-native'
import { Mascot, PaperIcon } from '@/components/brand'
import { LanguagePicker } from '@/components/LanguagePicker'
import { Screen } from '@/components/Screen'
import { ListRow, RowGroup, Toggle } from '@/components/ui'
import { settings, useSetting } from '@/data/settings'
import { useI18n } from '@/i18n'
import { type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

// Figma M17 · Ajustes (e M21 · Idioma do app).
export default function Ajustes() {
  const { t } = useI18n()
  const { c } = useTheme()
  const consent = useSetting(settings.analyticsConsent)
  return (
    <Screen title={t('tab.settings')}>
      <RowGroup>
        <ListRow
          title={t('settings.account')}
          subtitle={t('settings.account.sub')}
          left={<Mascot pose="acenando" size={34} />}
          right={<ChevronRight size={20} color={c.textSecondary} />}
          onPress={() => router.push('/entrar')}
        />
      </RowGroup>

      <Text accessibilityRole="header" style={[type.caption, { color: c.textSecondary, letterSpacing: 0.8 }]}>
        {t('settings.language').toUpperCase()}
      </Text>
      <LanguagePicker />

      <RowGroup title={t('settings.privacy')}>
        <ListRow
          title={t('settings.analytics')}
          subtitle={t('settings.analytics.sub')}
          left={<PaperIcon name="estatisticas" size={22} />}
          right={<Toggle label={t('settings.analytics')} value={consent === true} onValueChange={settings.setAnalyticsConsent} />}
        />
      </RowGroup>

      <RowGroup title={t('settings.about')}>
        <ListRow
          title="Pinha Book"
          subtitle={t('settings.version', { v: Constants.expoConfig?.version ?? '0.1.0' })}
          left={<PaperIcon name="pinhao" size={22} />}
        />
        <ListRow title={t('settings.theme')} />
      </RowGroup>
    </Screen>
  )
}
