import { BookOpen, ChartColumn, DoorOpen, MousePointerClick, type LucideIcon } from 'lucide-react-native'
import { useState } from 'react'
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { ART } from '@/brand/assets'
import { Button } from '@/components/Button'
import { useDialog } from '@/components/Dialog'
import { LegalLinks } from '@/components/LegalLinks'
import { Card } from '@/components/ui'
import { acceptTerms, declineTerms } from '@/data/account'
import { settings, useSetting } from '@/data/settings'
import { SHARING_GROUPS, type SharingGroup } from '@/data/telemetryEvents'
import { useI18n } from '@/i18n'
import { READABLE_WIDTH, SHEET_MAX_WIDTH, useWindowLayout } from '@/theme/layout'
import { type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

const GROUP_ICONS: Record<SharingGroup, LucideIcon> = { books: BookOpen, habits: ChartColumn, usage: MousePointerClick }

// Aceite dos termos, logo depois da primeira entrada (e de novo quando os termos mudam).
// Enquanto não há resposta, o app mostra só esta tela (_layout.tsx) e nada é enviado.
export default function TermsScreen() {
  const { t } = useI18n()
  const { c } = useTheme()
  const { twoPane, gutter, width } = useWindowLayout()
  const dialog = useDialog()
  const [busy, setBusy] = useState(false)
  // Quem já tinha desligado algum grupo continua assim: "já ligado" lista só os que estão.
  const on = useSetting(() => SHARING_GROUPS.filter(settings.shares).join())
  const listed = on ? SHARING_GROUPS.filter(group => on.split(',').includes(group)) : SHARING_GROUPS
  const artSize = twoPane ? Math.min(360, width / 3) : 140

  const decline = async () => {
    const leave = await dialog.confirm({
      title: t('terms.decline.title'),
      message: t('terms.decline.body'),
      confirm: t('terms.decline.confirm'),
      cancel: t('terms.decline.cancel'),
      icon: DoorOpen,
    })
    if (!leave) return
    setBusy(true)
    await declineTerms()
  }

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: c.paper }]}>
      <ScrollView contentContainerStyle={[styles.content, twoPane && styles.row, { paddingHorizontal: gutter + 8 }]}>
        <Image source={ART.personOpeningBook} style={[styles.art, { width: artSize, height: artSize }]} resizeMode="contain" accessible={false} />
        <View style={[styles.body, twoPane && styles.flex]}>
          <View style={styles.titles}>
            <Text style={[type.hand, { color: c.emberText }]}>{t('terms.kicker')}</Text>
            <Text accessibilityRole="header" style={[type.largeTitle, { color: c.textPrimary }]}>
              {t('terms.title')}
            </Text>
          </View>
          <Text style={[type.body, { color: c.textPrimary }]}>{t('terms.body')}</Text>
          <Text accessibilityRole="header" style={[type.button, { color: c.textPrimary }]}>
            {t(on ? 'terms.shared' : 'terms.sharedOff')}
          </Text>
          <Card>
            {listed.map(group => {
              const Icon = GROUP_ICONS[group]
              return (
                <View key={group} accessible style={styles.group}>
                  <Icon size={22} color={c.emberText} strokeWidth={2} />
                  <View style={styles.flex}>
                    <Text style={[type.button, { color: c.textPrimary }]}>{t(`terms.${group}`)}</Text>
                    <Text style={[type.subhead, { color: c.textSecondary }]}>{t(`terms.${group}.desc`)}</Text>
                  </View>
                </View>
              )
            })}
          </Card>
          <Text style={[type.body, { color: c.textPrimary }]}>{t(on ? 'terms.control' : 'terms.controlOff')}</Text>
          <View>
            <Text style={[type.body, { color: c.textPrimary }]}>
              {['before', 'terms', 'and', 'policy', 'after'].map(part => t(`terms.consent.${part}`)).join('')}
            </Text>
            <LegalLinks />
          </View>
          <View style={styles.actions}>
            <Button label={t('terms.accept')} disabled={busy} onPress={acceptTerms} />
            <Button variant="secondary" label={t('terms.decline')} disabled={busy} onPress={() => void decline()} />
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  content: { flexGrow: 1, paddingVertical: 16, gap: 8, width: '100%', maxWidth: SHEET_MAX_WIDTH, alignSelf: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 40, maxWidth: READABLE_WIDTH * 1.6 },
  art: { alignSelf: 'center' },
  body: { gap: 14 },
  titles: { gap: 2 },
  group: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  actions: { gap: 10, paddingTop: 4 },
})
