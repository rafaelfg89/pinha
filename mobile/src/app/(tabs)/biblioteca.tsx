import { router } from 'expo-router'
import { Plus } from 'lucide-react-native'
import { useMemo, useState } from 'react'
import { Alert, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { BookCover } from '@/components/BookCover'
import { Button } from '@/components/Button'
import { IconButton } from '@/components/IconButton'
import { Screen } from '@/components/Screen'
import { StateView } from '@/components/StateView'
import { Chip, FormatBadge, ProgressBar } from '@/components/ui'
import { listBooks, removeBook, type Book } from '@/data/library'
import { useLive } from '@/data/live'
import { useI18n } from '@/i18n'
import { FORMATS, formatLabelOf, type BookFormat } from '@/lib/formats'
import { type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

const formatLabel = (b: Book) => formatLabelOf(b.format)

// Figma M04 · Biblioteca (e M05 · Biblioteca vazia).
export default function Biblioteca() {
  const { t } = useI18n()
  const { c } = useTheme()
  const { width } = useWindowDimensions()
  const books = useLive('books', listBooks)
  const [filter, setFilter] = useState<BookFormat | 'all'>('all')
  const formats = useMemo(() => FORMATS.filter(f => books.some(b => b.format === f.format)), [books])
  const shown = filter === 'all' ? books : books.filter(b => b.format === filter)
  // 3 colunas no celular; mais colunas em tablet.
  const cols = Math.max(3, Math.floor((width - 32) / 150))
  const itemW = Math.floor((width - 32 - (cols - 1) * 16) / cols)

  const add = (
    <IconButton accessibilityLabel={t('library.add')} variant="tonal" icon={<Plus size={22} color={c.textPrimary} />} onPress={() => router.push('/adicionar')} />
  )

  if (!books.length) {
    return (
      <Screen title={t('tab.library')} actions={add}>
        <StateView pose="lendo" title={t('home.empty.title')} text={t('home.empty.text')}>
          <View style={styles.badges}>
            {FORMATS.map(f => (
              <FormatBadge key={f.format} label={f.label} />
            ))}
          </View>
          <Button label={t('library.add')} onPress={() => router.push('/adicionar')} />
        </StateView>
      </Screen>
    )
  }

  const confirmRemove = (b: Book) =>
    Alert.alert(t('library.remove.title', { title: b.title }), t('library.remove.text'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('library.remove.confirm'), style: 'destructive', onPress: () => removeBook(b.id) },
    ])

  return (
    <Screen title={t('tab.library')} actions={add}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        <Chip label={t('library.all')} selected={filter === 'all'} onPress={() => setFilter('all')} />
        {formats.map(f => (
          <Chip key={f.format} label={f.label} selected={filter === f.format} onPress={() => setFilter(f.format)} />
        ))}
      </ScrollView>
      <Text style={[type.subhead, { color: c.textSecondary }]}>{t('library.count', { count: shown.length })}</Text>
      <View style={styles.grid}>
        {shown.map(b => {
          const pct = Math.round(b.progress * 100)
          const progress = b.progress >= 1 ? t('home.done') : b.progress > 0 ? t('home.read', { pct }) : t('home.new')
          return (
            <Pressable
              key={b.id}
              accessibilityRole="button"
              accessibilityLabel={t('library.bookA11y', { title: b.title, author: b.author ?? t('library.unknownAuthor'), format: formatLabel(b), progress })}
              accessibilityHint={t('library.bookHint')}
              onPress={() => router.push(`/leitor/${b.id}`)}
              onLongPress={() => confirmRemove(b)}
              style={[styles.item, { width: itemW }]}
            >
              <BookCover title={b.title} author={b.author} seed={b.id} width={itemW} />
              <Text numberOfLines={1} style={[type.caption, { color: c.textPrimary, fontFamily: 'Inter-SemiBold' }]}>
                {b.title}
              </Text>
              <View style={styles.meta}>
                <FormatBadge label={formatLabel(b)} />
                <Text style={[type.caption, { color: c.textSecondary }]}>{b.progress > 0 && b.progress < 1 ? `${pct}%` : progress}</Text>
              </View>
              <ProgressBar value={b.progress} label={progress} />
            </Pressable>
          )
        })}
      </View>
    </Screen>
  )
}

const styles = StyleSheet.create({
  chips: { gap: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, rowGap: 22 },
  item: { gap: 6 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center', marginBottom: 6 },
})
