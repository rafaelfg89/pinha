import { router } from 'expo-router'
import { ChevronRight } from 'lucide-react-native'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { BookCover } from '@/components/BookCover'
import { Button } from '@/components/Button'
import { PaperIcon } from '@/components/brand'
import { Screen } from '@/components/Screen'
import { StateView } from '@/components/StateView'
import { Card, FormatBadge, ProgressBar, SectionTitle } from '@/components/ui'
import { listBooks, type Book } from '@/data/library'
import { useLive } from '@/data/live'
import { weekStats } from '@/data/stats'
import { useI18n } from '@/i18n'
import { formatLabelOf } from '@/lib/formats'
import { type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

const formatLabel = (b: Book) => formatLabelOf(b.format)

// Figma M03 · Início.
export default function Inicio() {
  const { t, locale } = useI18n()
  const { c } = useTheme()
  const books = useLive('books', listBooks)
  const week = useLive('stats', () => weekStats())
  const h = new Date().getHours()
  const greeting = t(h < 5 || h >= 18 ? 'home.evening' : h < 12 ? 'home.morning' : 'home.afternoon')
  const today = new Date().toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })

  if (!books.length) {
    return (
      <Screen title={greeting}>
        <StateView pose="lendo" title={t('home.empty.title')} text={t('home.empty.text')}>
          <Button label={t('library.add')} onPress={() => router.push('/adicionar')} />
        </StateView>
      </Screen>
    )
  }

  const current = books[0]
  const started = current.progress > 0
  const pct = Math.round(current.progress * 100)
  const minutes = Math.round(week.weekSeconds / 60)
  return (
    <Screen title={greeting} subtitle={today.charAt(0).toUpperCase() + today.slice(1)}>
      <Card>
        <View style={styles.continueRow}>
          <BookCover title={current.title} author={current.author} seed={current.id} width={92} />
          <View style={styles.info}>
            <Text style={[type.caption, styles.label, { color: c.accentInk }]}>{t(started ? 'home.continueLabel' : 'home.startLabel')}</Text>
            <Text style={[type.title, { color: c.textPrimary }]} numberOfLines={3}>
              {current.title}
            </Text>
            <Text style={[type.subhead, { color: c.textSecondary }]} numberOfLines={1}>
              {current.author ?? t('library.unknownAuthor')}
            </Text>
            <View style={styles.meta}>
              <FormatBadge label={formatLabel(current)} />
              <Text style={[type.caption, { color: c.textSecondary }]}>{t('home.read', { pct })}</Text>
            </View>
            <ProgressBar value={current.progress} label={t('home.read', { pct })} />
          </View>
        </View>
        <Button
          label={started && current.page ? t('home.continueAt', { page: current.page }) : t(started ? 'home.continue' : 'home.start')}
          onPress={() => router.push(`/leitor/${current.id}`)}
        />
      </Card>

      <Pressable accessibilityRole="button" onPress={() => router.push('/estatisticas')}>
        <Card style={styles.week}>
          <View style={[styles.weekIcon, { backgroundColor: c.brandTerracottaSoft }]}>
            <PaperIcon name="estatisticas" size={26} />
          </View>
          <View style={styles.info}>
            <Text style={[type.headline, { color: c.textPrimary }]}>
              {week.streak ? t('home.streak', { count: week.streak }) : t('home.weekNone')}
            </Text>
            {minutes > 0 ? <Text style={[type.subhead, { color: c.textSecondary }]}>{t('home.weekMinutes', { min: minutes })}</Text> : null}
          </View>
          <ChevronRight size={20} color={c.textSecondary} />
        </Card>
      </Pressable>

      {books.length > 1 ? (
        <>
          <SectionTitle
            action={
              <Pressable accessibilityRole="button" hitSlop={10} onPress={() => router.push('/biblioteca')}>
                <Text style={[type.callout, { color: c.accentInk }]}>{t('home.seeAll')}</Text>
              </Pressable>
            }
          >
            {t('home.next')}
          </SectionTitle>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shelf}>
            {books.slice(1, 8).map(b => (
              <Pressable
                key={b.id}
                accessibilityRole="button"
                accessibilityLabel={`${b.title}, ${formatLabel(b)}`}
                onPress={() => router.push(`/leitor/${b.id}`)}
                style={styles.shelfItem}
              >
                <BookCover title={b.title} author={b.author} seed={b.id} width={100} />
                <View style={styles.meta}>
                  <FormatBadge label={formatLabel(b)} />
                  <Text style={[type.caption, { color: c.textSecondary }]}>
                    {b.progress >= 1 ? t('home.done') : b.progress > 0 ? `${Math.round(b.progress * 100)}%` : t('home.new')}
                  </Text>
                </View>
              </Pressable>
            ))}
          </ScrollView>
        </>
      ) : null}
    </Screen>
  )
}

const styles = StyleSheet.create({
  continueRow: { flexDirection: 'row', gap: 16 },
  info: { flex: 1, gap: 6 },
  label: { letterSpacing: 0.8 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  week: { flexDirection: 'row', alignItems: 'center' },
  weekIcon: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  shelf: { gap: 14, paddingBottom: 8 },
  shelfItem: { gap: 6, width: 100 },
})
