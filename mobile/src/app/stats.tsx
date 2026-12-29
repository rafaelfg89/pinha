import { router } from 'expo-router'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { BookCover } from '@/components/BookCover'
import { Screen } from '@/components/Screen'
import { StateView } from '@/components/StateView'
import { StreakDays } from '@/components/StreakDays'
import { Card, ProgressBar } from '@/components/ui'
import { localDay } from '@/data/db'
import { useLive } from '@/data/live'
import { settings, useSetting } from '@/data/settings'
import { statsOverview } from '@/data/stats'
import { intlLocale, useI18n } from '@/i18n'
import { duration } from '@/lib/format'
import { streakTexts } from '@/lib/streak'
import { useWindowLayout } from '@/theme/layout'
import { radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

const CHART_H = 140

// Figma M16 · Estatísticas. Mesmos números do desktop (Stats.tsx): tempo com a
// variação sobre a semana passada, páginas por dia, sequência e recorde,
// palavras novas, minutos por dia com a meta diária, meta do ano, livros em
// andamento e vocabulário. Em janela larga, duas colunas.
export default function StatsScreen() {
  const { t, locale } = useI18n()
  const { c } = useTheme()
  const { twoPane, widthClass } = useWindowLayout()
  const s = useLive('stats', () => statsOverview())
  const vocabVersion = useLive('vocab', () => Date.now())
  const goalMin = useSetting(settings.dailyGoalMinutes)
  const yearGoal = useSetting(settings.yearlyGoalBooks)
  void vocabVersion

  const loc = intlLocale(locale)
  const fmtDay = (day: string, o: Intl.DateTimeFormatOptions) => new Date(`${day}T12:00:00`).toLocaleDateString(loc, o)
  const range = t('stats.weekRange', { from: fmtDay(s.days[0].day, { day: 'numeric', month: 'short' }), to: fmtDay(s.days[6].day, { day: 'numeric', month: 'short' }) })

  const delta = s.lastWeekSeconds > 0 ? Math.round(((s.weekSeconds - s.lastWeekSeconds) / s.lastWeekSeconds) * 100) : null
  const pagesPerDay = Math.round(s.weekPages / s.daysSoFar)
  const goalSec = goalMin * 60
  const max = Math.max(goalSec * 1.4, ...s.days.map(d => d.seconds), 60)
  const today = localDay()
  const year = new Date().getFullYear()

  const nothingYet = s.weekSeconds === 0 && s.lastWeekSeconds === 0 && !s.reading.length && s.vocab.new + s.vocab.learning + s.vocab.known === 0
  if (nothingYet) {
    return (
      <Screen title={t('stats.title')} onBack={() => router.back()}>
        <StateView art="personNapping" title={t('stats.empty.title')} text={t('stats.empty.text')} size={230} />
      </Screen>
    )
  }

  const kpis = (
    <View style={styles.kpis}>
      <Kpi label={t('stats.kpi.time')} value={duration(t, s.weekSeconds)} note={delta === null ? t('stats.kpi.timeFirstWeek') : t('stats.kpi.timeDelta', { delta: delta > 0 ? `+${delta}` : delta })} wide={widthClass !== 'compact'} />
      <Kpi label={t('stats.kpi.pages')} value={String(s.weekPages)} note={t('stats.kpi.pagesPerDay', { count: pagesPerDay })} wide={widthClass !== 'compact'} />
      <Kpi label={t('stats.kpi.streak')} value={t('stats.kpi.streakDays', { count: s.streak.current })} note={t('stats.kpi.best', { count: s.streak.best })} wide={widthClass !== 'compact'} />
      <Kpi label={t('stats.kpi.words')} value={String(s.wordsThisWeek)} note={t('stats.kpi.wordsKnown', { count: s.wordsKnown })} wide={widthClass !== 'compact'} />
    </View>
  )

  const texts = streakTexts(s.streak)
  const streakCard = (
    <Card>
      <Text accessibilityRole="header" style={[type.title, { color: c.textPrimary }]}>{t(texts.title.key, { count: texts.title.count })}</Text>
      <Text style={[type.body, { color: c.emberText }]}>{t(texts.line.key, { count: texts.line.count })}</Text>
      <StreakDays streak={s.streak} weeks={5} textColor={c.textSecondary} label={t('streak.monthLabel', { count: s.streak.calendar.filter(d => d.read).length })} />
      <Text style={[type.caption, { color: c.textSecondary }]}>{t('streak.next', { count: s.streak.next })}</Text>
    </Card>
  )

  const chart = (
    <Card>
      <Text accessibilityRole="header" style={[type.headline, { color: c.textPrimary }]}>{t('stats.chart.title')}</Text>
      <View style={styles.chart}>
        {/* Linha tracejada da meta diária */}
        <View
          pointerEvents="none"
          style={[styles.goal, { bottom: 22 + (goalSec / max) * CHART_H, borderColor: c.textSecondary }]}
          importantForAccessibility="no-hide-descendants"
        >
          <Text style={[type.caption, styles.goalText, { color: c.textSecondary, backgroundColor: c.card }]}>{t('stats.chart.goal', { minutes: goalMin })}</Text>
        </View>
        {s.days.map(d => {
          const isToday = d.day === today
          const label = t('stats.chart.barTitle', { day: fmtDay(d.day, { weekday: 'long' }), time: duration(t, d.seconds), count: d.pages })
          return (
            <View key={d.day} style={styles.col} accessible accessibilityLabel={label}>
              <Text style={[type.caption, { color: c.textSecondary }]}>{d.seconds >= 60 ? Math.round(d.seconds / 60) : ''}</Text>
              <View style={[styles.bar, { height: Math.max(4, (d.seconds / max) * CHART_H), backgroundColor: isToday ? c.ember : d.seconds ? c.sage : c.paper2 }]} />
              <Text style={[type.caption, { color: isToday ? c.textPrimary : c.textSecondary, fontFamily: isToday ? 'Shantell-Bold' : 'Shantell-Medium' }]}>
                {fmtDay(d.day, { weekday: 'narrow' })}
              </Text>
            </View>
          )
        })}
      </View>
      <View style={styles.legend}>
        <Dot color={c.ember} label={t('stats.chart.today')} />
        <Dot color={c.sage} label={t('stats.chart.previous')} />
      </View>
    </Card>
  )

  const cells = Math.min(30, yearGoal)
  const yearCard = (
    <Card>
      <Text accessibilityRole="header" style={[type.headline, { color: c.textPrimary }]}>{t('stats.year.title', { year })}</Text>
      <View style={styles.yearTop} accessible accessibilityLabel={t('stats.year.label', { done: s.booksDoneThisYear, goal: yearGoal })}>
        <Text style={[type.largeTitle, { color: c.textPrimary }]}>{s.booksDoneThisYear}</Text>
        <Text style={[type.body, { color: c.textSecondary }]}>{t('stats.year.books', { goal: yearGoal })}</Text>
      </View>
      <View style={styles.cells} importantForAccessibility="no-hide-descendants">
        {Array.from({ length: cells }, (_, i) => (
          <View key={i} style={[styles.cell, { backgroundColor: i < s.booksDoneThisYear ? c.ink : c.paper2 }]} />
        ))}
      </View>
      <Text style={[type.caption, { color: c.textSecondary }]}>{t('stats.year.hint')}</Text>
    </Card>
  )

  const readingCard = (
    <Card>
      <Text accessibilityRole="header" style={[type.headline, { color: c.textPrimary }]}>{t('stats.reading.title')}</Text>
      {s.reading.length ? (
        s.reading.map(b => (
          <Pressable key={b.id} accessibilityRole="button" onPress={() => router.push({ pathname: '/reader/[id]', params: { id: b.id } })} style={styles.readingRow}>
            <BookCover title={b.title} author={b.author} seed={b.id} width={40} />
            <View style={styles.flex}>
              <Text numberOfLines={1} style={[type.callout, { color: c.textPrimary }]}>{b.title}</Text>
              <ProgressBar value={b.progress} label={`${Math.round(b.progress * 100)}%`} />
              <Text style={[type.caption, { color: c.textSecondary }]}>
                {b.weekSeconds ? t('stats.reading.thisWeek', { time: duration(t, b.weekSeconds) }) : t('stats.reading.noneThisWeek')}
              </Text>
            </View>
          </Pressable>
        ))
      ) : (
        <Text style={[type.subhead, { color: c.textSecondary }]}>{t('stats.reading.empty')}</Text>
      )}
    </Card>
  )

  const total = s.vocab.new + s.vocab.learning + s.vocab.known
  const vocabCard = (
    <Card>
      <Text accessibilityRole="header" style={[type.headline, { color: c.textPrimary }]}>{t('stats.vocab.title')}</Text>
      {total ? (
        <>
          <View style={[styles.stack, { backgroundColor: c.paper2 }]} importantForAccessibility="no-hide-descendants">
            {s.vocab.new ? <View style={{ flex: s.vocab.new, backgroundColor: c.butter }} /> : null}
            {s.vocab.learning ? <View style={{ flex: s.vocab.learning, backgroundColor: c.ember }} /> : null}
            {s.vocab.known ? <View style={{ flex: s.vocab.known, backgroundColor: c.ink }} /> : null}
          </View>
          <View style={styles.legend}>
            <Dot color={c.butter} label={t('stats.vocab.new', { count: s.vocab.new })} />
            <Dot color={c.ember} label={t('stats.vocab.learning', { count: s.vocab.learning })} />
            <Dot color={c.ink} label={t('stats.vocab.known', { count: s.vocab.known })} />
          </View>
        </>
      ) : (
        <Text style={[type.subhead, { color: c.textSecondary }]}>{t('stats.vocab.empty')}</Text>
      )}
    </Card>
  )

  return (
    <Screen title={t('stats.title')} subtitle={range} onBack={() => router.back()}>
      {kpis}
      {streakCard}
      {twoPane ? (
        <View style={styles.columns}>
          <View style={styles.colMain}>
            {chart}
            {readingCard}
          </View>
          <View style={styles.colSide}>
            {yearCard}
            {vocabCard}
          </View>
        </View>
      ) : (
        <>
          {chart}
          {yearCard}
          {readingCard}
          {vocabCard}
        </>
      )}
    </Screen>
  )
}

function Kpi({ label, value, note, wide }: { label: string; value: string; note: string; wide: boolean }) {
  const { c } = useTheme()
  return (
    <Card style={[styles.kpi, wide && styles.kpiWide]}>
      <Text style={[type.caption, { color: c.textSecondary }]}>{label}</Text>
      <Text style={[type.title, { color: c.textPrimary }]}>{value}</Text>
      <Text style={[type.caption, { color: c.textSecondary }]}>{note}</Text>
    </Card>
  )
}

function Dot({ color, label }: { color: string; label: string }) {
  const { c } = useTheme()
  return (
    <View style={styles.dotRow}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Text style={[type.caption, { color: c.textSecondary }]}>{label}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 4 },
  kpis: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  kpi: { flexGrow: 1, flexBasis: '45%', gap: 2 },
  kpiWide: { flexBasis: '22%' },
  chart: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, height: CHART_H + 44, paddingTop: 8 },
  col: { flex: 1, alignItems: 'center', gap: 4, justifyContent: 'flex-end' },
  bar: { width: '70%', maxWidth: 34, borderRadius: 6 },
  goal: { position: 'absolute', left: 0, right: 0, borderTopWidth: 1, borderStyle: 'dashed' },
  goalText: { position: 'absolute', right: 0, top: -9, paddingHorizontal: 4 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  dotRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  yearTop: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  cells: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  cell: { width: 18, height: 18, borderRadius: radius.sm / 2 },
  readingRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  stack: { flexDirection: 'row', height: 14, borderRadius: 7, overflow: 'hidden', gap: 2 },
  columns: { flexDirection: 'row', gap: 16, alignItems: 'flex-start' },
  colMain: { flex: 3, gap: 16 },
  colSide: { flex: 2, gap: 16 },
})
