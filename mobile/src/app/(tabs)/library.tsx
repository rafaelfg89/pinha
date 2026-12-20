import { router } from 'expo-router'
import { Plus } from 'lucide-react-native'
import { useMemo, useState } from 'react'
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native'
import { BookCover } from '@/components/BookCover'
import { EmptyShelf } from '@/components/EmptyShelf'
import { Screen } from '@/components/Screen'
import { SearchField } from '@/components/SearchField'
import { useToast } from '@/components/Toast'
import { Chip } from '@/components/ui'
import { booksWithWords, hideBook, listBooks, type Book } from '@/data/library'
import { useLive } from '@/data/live'
import { useI18n } from '@/i18n'
import { bookState } from '@/lib/format'
import { formatLabelOf } from '@/lib/formats'
import { useWindowLayout } from '@/theme/layout'
import { minTouch, radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

type Filter = 'all' | 'reading' | 'new' | 'done' | 'words'
type Sort = 'recent' | 'added' | 'title'
const SORTS: Sort[] = ['recent', 'added', 'title']

// Figma "Mobile v2 · Telas" › V06 Biblioteca e "Tablet e desktop v2" › TB2.
// Mesmo comportamento do desktop (Library.tsx): busca em título e autor,
// filtros por estado, ordenação e remover com "Desfazer".
export default function LibraryScreen() {
  const { t, locale } = useI18n()
  const { c } = useTheme()
  const toast = useToast()
  const { widthClass } = useWindowLayout()
  const books = useLive('books', listBooks)
  const withWords = useLive('vocab', booksWithWords)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [sort, setSort] = useState<Sort>('recent')
  const [gridW, setGridW] = useState(0)

  const counts = useMemo(() => {
    const n = { reading: 0, new: 0, done: 0 }
    for (const b of books) n[bookState(b)]++
    return n
  }, [books])

  const shown = useMemo(() => {
    const q = query.trim().toLocaleLowerCase(locale)
    const list = books.filter(b => {
      if (q && !`${b.title} ${b.author ?? ''}`.toLocaleLowerCase(locale).includes(q)) return false
      if (filter === 'words') return withWords.has(b.id)
      return filter === 'all' || bookState(b) === filter
    })
    if (sort === 'added') return [...list].sort((a, b) => b.addedAt - a.addedAt)
    if (sort === 'title') return [...list].sort((a, b) => a.title.localeCompare(b.title, locale))
    return list // listBooks já vem por "abertos recentemente"
  }, [books, query, filter, sort, withWords, locale])

  // "+" quadrado em ink (Figma V06): adicionar livros.
  const add = (
    <Pressable accessibilityRole="button" accessibilityLabel={t('library.add')} onPress={() => router.push('/add')} style={[styles.add, { backgroundColor: c.ink }]}>
      <Plus size={24} color={c.onInk} strokeWidth={2.2} />
    </Pressable>
  )

  if (!books.length) {
    return (
      <Screen title={t('tab.library')}>
        <EmptyShelf />
      </Screen>
    )
  }

  const remove = (b: Book) => {
    const undo = hideBook(b.id)
    toast({ message: t('library.removed', { title: b.title }), action: { label: t('common.undo'), onPress: undo } })
  }
  const options = (b: Book) =>
    Alert.alert(t('library.options', { title: b.title }), undefined, [
      { text: t('library.remove'), style: 'destructive', onPress: () => remove(b) },
      { text: t('common.cancel'), style: 'cancel' },
    ])

  // Colunas pela largura real da área (já sem o trilho): capas de ~96–140.
  const compact = widthClass === 'compact'
  const minItem = compact ? 96 : 124
  const cols = Math.max(3, Math.floor((gridW + 14) / (minItem + 14)))
  const itemW = gridW ? Math.floor((gridW - (cols - 1) * 14) / cols) : minItem
  const searchBox = <SearchField value={query} onChangeText={setQuery} placeholder={t('library.searchPlaceholder')} style={compact ? undefined : styles.searchWide} />

  return (
    <Screen
      title={t('tab.library')}
      note={t('library.summary', { count: books.length, reading: counts.reading, done: counts.done })}
      actions={
        <>
          {compact ? null : searchBox}
          {add}
        </>
      }
    >
      {compact ? searchBox : null}
      <View style={styles.chips}>
        <Chip label={t('library.filter.all', { count: books.length })} selected={filter === 'all'} onPress={() => setFilter('all')} />
        <Chip label={t('library.filter.reading', { count: counts.reading })} selected={filter === 'reading'} onPress={() => setFilter('reading')} />
        <Chip label={t('library.filter.new', { count: counts.new })} selected={filter === 'new'} onPress={() => setFilter('new')} />
        <Chip label={t('library.filter.done', { count: counts.done })} selected={filter === 'done'} onPress={() => setFilter('done')} />
        <Chip label={t('library.filter.words')} selected={filter === 'words'} onPress={() => setFilter('words')} />
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t('library.sort')} ${t(`library.sort.${sort}`)}`}
        onPress={() => setSort(SORTS[(SORTS.indexOf(sort) + 1) % SORTS.length])}
        hitSlop={8}
        style={styles.sort}
      >
        <Text style={[type.callout, { color: c.emberText, fontFamily: 'Shantell-Bold' }]}>
          {t('library.sort')} {t(`library.sort.${sort}`).toLocaleLowerCase(locale)}
        </Text>
      </Pressable>

      {!shown.length ? <Text style={[type.body, { color: c.textSecondary }]}>{t('library.empty')}</Text> : null}
      <View style={styles.grid} onLayout={e => setGridW(e.nativeEvent.layout.width)}>
        {shown.map(b => {
          const s = bookState(b)
          const pct = Math.round(b.progress * 100)
          const status = s === 'done' ? t('library.statusDone') : s === 'new' ? t('library.statusNew') : `${pct}%`
          return (
            <Pressable
              key={b.id}
              accessibilityRole="button"
              accessibilityLabel={t('library.bookA11y', {
                title: b.title,
                author: b.author ?? t('library.unknownAuthor'),
                format: formatLabelOf(b.format),
                progress: s === 'reading' ? t('home.percentRead', { pct }) : status,
              })}
              accessibilityHint={t('library.bookHint')}
              accessibilityActions={[{ name: 'remove', label: t('library.remove') }]}
              onAccessibilityAction={e => {
                if (e.nativeEvent.actionName === 'remove') remove(b)
              }}
              onPress={() => router.push({ pathname: '/reader/[id]', params: { id: b.id } })}
              onLongPress={() => options(b)}
              style={[styles.item, { width: itemW }]}
            >
              <BookCover title={b.title} author={b.author} seed={b.id} width={itemW} />
              <Text style={[type.caption, { color: c.textSecondary }]}>{status}</Text>
            </Pressable>
          )
        })}
      </View>
    </Screen>
  )
}

const styles = StyleSheet.create({
  add: { width: minTouch, height: minTouch, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  sort: { alignSelf: 'flex-start', minHeight: 36, justifyContent: 'center' },
  searchWide: { width: 320 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, rowGap: 20 },
  item: { gap: 6 },
})
