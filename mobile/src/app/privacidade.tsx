import { router } from 'expo-router'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Button } from '@/components/Button'
import { PaperIcon } from '@/components/brand'
import { Card } from '@/components/ui'
import { settings } from '@/data/settings'
import { useI18n } from '@/i18n'
import { type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

// Figma M02 · Estatísticas de uso (consentimento opt-in, mesmo peso nas duas opções).
export default function Privacidade() {
  const { t } = useI18n()
  const { c } = useTheme()
  const finish = (allow: boolean) => {
    settings.setAnalyticsConsent(allow)
    settings.setOnboarded()
    router.replace('/')
  }
  return (
    <SafeAreaView style={[styles.root, { backgroundColor: c.bgCanvas }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={[type.largeTitle, { color: c.textPrimary }]}>
          {t('consent.title')}
        </Text>
        <Text style={[type.body, { color: c.textSecondary }]}>{t('consent.text')}</Text>
        <Card>
          <View style={styles.head}>
            <PaperIcon name="pinhao" size={24} />
            <Text style={[type.headline, { color: c.textPrimary }]}>{t('consent.never.title')}</Text>
          </View>
          <Text style={[type.subhead, { color: c.textPrimary }]}>{t('consent.never.items')}</Text>
        </Card>
        <Card>
          <View style={styles.head}>
            <PaperIcon name="estatisticas" size={24} />
            <Text style={[type.headline, { color: c.textPrimary }]}>{t('consent.with.title')}</Text>
          </View>
          <Text style={[type.subhead, { color: c.textPrimary }]}>{t('consent.with.items')}</Text>
        </Card>
        <View style={styles.actions}>
          <Button label={t('consent.allow')} onPress={() => finish(true)} />
          <Button label={t('consent.deny')} variant="secondary" onPress={() => finish(false)} />
          <Text style={[type.subhead, styles.note, { color: c.textSecondary }]}>{t('consent.note')}</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { padding: 24, gap: 16, flexGrow: 1 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  actions: { gap: 10, marginTop: 'auto' },
  note: { textAlign: 'center' },
})
