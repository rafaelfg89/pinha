import { router } from 'expo-router'
import { BookOpen, Check, Cloud, CloudOff, CloudUpload, Plus, Trash2 } from 'lucide-react-native'
import { useMemo, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { BookCover } from '@/components/BookCover'
import { useDialog } from '@/components/Dialog'
import { EmptyShelf } from '@/components/EmptyShelf'
import { ActiveSessionCard, PaperTag } from '@/components/reading'
import { Screen } from '@/components/Screen'
import { SearchField } from '@/components/SearchField'
import { useToast } from '@/components/Toast'
import { Chip } from '@/components/ui'
import { useCloudDownload } from '@/components/useCloudDownload'
import { booksInCloudOnly, keepInCloud, removeFromCloud, useCloud } from '@/data/cloud'
import { booksWithWords, hideBook, listBooks, type Book } from '@/data/library'
import { useLive } from '@/data/live'
import { hidePaperBook, listPaperBooks, progressOf, setPaperStatus, type PaperBook } from '@/data/paperBooks'
import { useI18n } from '@/i18n'
import { bookState } from '@/lib/format'
import { formatLabelOf } from '@/lib/formats'
import { useWindowLayout } from '@/theme/layout'
import { minTouch, radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

type Filter = 'all' | 'reading' | 'new' | 'done' | 'words'
type Kind = 'all' | 'digital' | 'paper'
/** Estado do livro de papel na mesma escala dos digitais. */
const paperState = (p: PaperBook) => (p.status === 'done' ? 'done' : p.status === 'want' ? 'new' : 'reading')
type Sort = 'recent' | 'added' | 'title'
const SORTS: Sort[] = ['recent', 'added', 'title']

// Figma "Mobile v2 · Telas" › V06 Biblioteca e "Tablet e desktop v2" › TB2.
// Mesmo comportamento do desktop (Library.tsx): busca em título e autor,
// filtros por estado, ordenação e remover com "Desfazer".
export default function LibraryScreen() {
  const { t, locale } = useI18n()
  const { c } = useTheme()
  const toast = useToast()
  const dialog = useDialog()
  const { widthClass } = useWindowLayout()
  const local = useLive('books', listBooks)
  // Pinha Cloud: o que está na nuvem e não neste aparelho entra na estante e baixa ao abrir.
  const cloud = useCloud()
  const elsewhere = useLive('books', () => booksInCloudOnly(cloud.files), cloud.files)
  const books = useMemo(() => [...local, ...elsewhere], [local, elsewhere])
  const cloudOnly = useMemo(() => new Set(elsewhere.map(b => b.id)), [elsewhere])
  const download = useCloudDownload()
  const paper = useLive('paper', listPaperBooks)
  const [kind, setKind] = useState<Kind>('all')
  const withWords = useLive('vocab', booksWithWords)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [sort, setSort] = useState<Sort>('recent')
  const [gridW, setGridW] = useState(0)

  const counts = useMemo(() => {
    const n = { reading: 0, new: 0, done: 0 }
    if (kind !== 'paper') for (const b of books) n[bookState(b)]++
    if (kind !== 'digital') for (const p of paper) n[paperState(p)]++
    return n
  }, [books, paper, kind])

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

  const shownPaper = useMemo(() => {
    if (kind === 'digital' || filter === 'words') return []
    const q = query.trim().toLocaleLowerCase(locale)
    const list = paper.filter(p => (!q || `${p.title} ${p.author ?? ''}`.toLocaleLowerCase(locale).includes(q)) && (filter === 'all' || paperState(p) === filter))
    if (sort === 'added') return [...list].sort((a, b) => b.addedAt - a.addedAt)
    if (sort === 'title') return [...list].sort((a, b) => a.title.localeCompare(b.title, locale))
    return list
  }, [paper, kind, query, filter, sort, locale])
  const shownDigital = kind === 'paper' ? [] : shown
  const total = (kind === 'paper' ? 0 : books.length) + (kind === 'digital' ? 0 : paper.length)

  // "+" quadrado em ink (Figma V06): adicionar livros.
  const add = (
    <Pressable accessibilityRole="button" accessibilityLabel={t('library.add')} onPress={() => router.push('/add')} style={[styles.add, { backgroundColor: c.ink }]}>
      <Plus size={24} color={c.onInk} strokeWidth={2.2} />
    </Pressable>
  )

  if (!books.length && !paper.length) {
    return (
      <Screen title={t('tab.library')}>
        <EmptyShelf art="readerUnderAraucaria" />
      </Screen>
    )
  }

  const remove = (b: Book) => {
    const undo = hideBook(b.id)
    toast({ message: t('library.removed', { title: b.title }), action: { label: t('common.undo'), onPress: undo } })
  }
  const removePaper = (p: PaperBook) => {
    const undo = hidePaperBook(p.id)
    toast({ message: t('library.removed', { title: p.title }), action: { label: t('common.undo'), onPress: undo } })
  }
  /** Abre o livro; o que está só na nuvem baixa antes (Figma N02 e N03). */
  const open = async (b: Book) => {
    if (cloudOnly.has(b.id) && !(await download(b))) return
    router.push({ pathname: '/reader/[id]', params: { id: b.id } })
  }
  /** Tirar da nuvem (Figma N05): o arquivo fica nos aparelhos onde já foi baixado. */
  const uncloud = async (b: Book) => {
    const yes = await dialog.confirm({
      kind: 'destructive',
      title: t('cloud.remove.title', { title: b.title }),
      message: t(cloudOnly.has(b.id) ? 'cloud.remove.bodyElsewhere' : 'cloud.remove.body'),
      confirm: t('cloud.remove.confirm'),
      cancel: t('cloud.remove.cancel'),
      icon: CloudOff,
    })
    if (!yes) return
    toast({ message: (await removeFromCloud(b.fingerprint)) ? t('cloud.removed', { title: b.title }) : t('cloud.remove.failed') })
  }
  // Folha de opções da marca (Figma AV5 e N04) no toque longo.
  const options = async (b: Book) => {
    const reading = bookState(b) === 'reading'
    const here = !cloudOnly.has(b.id)
    const choice = await dialog.options({
      title: b.title,
      subtitle: [b.author, formatLabelOf(b.format), reading ? `${Math.round(b.progress * 100)}%` : null].filter(Boolean).join(' · '),
      options: [
        { id: 'open', label: !here ? t('library.downloadOpen') : reading && b.page ? t('library.continueFrom', { page: b.page }) : t('library.openBook'), icon: BookOpen },
        ...(cloud.files[b.fingerprint] && cloud.mode !== 'none' ? [{ id: 'uncloud', label: t('library.removeFromCloud'), icon: CloudOff }] : []),
        ...(here && b.keepOffCloud && cloud.mode === 'full' ? [{ id: 'cloud', label: t('library.keepInCloud'), icon: CloudUpload }] : []),
        { id: 'remove', label: t('library.removeConfirm'), icon: Trash2, destructive: true },
      ],
    })
    if (choice === 'open') void open(b)
    if (choice === 'uncloud') void uncloud(b)
    if (choice === 'cloud') keepInCloud(b.fingerprint)
    if (choice === 'remove') remove(b)
  }
  const paperOptions = async (p: PaperBook) => {
    const choice = await dialog.options({
      title: p.title,
      subtitle: [p.author, t('paper.tag')].filter(Boolean).join(' · '),
      options: [
        { id: 'open', label: t('library.openBook'), icon: BookOpen },
        ...(p.status !== 'done' ? [{ id: 'done', label: t('paper.markDone'), icon: Check }] : []),
        { id: 'remove', label: t('library.removeConfirm'), icon: Trash2, destructive: true },
      ],
    })
    if (choice === 'open') router.push({ pathname: '/paper/[id]', params: { id: p.id } })
    if (choice === 'done') setPaperStatus(p.id, 'done')
    if (choice === 'remove') removePaper(p)
  }

  // Colunas pela largura real da área (já sem o trilho): capas de ~96–140.
  const compact = widthClass === 'compact'
  const minItem = compact ? 96 : 124
  const cols = Math.max(3, Math.floor((gridW + 14) / (minItem + 14)))
  const itemW = gridW ? Math.floor((gridW - (cols - 1) * 14) / cols) : minItem
  const searchBox = <SearchField value={query} onChangeText={setQuery} placeholder={t('library.searchPlaceholder')} style={compact ? undefined : styles.searchWide} />

  return (
    <Screen
      title={t('tab.library')}
      note={t('library.summary', { count: books.length + paper.length, reading: counts.reading, done: counts.done })}
      actions={
        <>
          {compact ? null : searchBox}
          {add}
        </>
      }
    >
      {compact ? searchBox : null}
      <ActiveSessionCard />
      {paper.length && books.length ? (
        <View style={styles.chips}>
          <Chip label={t('library.kind.digital', { count: books.length })} selected={kind === 'digital'} onPress={() => setKind(kind === 'digital' ? 'all' : 'digital')} />
          <Chip label={t('library.kind.paper', { count: paper.length })} selected={kind === 'paper'} onPress={() => setKind(kind === 'paper' ? 'all' : 'paper')} />
        </View>
      ) : null}
      <View style={styles.chips}>
        <Chip label={t('library.filter.all', { count: total })} selected={filter === 'all'} onPress={() => setFilter('all')} />
        <Chip label={t('library.filter.reading', { count: counts.reading })} selected={filter === 'reading'} onPress={() => setFilter('reading')} />
        <Chip label={t('library.filter.new', { count: counts.new })} selected={filter === 'new'} onPress={() => setFilter('new')} />
        <Chip label={t('library.filter.done', { count: counts.done })} selected={filter === 'done'} onPress={() => setFilter('done')} />
        {kind !== 'paper' ? <Chip label={t('library.filter.words')} selected={filter === 'words'} onPress={() => setFilter('words')} /> : null}
      </View>
      <View style={styles.links}>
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
        <Pressable accessibilityRole="link" onPress={() => router.push('/finished')} hitSlop={8} style={styles.sort}>
          <Text style={[type.callout, { color: c.textPrimary, fontFamily: 'Shantell-Bold', textDecorationLine: 'underline' }]}>{t('library.finishedLink')}</Text>
        </Pressable>
      </View>

      {!shownDigital.length && !shownPaper.length ? <Text style={[type.body, { color: c.textSecondary }]}>{t('library.empty')}</Text> : null}
      <View style={styles.grid} onLayout={e => setGridW(e.nativeEvent.layout.width)}>
        {shownPaper.map(p => {
          const s = paperState(p)
          const pct = Math.round(progressOf(p) * 100)
          const status = s === 'done' ? t('library.statusDone') : p.status === 'want' ? t('paper.status.want') : pct ? `${pct}%` : t('paper.status.reading')
          return (
            <Pressable
              key={p.id}
              accessibilityRole="button"
              accessibilityLabel={t('library.paperA11y', { title: p.title, author: p.author ?? t('library.unknownAuthor'), status })}
              accessibilityActions={[{ name: 'remove', label: t('library.remove') }]}
              onAccessibilityAction={e => {
                if (e.nativeEvent.actionName === 'remove') removePaper(p)
              }}
              onPress={() => router.push({ pathname: '/paper/[id]', params: { id: p.id } })}
              onLongPress={() => void paperOptions(p)}
              style={[styles.item, { width: itemW }]}
            >
              <BookCover title={p.title} author={p.author} seed={p.id} color={p.coverColor} imageUri={p.coverUri} width={itemW} />
              <View style={styles.paperMeta}>
                <PaperTag />
                <Text style={[type.caption, { color: c.textSecondary }]}>{status}</Text>
              </View>
            </Pressable>
          )
        })}
        {shownDigital.map(b => {
          const s = bookState(b)
          const pct = Math.round(b.progress * 100)
          const downloading = cloud.downloads[b.id]
          const inCloud = cloudOnly.has(b.id)
          const status =
            downloading !== undefined
              ? t('library.downloading', { pct: Math.round(downloading * 100) })
              : inCloud
                ? t('library.inCloud')
                : s === 'done'
                  ? t('library.statusDone')
                  : s === 'new'
                    ? t('library.statusNew')
                    : `${pct}%`
          return (
            <Pressable
              key={b.id}
              accessibilityRole="button"
              accessibilityLabel={t('library.bookA11y', {
                title: b.title,
                author: b.author ?? t('library.unknownAuthor'),
                format: formatLabelOf(b.format),
                progress: inCloud ? status : s === 'reading' ? t('home.percentRead', { pct }) : status,
              })}
              accessibilityHint={inCloud ? t('library.cloudHint') : t('library.bookHint')}
              accessibilityActions={[{ name: 'remove', label: t('library.remove') }]}
              onAccessibilityAction={e => {
                if (e.nativeEvent.actionName === 'remove') remove(b)
              }}
              onPress={() => void open(b)}
              onLongPress={() => void options(b)}
              style={[styles.item, { width: itemW }]}
            >
              <View>
                <BookCover title={b.title} author={b.author} seed={b.id} width={itemW} />
                {inCloud ? (
                  <View style={[styles.cloudBadge, { backgroundColor: c.card, borderColor: c.lineSoft }]}>
                    <Cloud size={16} color={c.textPrimary} strokeWidth={2} />
                  </View>
                ) : null}
                {downloading !== undefined ? (
                  <View style={[styles.downloadTrack, { backgroundColor: c.lineSoft }]}>
                    <View style={[styles.downloadFill, { backgroundColor: c.ember, width: `${Math.max(4, Math.round(downloading * 100))}%` }]} />
                  </View>
                ) : null}
              </View>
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
  links: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, rowGap: 20 },
  item: { gap: 6 },
  paperMeta: { gap: 4 },
  cloudBadge: { position: 'absolute', top: 6, right: 6, width: 28, height: 28, borderRadius: radius.full, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  downloadTrack: { position: 'absolute', left: 8, right: 8, bottom: 10, height: 4, borderRadius: 2, overflow: 'hidden' },
  downloadFill: { height: 4, borderRadius: 2 },
})
