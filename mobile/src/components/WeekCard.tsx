import { router } from 'expo-router'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { StreakDays } from '@/components/StreakDays'
import { useLive } from '@/data/live'
import { settings, useSetting } from '@/data/settings'
import { booksDoneThisYear, weekStats } from '@/data/stats'
import { useI18n } from '@/i18n'
import { duration } from '@/lib/format'
import { streakTexts } from '@/lib/streak'
import { radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

/**
 * Painel da semana no Início (Figma V05 / TB1): fundo verde-floresta, sequência
 * em Fraunces com um convite, os dias já lidos (hoje em ember) e o tempo da
 * semana com a meta diária. No tablet ganha a meta do ano. Toque leva às Estatísticas.
 */
export function WeekCard({ showYear = false }: { showYear?: boolean }) {
  const { t } = useI18n()
  const { c } = useTheme()
  const week = useLive('stats', () => weekStats())
  const done = useLive('books', () => booksDoneThisYear())
  const yearGoal = useSetting(settings.yearlyGoalBooks)
  const dailyGoal = useSetting(settings.dailyGoalMinutes)
  const texts = streakTexts(week.streak)
  const title = t(texts.title.key, { count: texts.title.count })
  const invite = t(texts.line.key, { count: texts.line.count })
  const line = t('home.weekLine', { time: duration(t, week.weekSeconds), goal: dailyGoal })
  const year = showYear ? ` · ${t('home.goalBooks', { done, count: yearGoal })}` : ''
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${invite} ${line}${year}`}
      accessibilityHint={t('home.viewStats')}
      onPress={() => router.push('/stats')}
      style={({ pressed }) => [styles.card, { backgroundColor: c.forest, opacity: pressed ? 0.9 : 1 }]}
    >
      <View style={styles.text}>
        <Text style={[type.title, styles.title, { color: c.onForest }]}>{title}</Text>
        <Text style={[type.callout, { color: c.onForest }]}>{invite}</Text>
      </View>
      <StreakDays streak={week.streak} weeks={1} textColor={c.onForest} label={t('streak.weekLabel', { count: week.streak.calendar.slice(-7).filter(d => d.read).length })} />
      <Text style={[type.caption, { color: c.onForest }]}>
        {line}
        {year}
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  card: { gap: 14, padding: 16, borderRadius: radius.sm },
  text: { gap: 4 },
  title: { fontSize: 20, lineHeight: 26 },
})
