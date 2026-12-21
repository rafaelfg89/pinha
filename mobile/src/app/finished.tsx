import { router } from 'expo-router'
import { BookOpen, ChevronLeft, Tablet } from 'lucide-react-native'
import { useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { BookCover } from '@/components/BookCover'
import { IconButton } from '@/components/IconButton'
import { StarRating } from '@/components/reading'
import { useToast } from '@/components/Toast'
import { Chip } from '@/components/ui'
import { useLive } from '@/data/live'
import { finishedYearSeconds, listFinished } from '@/data/paperBooks'
import { intlLocale, useI18n } from '@/i18n'
import { duration } from '@/lib/format'
import { useWindowLayout } from '@/theme/layout'
import { radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

type Kind = 'all' | 'paper' | 'digital'

// Figma "Leitura física e cronômetro" › F07 · Coleção de concluídos (papel e digital).
export default function FinishedScreen() {
  const { t, locale } = useI18n()
  const { c } = useTheme()
  const toast = useToast()
  const { gutter, widthClass } = useWindowLayout()
  const thisYear = new Date().getFullYear()
  const [year, setYear] = useState(thisYear)
  const [kind, setKind] = useState<Kind>('all')
  const [gridW, setGridW] = useState(0)
  const all = useLive('paper', () => listFinished(year), year)
  const list = useMemo(() => (kind === 'all' ? all : all.filter(b => b.kind === kind)), [all, kind])
  const seconds = useLive('stats', () => finishedYearSeconds(all.map(b => b.id)), all)
  const pages = all.reduce((a, b) => a + (b.pages ?? 0), 0)
  const minItem = widthClass === 'compact' ? 96 : 124
  const cols = Math.max(3, Math.floor((gridW + 14) / (minItem + 14)))
  const itemW = gridW ? Math.floor((gridW - (cols - 1) * 14) / cols) : minItem
  const month = (ts: number) => new Date(ts).toLocaleDateString(intlLocale(locale), { month: 'short' }).replace('.', '')

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.root, { backgroundColor: c.paper }]}>
      <View style={[styles.bar, { paddingHorizontal: gutter - 8 }]}>
        <IconButton accessibilityLabel={t('common.back')} icon={<ChevronLeft size={26} color={c.textPrimary} />} onPress={() => router.back()} />
      </View>
      <ScrollView contentContainerStyle={[styles.content, { paddingHorizontal: gutter }]}>
        <Text accessibilityRole="header" style={[type.largeTitle, { color: c.textPrimary }]}>
          {t('finished.title')}
        </Text>
        <Text style={[type.handSmall, { color: c.emberText }]}>{all.length ? t('finished.hand', { count: all.length, year }) : t('finished.handEmpty')}</Text>
        <View style={styles.chips}>
          {[thisYear, thisYear - 1].map(y => (
            <Chip key={y} label={String(y)} selected={year === y} onPress={() => setYear(y)} />
          ))}
          <Chip label={t('finished.kind.all')} selected={kind === 'all'} onPress={() => setKind('all')} />
          <Chip label={t('finished.kind.paper')} selected={kind === 'paper'} onPress={() => setKind('paper')} />
          <Chip label={t('finished.kind.digital')} selected={kind === 'digital'} onPress={() => setKind('digital')} />
        </View>
        {all.length ? (
          <View style={[styles.year, { backgroundColor: c.forest }]}>
            {[
              [String(all.length), t('finished.books', { count: all.length })],
              [pages ? pages.toLocaleString(intlLocale(locale)) : '–', t('finished.pages')],
              [seconds ? duration(t, seconds) : '–', t('finished.time')],
            ].map(([v, l]) => (
              <View key={l} style={styles.yearItem}>
                <Text style={[type.title, { color: c.onForest }]}>{v}</Text>
                <Text style={[type.caption, { color: c.onForest }]}>{l}</Text>
              </View>
            ))}
          </View>
        ) : (
          <Text style={[type.body, { color: c.textSecondary }]}>{t('finished.empty')}</Text>
        )}
        <View style={styles.grid} onLayout={e => setGridW(e.nativeEvent.layout.width)}>
          {list.map(b => (
            <Pressable
              key={`${b.kind}-${b.id}`}
              accessibilityRole="button"
              accessibilityLabel={t('finished.itemA11y', { title: b.title, kind: t(`finished.kind.${b.kind}`), when: month(b.finishedAt) })}
              onPress={() => {
                if (b.kind === 'paper') router.push({ pathname: '/paper/[id]', params: { id: b.id } })
                else if (b.onDevice) router.push({ pathname: '/reader/[id]', params: { id: b.id } })
                else toast({ message: t('finished.elsewhere') })
              }}
              style={[styles.item, { width: itemW }]}
            >
              <BookCover title={b.title} author={b.author} seed={b.id} color={b.coverColor ?? undefined} imageUri={b.coverUri} width={itemW} />
              {b.rating ? <StarRating value={b.rating} size={13} /> : null}
              <View style={styles.meta}>
                {b.kind === 'paper' ? <BookOpen size={12} color={c.textSecondary} /> : <Tablet size={12} color={c.textSecondary} />}
                <Text style={[type.caption, { color: c.textSecondary }]}>{`${t(`finished.kind.${b.kind}`).toLocaleLowerCase(locale)} · ${month(b.finishedAt)}`}</Text>
              </View>
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center' },
  content: { gap: 14, paddingBottom: 48 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  year: { flexDirection: 'row', borderRadius: radius.md, padding: 16, gap: 16 },
  yearItem: { flex: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, rowGap: 20 },
  item: { gap: 4 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
})
