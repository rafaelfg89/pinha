import { StyleSheet, Text, View } from 'react-native'
import { Screen } from '@/components/Screen'
import { StateView } from '@/components/StateView'
import { Card } from '@/components/ui'
import { useLive } from '@/data/live'
import { weekStats } from '@/data/stats'
import { useI18n } from '@/i18n'
import { type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

// Figma M16 · Estatísticas. Cada barra é um elemento acessível com o valor em texto.
export default function Estatisticas() {
  const { t, locale } = useI18n()
  const { c } = useTheme()
  const week = useLive('stats', () => weekStats())
  const max = Math.max(...week.days.map(d => d.seconds), 1)
  const weekday = (day: string, style: 'narrow' | 'long') => new Date(`${day}T12:00:00`).toLocaleDateString(locale, { weekday: style })

  return (
    <Screen title={t('tab.stats')}>
      {week.weekSeconds === 0 ? (
        <StateView pose="dormindo" title={t('stats.empty.title')} text={t('stats.empty.text')} size={230} />
      ) : (
        <Card>
          <Text style={[type.subhead, { color: c.textSecondary }]}>{t('stats.week')}</Text>
          <Text style={[type.title, { color: c.textPrimary }]}>{t('stats.minutes', { min: Math.round(week.weekSeconds / 60) })}</Text>
          <View style={styles.chart}>
            {week.days.map(d => {
              const min = Math.round(d.seconds / 60)
              return (
                <View key={d.day} style={styles.col} accessible accessibilityLabel={t('stats.dayA11y', { day: weekday(d.day, 'long'), min })}>
                  <View style={[styles.bar, { height: Math.max(4, (d.seconds / max) * 110), backgroundColor: d.seconds ? c.brandTerracotta : c.bgSubtle }]} />
                  <Text style={[type.caption, { color: c.textSecondary }]}>{weekday(d.day, 'narrow')}</Text>
                </View>
              )
            })}
          </View>
        </Card>
      )}
    </Screen>
  )
}

const styles = StyleSheet.create({
  chart: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, height: 140, paddingTop: 8 },
  col: { flex: 1, alignItems: 'center', gap: 6, justifyContent: 'flex-end' },
  bar: { width: 22, borderRadius: 6 },
})
