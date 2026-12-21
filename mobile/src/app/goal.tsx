import { router } from 'expo-router'
import { useState } from 'react'
import { ImageBackground, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { ART } from '@/brand/assets'
import { Button } from '@/components/Button'
import { settings } from '@/data/settings'
import { intlLocale, useI18n } from '@/i18n'
import { READABLE_WIDTH, useWindowLayout } from '@/theme/layout'
import { minTouch, radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

const OPTIONS = [10, 20, 30, 45] as const

// Figma "Mobile v2 · Telas" › V02 Meta diária (passo novo da entrada no app).
// Painel verde-floresta com a ilustração, a data e o número grande da meta; a
// escolha vai para a mesma meta diária dos Ajustes (e das Estatísticas).
// "Agora não" segue sem mudar nada.
export default function GoalScreen() {
  const { t, locale } = useI18n()
  const { c } = useTheme()
  const { gutter } = useWindowLayout()
  const current = settings.dailyGoalMinutes()
  const [minutes, setMinutes] = useState<number>(OPTIONS.includes(current as (typeof OPTIONS)[number]) ? current : 20)
  const today = new Date().toLocaleDateString(intlLocale(locale), { weekday: 'long', day: 'numeric', month: 'long' })

  const next = () => {
    settings.setOnboarded()
    // Sem as boas-vindas embaixo: voltar, no Início, sai do app.
    if (router.canDismiss()) router.dismissAll()
    router.replace('/')
  }
  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} style={[styles.root, { backgroundColor: c.paper }]}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <ImageBackground source={ART.forestPanelBooks} resizeMode="cover" style={[styles.panel, { backgroundColor: c.forest }]} accessible={false}>
          <SafeAreaView edges={['top']} style={[styles.panelText, { paddingHorizontal: gutter + 8 }]}>
            <Text style={[type.headline, { color: c.onForest }]}>{today.charAt(0).toUpperCase() + today.slice(1)}</Text>
            <Text style={[type.display, styles.big, { color: c.onForest }]} accessibilityLabel={t('goal.optionA11y', { min: minutes })}>
              {t('goal.option', { min: minutes })}
            </Text>
            <Text style={[type.hand, { color: '#F2823F' }]}>{t('goal.perDay')}</Text>
          </SafeAreaView>
        </ImageBackground>

        <View style={[styles.body, { paddingHorizontal: gutter + 8 }]}>
          <Text accessibilityRole="header" style={[type.largeTitle, styles.center, { color: c.textPrimary }]}>
            {t('goal.title')}
          </Text>
          <Text style={[type.body, styles.center, { color: c.textSecondary }]}>{t('goal.text')}</Text>
          <View accessibilityRole="radiogroup" style={styles.options}>
            {OPTIONS.map(m => {
              const on = m === minutes
              return (
                <Pressable
                  key={m}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={t('goal.optionA11y', { min: m })}
                  onPress={() => setMinutes(m)}
                  style={[styles.option, on ? { backgroundColor: c.ink, borderColor: c.ink } : { borderColor: c.lineStrong }]}
                >
                  <Text style={[type.button, { color: on ? c.onInk : c.textPrimary }]}>{t('goal.option', { min: m })}</Text>
                </Pressable>
              )
            })}
          </View>
          <View style={styles.actions}>
            <Button
              label={t('goal.set')}
              onPress={() => {
                settings.setDailyGoalMinutes(minutes)
                next()
              }}
            />
            <Button variant="ghost" label={t('common.notNow')} onPress={next} />
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: { flexGrow: 1 },
  panel: { minHeight: 380, justifyContent: 'flex-start' },
  panelText: { paddingTop: 20, gap: 2 },
  big: { fontSize: 64, lineHeight: 70 },
  body: { flex: 1, gap: 14, paddingTop: 28, paddingBottom: 16, width: '100%', maxWidth: READABLE_WIDTH, alignSelf: 'center' },
  center: { textAlign: 'center' },
  options: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, paddingVertical: 8 },
  option: { minHeight: minTouch, minWidth: 64, paddingHorizontal: 12, borderRadius: radius.full, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  actions: { marginTop: 'auto', gap: 6, paddingTop: 12 },
})
