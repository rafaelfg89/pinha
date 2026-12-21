import { router } from 'expo-router'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { localDay } from '@/data/db'
import { useLive } from '@/data/live'
import { settings, useSetting } from '@/data/settings'
import { booksDoneThisYear, weekStats } from '@/data/stats'
import { useI18n } from '@/i18n'
import { duration } from '@/lib/format'
import { radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

/**
 * Painel da semana no Início (Figma V05 / TB1): fundo verde-floresta, sequência
 * em Fraunces, tempo da semana com a meta diária e as barrinhas dos dias (hoje
 * em ember). No tablet ganha a meta do ano. Toque leva às Estatísticas.
 */
export function WeekCard({ showYear = false }: { showYear?: boolean }) {
  const { t } = useI18n()
  const { c } = useTheme()
  const week = useLive('stats', () => weekStats())
  const done = useLive('books', () => booksDoneThisYear())
  const yearGoal = useSetting(settings.yearlyGoalBooks)
  const dailyGoal = useSetting(settings.dailyGoalMinutes)
  const max = Math.max(...week.days.map(d => d.seconds), dailyGoal * 60, 60)
  const today = localDay()
  const title = week.streak ? t('home.streak', { count: week.streak }) : t('home.weekStart')
  const line = t('home.weekLine', { time: duration(t, week.weekSeconds), goal: dailyGoal })
  const year = showYear ? ` · ${t('home.goalBooks', { done, count: yearGoal })}` : ''
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${line}${year}`}
      accessibilityHint={t('home.viewStats')}
      onPress={() => router.push('/stats')}
      style={({ pressed }) => [styles.card, { backgroundColor: c.forest, opacity: pressed ? 0.9 : 1 }]}
    >
      <View style={styles.text}>
        <Text style={[type.title, styles.title, { color: c.onForest }]}>{title}</Text>
        <Text style={[type.caption, { color: c.onForest }]}>
          {line}
          {year}
        </Text>
      </View>
      <View style={styles.bars} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {week.days.map(d => (
          <View
            key={d.day}
            style={[styles.bar, { height: Math.max(3, (d.seconds / max) * 34), backgroundColor: d.day === today ? '#F2823F' : '#9AAE8E', opacity: d.seconds || d.day === today ? 1 : 0.45 }]}
          />
        ))}
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 16, borderRadius: radius.sm },
  text: { flex: 1, gap: 4 },
  title: { fontSize: 20, lineHeight: 26 },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 5, height: 36 },
  bar: { width: 8, borderRadius: 1.5 },
})
