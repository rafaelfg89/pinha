import { router, useLocalSearchParams } from 'expo-router'
import { Bookmark, Camera, Check, ChevronLeft, ImageOff, Images, MoreHorizontal, NotebookPen, RotateCcw, Trash2 } from 'lucide-react-native'
import { useState } from 'react'
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { BookCover } from '@/components/BookCover'
import { Button } from '@/components/Button'
import { useDialog } from '@/components/Dialog'
import { deleteCover, pickCover } from '@/data/coverImage'
import { IconButton } from '@/components/IconButton'
import { PaperTag, StarRating } from '@/components/reading'
import { StateView } from '@/components/StateView'
import { useToast } from '@/components/Toast'
import { Card, Chip, ProgressBar } from '@/components/ui'
import { useLive } from '@/data/live'
import { getPaperBook, hidePaperBook, listNotes, listSessions, pagesPerHour, progressOf, setPaperStatus, updatePaperBook } from '@/data/paperBooks'
import { useI18n } from '@/i18n'
import { duration, relativeTime } from '@/lib/format'
import { getActiveSession, startSession } from '@/reading/session'
import { FREE_PLAN, POMODORO_PRESETS, type TimerPlan } from '@/reading/timer'
import { READABLE_WIDTH, useWindowLayout } from '@/theme/layout'
import { type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

type Mode = 'free' | '25-5' | '50-10'
const BLOCK_OPTIONS = [2, 3, 4, 6]

// Figma "Leitura física e cronômetro" › F03 · Livro de papel (detalhe).
export default function PaperBookScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { t, locale } = useI18n()
  const { c } = useTheme()
  const toast = useToast()
  const dialog = useDialog()
  const { gutter, twoPane } = useWindowLayout()
  const book = useLive('paper', () => getPaperBook(id), id)
  const notes = useLive('paper', () => listNotes(id), id)
  const sessions = useLive('paper', () => listSessions(id, 3), id)
  const pph = useLive('paper', () => pagesPerHour(id), id)
  const [mode, setMode] = useState<Mode>('25-5')
  const [blocks, setBlocks] = useState(4)
  const [starting, setStarting] = useState(false)

  if (!book)
    return (
      <StateView art="readerMissingBook" title={t('paper.missing')} text={t('paper.missingText')}>
        <Button label={t('common.back')} onPress={() => router.back()} />
      </StateView>
    )

  const pct = Math.round(progressOf(book) * 100)
  const done = book.status === 'done'

  const plan = (): TimerPlan => {
    if (mode === 'free') return FREE_PLAN
    const p = POMODORO_PRESETS.find(x => x.id === mode)!
    return { mode: 'pomodoro', readMinutes: p.readMinutes, restMinutes: p.restMinutes, blocks }
  }

  const start = async () => {
    const active = getActiveSession()
    if (active && active.bookId !== book.id && active.endedAt === null) {
      // Figma AV3: já existe uma sessão ligada.
      const go = await dialog.confirm({ title: t('session.busy.title'), message: t('session.busy.text'), confirm: t('session.busy.open'), cancel: t('session.busy.stay') })
      if (go) router.push({ pathname: '/session/[bookId]', params: { bookId: active.bookId } })
      return
    }
    setStarting(true)
    try {
      await startSession(book.id, plan(), t, { sound: true })
      router.push({ pathname: '/session/[bookId]', params: { bookId: book.id } })
    } finally {
      setStarting(false)
    }
  }

  // Folha de opções da marca (Figma AV4).
  const options = async () => {
    const choice = await dialog.options({
      title: book.title,
      subtitle: [book.author, t('paper.tag')].filter(Boolean).join(' · '),
      options: [
        done ? { id: 'again', label: t('paper.readAgain'), icon: RotateCcw } : { id: 'done', label: t('paper.markDone'), icon: Check },
        ...(book.status !== 'want' && !done ? [{ id: 'want', label: t('paper.moveToWant'), icon: Bookmark }] : []),
        { id: 'camera', label: t('cover.camera'), icon: Camera },
        { id: 'library', label: t('cover.library'), icon: Images },
        ...(book.coverUri ? [{ id: 'noPhoto', label: t('cover.remove'), icon: ImageOff }] : []),
        { id: 'remove', label: t('library.removeConfirm'), icon: Trash2, destructive: true },
      ],
    })
    if (choice === 'again') setPaperStatus(book.id, 'reading')
    if (choice === 'done') setPaperStatus(book.id, 'done')
    if (choice === 'want') setPaperStatus(book.id, 'want')
    if (choice === 'noPhoto') {
      deleteCover(book.coverUri)
      updatePaperBook(book.id, { coverUri: null })
    }
    if (choice === 'camera' || choice === 'library') {
      const r = await pickCover(choice)
      // Depois da recusa o sistema não pergunta de novo: o caminho é abrir os ajustes.
      if (r.status === 'denied' && (await dialog.confirm({ title: t('cover.deniedTitle'), message: t('cover.deniedCamera'), confirm: t('cover.openSettings'), icon: Camera }))) await Linking.openSettings()
      if (r.status === 'ok') {
        deleteCover(book.coverUri)
        updatePaperBook(book.id, { coverUri: r.uri })
      }
    }
    if (choice === 'remove') {
      const undo = hidePaperBook(book.id)
      router.back()
      toast({ message: t('library.removed', { title: book.title }), action: { label: t('common.undo'), onPress: undo } })
    }
  }

  const header = (
    <View style={styles.hero}>
      <BookCover title={book.title} author={book.author} seed={book.id} color={book.coverColor} imageUri={book.coverUri} width={twoPane ? 132 : 104} />
      <View style={styles.heroText}>
        <PaperTag />
        <Text accessibilityRole="header" style={[type.title, { color: c.textPrimary }]}>
          {book.title}
        </Text>
        {book.author ? <Text style={[type.callout, { color: c.textSecondary }]}>{book.author}</Text> : null}
        {book.genre ? <Text style={[type.caption, { color: c.textSecondary }]}>{t(`genre.${book.genre}`)}</Text> : null}
        <ProgressBar value={progressOf(book)} label={t('home.percentRead', { pct })} style={styles.progress} />
        <Text style={[type.caption, { color: c.textSecondary }]}>
          {done
            ? t('paper.finishedOn', { when: relativeTime(t, locale, book.finishedAt) })
            : book.pageCount
              ? t('paper.pageOf', { page: book.currentPage ?? 0, total: book.pageCount, pct })
              : book.currentPage
                ? t('paper.pageOnly', { page: book.currentPage })
                : t('paper.notStarted')}
        </Text>
      </View>
    </View>
  )

  const numbers = (
    <View style={styles.numbers}>
      {[
        [duration(t, book.readSeconds), t('paper.stat.time')],
        [String(book.sessions), t('paper.stat.sessions', { count: book.sessions })],
        [pph ? String(pph) : '–', t('paper.stat.pph')],
      ].map(([v, l]) => (
        <Card key={l} style={styles.number}>
          <Text style={[type.title, { color: c.textPrimary }]}>{v}</Text>
          <Text style={[type.caption, { color: c.textSecondary }]}>{l}</Text>
        </Card>
      ))}
    </View>
  )

  const timer = done ? (
    <Card>
      <Text style={[type.handSmall, { color: c.emberText }]}>{t('paper.doneHand')}</Text>
      <Text style={[type.callout, { color: c.textPrimary }]}>{t('paper.rate')}</Text>
      <StarRating value={book.rating} onChange={v => updatePaperBook(book.id, { rating: v })} />
    </Card>
  ) : (
    <View style={styles.block}>
      <Text style={[type.callout, { color: c.textPrimary }]}>{t('paper.modeQuestion')}</Text>
      <View style={styles.chips}>
        <Chip label={t('paper.mode.free')} selected={mode === 'free'} onPress={() => setMode('free')} />
        <Chip label={t('paper.mode.pomodoro', { read: 25, rest: 5 })} selected={mode === '25-5'} onPress={() => setMode('25-5')} />
        <Chip label={t('paper.mode.short', { read: 50, rest: 10 })} selected={mode === '50-10'} onPress={() => setMode('50-10')} />
      </View>
      {mode !== 'free' ? (
        <View style={styles.chips}>
          <Text style={[type.caption, styles.blocksLabel, { color: c.textSecondary }]}>{t('paper.blocks')}</Text>
          {BLOCK_OPTIONS.map(n => (
            <Chip key={n} label={String(n)} selected={blocks === n} onPress={() => setBlocks(n)} />
          ))}
        </View>
      ) : null}
      <Button label={starting ? t('common.loading') : t('paper.start')} onPress={start} disabled={starting} />
    </View>
  )

  const notesBlock = (
    <View style={styles.block}>
      <View style={styles.rowHead}>
        <Text accessibilityRole="header" style={[type.headline, styles.flex, { color: c.textPrimary }]}>
          {t('paper.notes')}
        </Text>
        <Button variant="ghost" arrow={false} label={notes.length ? t('paper.notesAll', { count: notes.length }) : t('paper.noteAdd')} onPress={() => router.push({ pathname: '/paper/notes/[id]', params: { id: book.id } })} />
      </View>
      {notes.slice(0, 2).map(n => (
        <Card key={n.id}>
          <Text style={[type.body, { color: c.textPrimary }]}>{n.text}</Text>
          <Text style={[type.caption, { color: c.textSecondary }]}>
            {[n.page ? t('paper.notePage', { page: n.page }) : null, relativeTime(t, locale, n.createdAt)].filter(Boolean).join(' · ')}
          </Text>
        </Card>
      ))}
      {!notes.length ? <Text style={[type.body, { color: c.textSecondary }]}>{t('paper.notesEmpty')}</Text> : null}
    </View>
  )

  const history = sessions.length ? (
    <View style={styles.block}>
      <Text accessibilityRole="header" style={[type.headline, { color: c.textPrimary }]}>
        {t('paper.sessions')}
      </Text>
      {sessions.map(s => (
        <View key={s.id} style={[styles.session, { borderColor: c.lineSoft }]}>
          <Text style={[type.body, styles.flex, { color: c.textPrimary }]}>{duration(t, s.readSeconds)}</Text>
          <Text style={[type.caption, { color: c.textSecondary }]}>
            {[s.endPage !== null && s.startPage !== null && s.endPage > s.startPage ? t('paper.sessionPages', { count: s.endPage - s.startPage }) : null, relativeTime(t, locale, s.endedAt)]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </View>
      ))}
    </View>
  ) : null

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.root, { backgroundColor: c.paper }]}>
      <View style={[styles.bar, { paddingHorizontal: gutter - 8 }]}>
        <IconButton accessibilityLabel={t('common.back')} icon={<ChevronLeft size={26} color={c.textPrimary} />} onPress={() => router.back()} />
        <View style={styles.flex} />
        <IconButton
          accessibilityLabel={t('paper.notes')}
          icon={<NotebookPen size={22} color={c.textPrimary} />}
          onPress={() => router.push({ pathname: '/paper/notes/[id]', params: { id: book.id } })}
        />
        <IconButton accessibilityLabel={t('paper.options')} icon={<MoreHorizontal size={22} color={c.textPrimary} />} onPress={() => void options()} />
      </View>
      <ScrollView contentContainerStyle={[styles.content, { paddingHorizontal: gutter }]}>
        {header}
        {numbers}
        {timer}
        {notesBlock}
        {history}
        {!done ? <Button variant="ghost" arrow={false} label={t('paper.markDone')} onPress={() => setPaperStatus(book.id, 'done')} /> : null}
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center' },
  content: { gap: 20, paddingBottom: 48, width: '100%', maxWidth: READABLE_WIDTH, alignSelf: 'center' },
  hero: { flexDirection: 'row', gap: 16 },
  heroText: { flex: 1, gap: 6 },
  progress: { marginTop: 6 },
  numbers: { flexDirection: 'row', gap: 8 },
  number: { flex: 1, padding: 12, gap: 2 },
  block: { gap: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  blocksLabel: { marginRight: 4 },
  rowHead: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
  session: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, borderBottomWidth: 1 },
})
