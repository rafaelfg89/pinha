import { router } from 'expo-router'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { BookCover } from '@/components/BookCover'
import { Button } from '@/components/Button'
import { EmptyShelf } from '@/components/EmptyShelf'
import { ActiveSessionCard, PaperTag } from '@/components/reading'
import { Screen } from '@/components/Screen'
import { ProgressBar } from '@/components/ui'
import { WeekCard } from '@/components/WeekCard'
import { WordCard } from '@/components/WordCard'
import { listBooks, type Book } from '@/data/library'
import { useLive } from '@/data/live'
import { listPaperBooks, progressOf, type PaperBook } from '@/data/paperBooks'
import { useActiveSession } from '@/reading/session'
import { settings, useSetting } from '@/data/settings'
import { getWord, listWords } from '@/data/vocabulary'
import { intlLocale, useI18n } from '@/i18n'
import { bookState, greeting, relativeTime } from '@/lib/format'
import { pronounce } from '@/lib/speech'
import { useWindowLayout } from '@/theme/layout'
import { radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

// Figma "Mobile v2 · Telas" › V05 Início (celular) e "Tablet e desktop v2" › TB1.
// Regras do desktop (Home.tsx): o livro atual é o último aberto que ainda não
// foi concluído; "A seguir" mostra os próximos não concluídos; "Voltar ao
// início" aparece quando já passou da primeira página.
export default function HomeScreen() {
  const { t, locale } = useI18n()
  const { c } = useTheme()
  const { twoPane } = useWindowLayout()
  const books = useLive('books', listBooks)
  const words = useLive('vocab', listWords)
  const paperReading = useLive('paper', () => listPaperBooks().find(p => p.status === 'reading') ?? null)
  const { session } = useActiveSession()
  const paperCard = session ? <ActiveSessionCard /> : paperReading ? <PaperCard book={paperReading} primary={!books.length} /> : null
  const name = useSetting(settings.name)
  const hello = name ? t('home.greetingName', { greeting: greeting(t), name: name.split(' ')[0] }) : greeting(t)
  const today = new Date().toLocaleDateString(intlLocale(locale), { weekday: 'long', day: 'numeric', month: 'long' })
  const subtitle = today.charAt(0).toUpperCase() + today.slice(1)

  if (!books.length) {
    return (
      <Screen title={hello} subtitle={subtitle}>
        {paperCard}
        <EmptyShelf art="readerFirstShelf" />
      </Screen>
    )
  }

  const open = books.filter(b => bookState(b) !== 'done')
  const current = open[0] ?? books[0]
  const next = open.filter(b => b.id !== current.id).slice(0, 8)
  const state = bookState(current)
  const pct = Math.round(current.progress * 100)
  const page = current.page ?? 1
  const pageCount = current.pageCount
  const openBook = (id: string) => router.push({ pathname: '/reader/[id]', params: { id } })

  const continueCard = (
    <View style={[styles.card, { backgroundColor: c.card, borderColor: c.lineSoft }]}>
      <View style={styles.continueRow}>
        <BookCover title={current.title} author={current.author} seed={current.id} width={twoPane ? 110 : 96} />
        <View style={styles.info}>
          <Text style={[type.handSmall, { color: c.emberText }]}>{state === 'new' ? t('home.startHand') : t('home.continueHand')}</Text>
          <Text style={[type.title, { color: c.textPrimary }]} numberOfLines={3}>
            {current.title}
          </Text>
          <Text style={[type.subhead, { color: c.textSecondary }]}>
            {state === 'reading' && current.positionUpdatedAt
              ? t('home.resumeLine', { page, when: relativeTime(t, locale, current.positionUpdatedAt) })
              : t('home.startLine')}
          </Text>
          <ProgressBar value={current.progress} label={t('home.percentRead', { pct })} style={styles.progress} />
          <Text style={[type.caption, { color: c.textSecondary }]}>
            {pageCount ? `${t('reader.page', { page, total: pageCount })} · ${pct}%` : t('home.percentRead', { pct })}
          </Text>
        </View>
      </View>
      <Button label={state === 'reading' ? t('home.continueFrom', { page }) : t('home.beginReading')} onPress={() => openBook(current.id)} />
      {state === 'reading' && page > 1 && twoPane ? (
        <Button
          variant="secondary"
          label={t('home.backToStart')}
          onPress={() => router.push({ pathname: '/reader/[id]', params: { id: current.id, at: 'start' } })}
        />
      ) : null}
    </View>
  )

  const shelf = next.length ? (
    <View style={styles.section}>
      <SectionHead title={t('home.upNext')} action={t('home.viewLibrary')} onAction={() => router.push('/library')} />
      {twoPane ? (
        <View style={styles.grid}>
          {next.map(b => (
            <ShelfItem key={b.id} book={b} onPress={() => openBook(b.id)} />
          ))}
        </View>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shelf}>
          {next.map(b => (
            <ShelfItem key={b.id} book={b} onPress={() => openBook(b.id)} />
          ))}
        </ScrollView>
      )}
    </View>
  ) : null

  const savedWords = words.length ? (
    <View style={styles.section}>
      <SectionHead title={t('home.savedWords')} action={t('home.viewAllWords', { count: words.length })} onAction={() => router.push('/saved')} />
      {words.slice(0, 2).map(w => (
        <WordCard
          key={w.id}
          term={w.term}
          ipa={w.ipa}
          translation={w.translation}
          source={w.bookTitle ? `${w.bookTitle} · ${t('home.pageShort', { page: w.page ?? '—' })}` : null}
          listenLabel={t('home.listenWord', { word: w.term })}
          onListen={() => pronounce(getWord(w.term)?.entry ?? null, w.term, 'us')}
          onPress={() => router.push({ pathname: '/saved', params: { term: w.term } })}
        />
      ))}
    </View>
  ) : null

  return (
    <Screen title={hello} subtitle={subtitle}>
      {twoPane ? (
        <View style={styles.columns}>
          <View style={styles.mainCol}>
            {continueCard}
            {paperCard}
            <WeekCard showYear />
          </View>
          <View style={styles.sideCol}>
            {shelf}
            {savedWords}
          </View>
        </View>
      ) : (
        <>
          {continueCard}
          {paperCard}
          <WeekCard />
          {shelf}
        </>
      )}
    </Screen>
  )
}

function SectionHead({ title, action, onAction }: { title: string; action: string; onAction: () => void }) {
  const { c } = useTheme()
  return (
    <View style={styles.head}>
      <Text accessibilityRole="header" style={[type.title, styles.flex, { color: c.textPrimary }]}>
        {title}
      </Text>
      <Pressable accessibilityRole="button" hitSlop={10} onPress={onAction}>
        <Text style={[type.callout, { color: c.emberText }]}>{action}</Text>
      </Pressable>
    </View>
  )
}

/** Livro de papel em leitura (Figma F01): atalho para começar uma sessão. */
function PaperCard({ book, primary }: { book: PaperBook; primary: boolean }) {
  const { c } = useTheme()
  const { t } = useI18n()
  const pct = Math.round(progressOf(book) * 100)
  return (
    <View style={[styles.card, { backgroundColor: c.card, borderColor: c.lineSoft }]}>
      <View style={styles.continueRow}>
        <BookCover title={book.title} author={book.author} seed={book.id} color={book.coverColor} imageUri={book.coverUri} width={72} />
        <View style={styles.info}>
          <PaperTag />
          <Text style={[type.headline, { color: c.textPrimary }]} numberOfLines={2}>
            {book.title}
          </Text>
          <Text style={[type.caption, { color: c.textSecondary }]}>
            {book.pageCount ? t('paper.pageOf', { page: book.currentPage ?? 0, total: book.pageCount, pct }) : t('paper.status.reading')}
          </Text>
          {book.pageCount ? <ProgressBar value={progressOf(book)} label={t('home.percentRead', { pct })} style={styles.progress} /> : null}
        </View>
      </View>
      <Button variant={primary ? 'primary' : 'secondary'} label={t('paper.start')} onPress={() => router.push({ pathname: '/paper/[id]', params: { id: book.id } })} />
    </View>
  )
}

function ShelfItem({ book, onPress }: { book: Book; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={book.title} onPress={onPress}>
      <BookCover title={book.title} author={book.author} seed={book.id} width={104} />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { borderWidth: 1, borderRadius: radius.sm, padding: 16, gap: 14 },
  continueRow: { flexDirection: 'row', gap: 14 },
  info: { flex: 1, gap: 4 },
  progress: { marginTop: 6 },
  section: { gap: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  shelf: { gap: 12, paddingBottom: 6 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  columns: { flexDirection: 'row', gap: 24, alignItems: 'flex-start' },
  mainCol: { width: 460, maxWidth: '50%', gap: 16 },
  sideCol: { flex: 1, gap: 20 },
})
