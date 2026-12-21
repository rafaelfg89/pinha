import { useState } from 'react'
import { Bookmark, Check, ChevronLeft, Ellipsis, NotebookPen, Pencil, RotateCcw, Trash2 } from 'lucide-react'
import { FREE_PLAN, POMODORO_PRESETS, type TimerPlan } from '@shared/timer'
import { useApp } from '../app-context'
import { Progress } from '../components/BookCover'
import { useDialog } from '../components/Dialog'
import { PaperBookForm } from '../components/PaperBookForm'
import { PaperCover, PaperTag, StarRating } from '../components/paper'
import { PrimaryButton } from '../components/PrimaryButton'
import { duration, plural, relativeTime } from '../lib/format'
import { getActiveSessionNow } from '../lib/session'
import { invalidate, useQuery } from '../lib/store'
import { useI18n } from '../i18n'
import emptyArt from '../assets/illustrations/person-lantern.webp'

type Mode = 'free' | '25-5' | '50-10'
const BLOCK_OPTIONS = [2, 3, 4, 6]

export function paperProgress(b: { currentPage: number | null; pageCount: number | null; status: string }): number {
  if (b.status === 'done') return 1
  if (!b.pageCount || !b.currentPage) return 0
  return Math.max(0, Math.min(1, b.currentPage / b.pageCount))
}

/** Livro de papel (Figma › F03, em duas colunas no desktop). */
export function PaperBookPage({ id }: { id: string }): React.ReactNode {
  const { t } = useI18n()
  const { go, toast } = useApp()
  const dialog = useDialog()
  const { data: book, loading } = useQuery('paper', () => window.folio.paper.get(id), [id])
  const { data: notes } = useQuery('paper', () => window.folio.paper.notes(id), [id])
  const { data: sessions } = useQuery('paper', () => window.folio.paper.sessions(id, 4), [id])
  const { data: pph } = useQuery('paper', () => window.folio.paper.pagesPerHour(id), [id])
  const [mode, setMode] = useState<Mode>('25-5')
  const [blocks, setBlocks] = useState(4)
  const [starting, setStarting] = useState(false)
  const [editing, setEditing] = useState(false)

  if (!book) {
    if (loading) return <div className="screen" />
    return (
      <div className="screen">
        <div className="card empty" style={{ flex: 1 }}>
          <img className="art" src={emptyArt} alt="" width={200} height={200} />
          <h1 className="t-h2">{t('paper.missing')}</h1>
          <p className="t-body">{t('paper.missingText')}</p>
          <button className="btn btn-secondary" onClick={() => go({ name: 'library' })}>
            {t('reader.backToLibrary')}
          </button>
        </div>
      </div>
    )
  }

  const pct = Math.round(paperProgress(book) * 100)
  const done = book.status === 'done'

  const plan = (): TimerPlan => {
    if (mode === 'free') return FREE_PLAN
    const p = POMODORO_PRESETS.find((x) => x.id === mode)!
    return { mode: 'pomodoro', readMinutes: p.readMinutes, restMinutes: p.restMinutes, blocks }
  }

  const start = async (): Promise<void> => {
    const active = getActiveSessionNow()
    if (active && active.bookId !== book.id && active.endedAt === null) {
      // Figma AV3: já existe uma sessão ligada.
      const open = await dialog.confirm({
        title: t('session.busy.title'),
        message: t('session.busy.text'),
        confirm: t('session.busy.open'),
        cancel: t('session.busy.stay')
      })
      if (open) go({ name: 'session', bookId: active.bookId })
      return
    }
    setStarting(true)
    try {
      await window.folio.session.start(book.id, plan(), true)
      go({ name: 'session', bookId: book.id })
    } finally {
      setStarting(false)
    }
  }

  const setStatus = async (s: 'reading' | 'want' | 'done'): Promise<void> => {
    await window.folio.paper.setStatus(book.id, s)
    invalidate('paper', 'stats')
  }

  const remove = async (): Promise<void> => {
    const ok = await dialog.confirm({
      kind: 'destructive',
      title: t('paper.removeDialog.title', { title: book.title }),
      message: t('paper.removeDialog.body'),
      confirm: t('paper.removeDialog.confirm'),
      cancel: t('paper.removeDialog.cancel')
    })
    if (!ok) return
    await window.folio.paper.remove(book.id)
    invalidate('paper', 'stats')
    go({ name: 'library' })
    toast({
      message: t('paper.removed', { title: book.title }),
      action: {
        label: t('paper.undo'),
        onClick: async () => {
          await window.folio.paper.restore(book.id)
          invalidate('paper', 'stats')
        }
      }
    })
  }

  // Lista de opções da marca (Figma › AV4).
  const options = async (): Promise<void> => {
    const choice = await dialog.options({
      title: book.title,
      subtitle: [book.author, t('paper.tag')].filter(Boolean).join(' · '),
      options: [
        { id: 'edit', label: t('paper.edit.title'), icon: Pencil },
        done ? { id: 'again', label: t('paper.readAgain'), icon: RotateCcw } : { id: 'done', label: t('paper.markDone'), icon: Check },
        ...(book.status !== 'want' && !done ? [{ id: 'want', label: t('paper.moveToWant'), icon: Bookmark }] : []),
        { id: 'remove', label: t('paper.removeDialog.confirm'), icon: Trash2, destructive: true }
      ]
    })
    if (choice === 'edit') setEditing(true)
    if (choice === 'again') await setStatus('reading')
    if (choice === 'done') await setStatus('done')
    if (choice === 'want') await setStatus('want')
    if (choice === 'remove') await remove()
  }

  const numbers: [string, string][] = [
    [duration(book.readSeconds), t('paper.stat.time')],
    [String(book.sessions), t('paper.stat.sessions', { count: book.sessions })],
    [pph ? String(pph) : '–', t('paper.stat.pph')]
  ]

  return (
    <div className="screen paper-page">
      <div className="row" style={{ gap: 4 }}>
        <button className="icon-btn" aria-label={t('reader.backToLibrary')} title={t('reader.backToLibrary')} onClick={() => go({ name: 'library' })}>
          <ChevronLeft />
        </button>
        <div className="spacer" />
        <button className="icon-btn" aria-label={t('paper.notes')} title={t('paper.notes')} onClick={() => go({ name: 'paperNotes', id: book.id })}>
          <NotebookPen />
        </button>
        <button className="icon-btn" aria-label={t('paper.options')} title={t('paper.options')} onClick={() => void options()}>
          <Ellipsis />
        </button>
      </div>

      <div className="paper-grid">
        <div className="col" style={{ gap: 24, minWidth: 0 }}>
          <section className="paper-hero">
            <PaperCover book={book} width={150} height={216} />
            <div className="col" style={{ gap: 8, flex: 1, minWidth: 0 }}>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <PaperTag />
                {book.genre && <span className="tag">{t(`genre.${book.genre}`)}</span>}
              </div>
              <h1 className="t-h1">{book.title}</h1>
              {book.author && <p className="t-body c-secondary">{book.author}</p>}
              <Progress value={paperProgress(book)} width="min(340px, 100%)" label={t('home.progressLabel')} />
              <p className="t-caption c-secondary">
                {done
                  ? t('paper.finishedOn', { when: relativeTime(book.finishedAt) })
                  : book.pageCount
                    ? t('paper.pageOf', { page: book.currentPage ?? 0, total: book.pageCount, pct })
                    : book.currentPage
                      ? t('paper.pageOnly', { page: book.currentPage })
                      : t('paper.notStarted')}
              </p>
            </div>
          </section>

          <div className="paper-numbers">
            {numbers.map(([v, l]) => (
              <div key={l} className="card number">
                <span className="t-h2">{v}</span>
                <span className="t-caption c-secondary">{l}</span>
              </div>
            ))}
          </div>

          <section className="col" style={{ gap: 12 }}>
            <div className="section-head">
              <h2 className="t-h2">{t('paper.notes')}</h2>
              <button className="link" onClick={() => go({ name: 'paperNotes', id: book.id })}>
                {notes?.length ? t('paper.notesAll', { count: notes.length }) : t('paper.noteAdd')}
              </button>
            </div>
            {notes?.slice(0, 2).map((n) => (
              <div key={n.id} className="card note-card">
                <p className="t-body">{n.text}</p>
                <p className="t-caption c-secondary">
                  {[n.page ? t('paper.notePage', { page: n.page }) : null, relativeTime(n.createdAt)].filter(Boolean).join(' · ')}
                </p>
              </div>
            ))}
            {notes && !notes.length && <p className="t-body c-secondary">{t('paper.notesEmpty')}</p>}
          </section>
        </div>

        <div className="col" style={{ gap: 24, minWidth: 0 }}>
          {done ? (
            <section className="card col" style={{ gap: 10 }}>
              <p className="t-hand c-ember">{t('paper.doneHand')}</p>
              <p className="t-body">{t('paper.rate')}</p>
              <StarRating
                value={book.rating}
                onChange={async (v) => {
                  await window.folio.paper.update(book.id, { rating: v })
                  invalidate('paper')
                }}
              />
            </section>
          ) : (
            <section className="card col" style={{ gap: 14 }} aria-labelledby="paper-mode-q">
              <h2 id="paper-mode-q" className="t-h3">
                {t('paper.modeQuestion')}
              </h2>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }} role="radiogroup" aria-labelledby="paper-mode-q">
                {(
                  [
                    ['free', t('paper.mode.free')],
                    ['25-5', t('paper.mode.pomodoro', { read: 25, rest: 5 })],
                    ['50-10', t('paper.mode.short', { read: 50, rest: 10 })]
                  ] as const
                ).map(([m, label]) => (
                  <button key={m} type="button" role="radio" aria-checked={mode === m} className={`chip ${mode === m ? 'on' : ''}`} onClick={() => setMode(m)}>
                    {label}
                  </button>
                ))}
              </div>
              {mode !== 'free' && (
                <div className="row" style={{ gap: 8, flexWrap: 'wrap' }} role="radiogroup" aria-labelledby="paper-blocks-l">
                  <span id="paper-blocks-l" className="t-label c-secondary">
                    {t('paper.blocks')}
                  </span>
                  {BLOCK_OPTIONS.map((n) => (
                    <button key={n} type="button" role="radio" aria-checked={blocks === n} className={`chip ${blocks === n ? 'on' : ''}`} onClick={() => setBlocks(n)}>
                      {n}
                    </button>
                  ))}
                </div>
              )}
              <p className="t-caption c-secondary">{mode === 'free' ? t('paper.modeHint.free') : t('paper.modeHint.pomodoro')}</p>
              <PrimaryButton wide disabled={starting} onClick={() => void start()}>
                {t('paper.start')}
              </PrimaryButton>
            </section>
          )}

          {!!sessions?.length && (
            <section className="col" style={{ gap: 8 }}>
              <h2 className="t-h2">{t('paper.sessions')}</h2>
              <ul className="session-list">
                {sessions.map((s) => (
                  <li key={s.id}>
                    <span className="t-body">{duration(s.readSeconds)}</span>
                    <span className="t-caption c-secondary">
                      {[
                        s.endPage !== null && s.startPage !== null && s.endPage > s.startPage ? plural(s.endPage - s.startPage, 'paper.sessionPages') : null,
                        relativeTime(s.endedAt)
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {!done && (
            <button className="link" style={{ alignSelf: 'flex-start' }} onClick={() => void setStatus('done')}>
              {t('paper.markDone')}
            </button>
          )}
        </div>
      </div>

      {editing && (
        <PaperBookForm
          book={book}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false)
            invalidate('paper')
          }}
        />
      )}
    </div>
  )
}
