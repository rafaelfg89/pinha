import { router, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { Text } from 'react-native'
import { Button } from '@/components/Button'
import { BookRow, chaptersOf, ScheduleEditor, UpcomingEditor, useSchedule } from '@/components/clubSetup'
import { Field } from '@/components/clubs'
import { useDialog } from '@/components/Dialog'
import { SetupLabel, SetupScreen } from '@/components/SetupScreen'
import { useToast } from '@/components/Toast'
import { useRemote } from '@/components/useRemote'
import { clubErrorKey, getClub, setUpcomingBooks, startNextBook, type BookChoice } from '@/data/clubs'
import { intlLocale, useI18n } from '@/i18n'
import { type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

// Figma "Clubes de leitura" › K25 Livros do clube: o atual, a fila dos próximos e
// os já lidos. "Começar o próximo" pede o cronograma do primeiro da fila; o atual
// vai para a estante e as conversas dele ficam. Só quem criou o clube chega aqui.
export default function ClubBooksScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { t, locale } = useI18n()
  const { c } = useTheme()
  const toast = useToast()
  const dialog = useDialog()
  const club = useRemote(() => getClub(id), id)
  const [queue, setQueue] = useState<BookChoice[] | null>(null)
  const [starting, setStarting] = useState(false)
  const [chapters, setChapters] = useState('')
  const [chaptersError, setChaptersError] = useState(false)
  const [saving, setSaving] = useState(false)
  const total = chaptersOf(chapters)
  const schedule = useSchedule(total)

  const d = club.data
  const upcoming = queue ?? d?.upcoming ?? []
  const nextBook = upcoming[0] ?? null
  const fmtDay = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(intlLocale(locale), { day: 'numeric', month: 'long' })

  // A fila se salva a cada mudança: sobe, desce, tira ou acrescenta.
  const saveQueue = async (books: BookChoice[]) => {
    const before = upcoming
    setQueue(books)
    try {
      await setUpcomingBooks(id, books.map(b => ({ title: b.title, author: b.author ?? null, isbn: b.isbn ?? null, coverUrl: b.coverUrl ?? null })))
    } catch (e) {
      setQueue(before)
      toast({ message: t(clubErrorKey(e)) })
    }
  }

  const start = async () => {
    if (!nextBook) return
    if (total < 1 || total > 500) return setChaptersError(true)
    const ok = await dialog.confirm({ title: t('clubs.books.startTitle', { title: nextBook.title }), message: t('clubs.books.startText'), confirm: t('clubs.books.startConfirm') })
    if (!ok) return
    setSaving(true)
    try {
      await startNextBook(id, total, schedule.plan)
      toast({ message: t('clubs.books.started', { title: nextBook.title }) })
      router.back()
    } catch (e) {
      toast({ message: t(clubErrorKey(e)) })
    } finally {
      setSaving(false)
    }
  }

  if (starting && nextBook) {
    return (
      <SetupScreen
        title={t('clubs.new.scheduleFor', { title: nextBook.title })}
        footer={<Button label={saving ? t('common.loading') : t('clubs.books.startConfirm')} disabled={saving} onPress={() => void start()} />}
      >
        <Field
          label={t('clubs.new.chapters')}
          value={chapters}
          onChangeText={v => {
            setChapters(v.replace(/\D/g, '').slice(0, 3))
            setChaptersError(false)
          }}
          keyboardType="number-pad"
          placeholder="24"
          error={chaptersError ? t('clubs.new.chaptersError') : null}
          note={t('clubs.new.chaptersNote')}
        />
        {total > 0 ? <ScheduleEditor total={total} schedule={schedule} /> : null}
        <Button label={t('common.notNow')} variant="ghost" arrow={false} onPress={() => setStarting(false)} />
      </SetupScreen>
    )
  }

  const book = d?.book
  const current = book?.stages.find(s => s.current) ?? null
  return (
    <SetupScreen
      title={t('clubs.books.title')}
      loading={club.loading && !d}
      error={!d ? club.error : null}
      footer={nextBook ? <Button label={t('clubs.books.start')} variant="secondary" onPress={() => setStarting(true)} /> : null}
    >
      {book ? (
        <>
          <SetupLabel>{t('clubs.books.now')}</SetupLabel>
          <BookRow
            book={book}
            seed={book.id}
            detail={current ? t('clubs.books.nowDetail', { n: current.position, total: book.stages.length, due: fmtDay(current.dueOn) }) : book.author}
          />
        </>
      ) : null}
      <SetupLabel>{t('clubs.books.next')}</SetupLabel>
      {upcoming.length === 0 ? <Text style={[type.caption, { color: c.textSecondary }]}>{t('clubs.books.nextEmpty')}</Text> : null}
      <UpcomingEditor books={upcoming} onChange={books => void saveQueue(books)} />
      {d && d.shelf.length ? (
        <>
          <SetupLabel>{t('clubs.books.shelf')}</SetupLabel>
          {d.shelf.map(b => (
            <BookRow key={b.id} book={b} seed={b.id} />
          ))}
        </>
      ) : null}
    </SetupScreen>
  )
}
