import { useEffect, useId, useRef, useState } from 'react'
import { Bell, BellOff, BookOpen, ChevronLeft, Coffee, NotebookPen, Pause, Play, Square, X } from 'lucide-react'
import { clock } from '@shared/timer'
import { useApp } from '../app-context'
import { Modal, useDialog } from '../components/Dialog'
import { PageStepper, TimerRing } from '../components/paper'
import { PrimaryButton } from '../components/PrimaryButton'
import { duration, plural } from '../lib/format'
import { useActiveSession } from '../lib/session'
import { invalidate, useQuery } from '../lib/store'
import { useI18n } from '../i18n'

/** Sessão de leitura no papel (Figma › F04 leitura, F05 descanso, F06 fim), adaptada ao desktop. */
export function SessionPage({ bookId }: { bookId: string }): React.ReactNode {
  const { t } = useI18n()
  const { go } = useApp()
  const dialog = useDialog()
  const { session, snap, ready } = useActiveSession()
  const { data: book } = useQuery('paper', () => window.folio.paper.get(bookId), [bookId])
  const { data: today } = useQuery('stats', () => window.folio.paper.readSecondsToday())
  const [noteOpen, setNoteOpen] = useState(false)
  const liveRef = useRef<HTMLParagraphElement>(null)

  // Troca de fase com a tela aberta: avisa o leitor de tela.
  const lastPhase = useRef<string | null>(null)
  useEffect(() => {
    if (!snap || !session || session.endedAt) return
    const key = `${snap.phase}-${snap.block}`
    if (lastPhase.current && lastPhase.current !== key && liveRef.current) {
      liveRef.current.textContent =
        snap.phase === 'rest' ? t('session.alert.rest_start') : snap.phase === 'done' ? t('session.alert.session_done') : t('session.alert.reading_start')
    }
    lastPhase.current = key
  }, [snap, session, t])

  const active = !!session && session.bookId === bookId && session.endedAt === null
  // Espaço pausa e continua (fora de campos de texto).
  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent): void => {
      const tag = (e.target as HTMLElement)?.tagName
      if (e.key !== ' ' || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON') return
      e.preventDefault()
      void (session!.clock.pausedAt ? window.folio.session.resume() : window.folio.session.pause())
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, session])

  if (!ready || (!book && session?.bookId === bookId)) return <div className="screen" />
  if (!session || session.bookId !== bookId || !book) {
    return (
      <div className="screen">
        <div className="card empty" style={{ flex: 1 }}>
          <h1 className="t-h2">{t('session.none')}</h1>
          <button className="btn btn-secondary" onClick={() => go(book ? { name: 'paper', id: book.id } : { name: 'library' })}>
            {t('reader.backToLibrary')}
          </button>
        </div>
      </div>
    )
  }

  if (session.endedAt !== null) return <SessionEnd bookId={bookId} />

  const s = snap!
  const pomodoro = session.plan.mode === 'pomodoro'
  const rest = pomodoro && s.phase === 'rest'
  const big = pomodoro ? clock(s.phaseRemaining ?? 0) : clock(s.readSeconds)
  const ringProgress = pomodoro ? 1 - (s.phaseRemaining ?? 0) / Math.max(1, s.phaseLength ?? 1) : (s.readSeconds % 3600) / 3600
  const phaseLabel = !pomodoro
    ? t('session.live.free')
    : rest
      ? t('session.live.rest', { min: session.plan.restMinutes })
      : t('session.live.reading', { block: s.block, blocks: s.blocks })
  const caption = s.paused ? t('session.paused') : !pomodoro ? t('session.live.readingNow') : rest ? t('session.live.untilReading') : t('session.live.untilRest')

  // Figma AV1.
  const confirmStop = async (): Promise<void> => {
    const ok = await dialog.confirm({
      title: t('session.stopTitle'),
      message: t('session.stopText'),
      confirm: t('session.stopConfirm'),
      cancel: t('session.keepReading')
    })
    if (ok) await window.folio.session.stop()
  }

  return (
    <div className={`session-screen ${rest ? 'rest' : ''}`}>
      <div className="session-top">
        <button className="icon-btn" aria-label={t('session.minimize')} title={t('session.minimize')} onClick={() => go({ name: 'paper', id: book.id })}>
          <ChevronLeft />
        </button>
        <div className="col" style={{ flex: 1, minWidth: 0 }}>
          <h1 className="t-h3 ellipsis">{book.title}</h1>
          <p className="t-caption session-sub">{rest ? t('session.restSub') : [book.author, t('paper.tag')].filter(Boolean).join(' · ')}</p>
        </div>
        <button
          className="icon-btn"
          aria-pressed={session.sound}
          aria-label={session.sound ? t('session.soundOn') : t('session.soundOff')}
          title={session.sound ? t('session.soundOn') : t('session.soundOff')}
          onClick={() => void window.folio.session.setSound(!session.sound)}
        >
          {session.sound ? <Bell /> : <BellOff />}
        </button>
      </div>

      <div className="session-body">
        <span className="phase-pill">
          {rest ? <Coffee aria-hidden /> : <BookOpen aria-hidden />}
          {phaseLabel}
        </span>

        <div className="ring-wrap" role="timer" aria-label={`${phaseLabel}. ${big} ${caption}`}>
          <TimerRing size={300} progress={ringProgress} />
          <div className="ring-text" aria-hidden>
            <span className="ring-time">{big}</span>
            <span className="t-caption">{caption}</span>
          </div>
        </div>
        <p ref={liveRef} className="sr-only" aria-live="assertive" />

        {pomodoro && (
          <div className="block-dots" role="img" aria-label={t('session.blocksA11y', { done: s.blocksDone, blocks: s.blocks })}>
            {Array.from({ length: s.blocks }, (_, i) => (
              <span key={i} className={`dot ${i === s.block - 1 && !rest ? 'now' : i < s.blocksDone ? 'past' : ''}`} />
            ))}
          </div>
        )}

        <p className="t-hand session-cheer">
          {rest ? t('session.restHand') : t('session.todayHand', { time: duration((today ?? 0) + s.readSeconds) })}
        </p>

        {rest ? (
          <div className="session-rest-actions">
            <button className="btn btn-paper btn-wide" onClick={() => void window.folio.session.skipRest()}>
              <Play /> {t('session.backToReading')}
            </button>
            <button className="btn btn-text" onClick={() => void confirmStop()}>
              {t('session.stopSession')}
            </button>
          </div>
        ) : (
          <div className="session-controls">
            <ControlButton label={t('session.note')} onClick={() => setNoteOpen(true)}>
              <NotebookPen />
            </ControlButton>
            <ControlButton big label={s.paused ? t('session.resume') : t('session.pause')} onClick={() => void (s.paused ? window.folio.session.resume() : window.folio.session.pause())}>
              {s.paused ? <Play /> : <Pause />}
            </ControlButton>
            <ControlButton label={t('session.stop')} onClick={() => void confirmStop()}>
              <Square />
            </ControlButton>
          </div>
        )}

        {pomodoro && !rest && (
          <div className="card session-next">
            <Coffee aria-hidden />
            <div className="col" style={{ flex: 1 }}>
              <span className="t-body-strong">{s.block >= s.blocks ? t('session.nextDone') : t('session.nextRest', { min: session.plan.restMinutes })}</span>
              <span className="t-caption c-secondary">{session.sound ? t('session.nextHint') : t('session.nextHintSilent')}</span>
            </div>
          </div>
        )}
        <p className="t-caption session-keys">{t('session.keysHint')}</p>
      </div>

      {noteOpen && <NoteDialog bookId={book.id} page={book.currentPage} onClose={() => setNoteOpen(false)} />}
    </div>
  )
}

function ControlButton({ label, onClick, children, big }: { label: string; onClick: () => void; children: React.ReactNode; big?: boolean }): React.ReactNode {
  return (
    <div className="control">
      <button type="button" className={`control-btn ${big ? 'big' : ''}`} aria-label={label} title={label} onClick={onClick}>
        {children}
      </button>
      <span className="t-caption" aria-hidden>
        {label}
      </span>
    </div>
  )
}

/** Nova nota durante a sessão (cartão central da marca). */
export function NoteDialog({ bookId, page, onClose }: { bookId: string; page: number | null; onClose: () => void }): React.ReactNode {
  const { t } = useI18n()
  const { toast } = useApp()
  const titleId = useId()
  const pageId = useId()
  const textRef = useRef<HTMLTextAreaElement>(null)
  const [text, setText] = useState('')
  const [notePage, setNotePage] = useState<string>(page ? String(page) : '')
  const save = async (): Promise<void> => {
    if (!text.trim()) return
    const n = parseInt(notePage, 10)
    await window.folio.paper.addNote(bookId, text, Number.isFinite(n) ? n : null)
    invalidate('paper')
    toast({ message: t('notes.saved') })
    onClose()
  }
  return (
    <Modal className="note-dialog" labelledBy={titleId} onClose={onClose} initialFocus={textRef}>
      <div className="row">
        <h2 id={titleId} className="t-h2" style={{ flex: 1 }}>
          {t('session.noteTitle')}
        </h2>
        <button type="button" className="icon-btn" aria-label={t('dialog.cancel')} onClick={onClose}>
          <X />
        </button>
      </div>
      <textarea
        ref={textRef}
        className="text-input note-input"
        aria-labelledby={titleId}
        placeholder={t('session.notePlaceholder')}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void save()
        }}
      />
      <div className="row" style={{ gap: 12 }}>
        <label htmlFor={pageId} className="t-label">
          {t('session.notePageLabel')}
        </label>
        <input id={pageId} className="text-input" style={{ width: 96 }} inputMode="numeric" value={notePage} onChange={(e) => setNotePage(e.target.value.replace(/\D/g, '').slice(0, 5))} />
        <div className="spacer" />
        <PrimaryButton arrow={false} disabled={!text.trim()} onClick={() => void save()}>
          {t('session.noteSave')}
        </PrimaryButton>
      </div>
    </Modal>
  )
}

/** Fim da sessão (Figma › F06): página onde parou e uma nota opcional. */
function SessionEnd({ bookId }: { bookId: string }): React.ReactNode {
  const { t } = useI18n()
  const { go } = useApp()
  const dialog = useDialog()
  const { session, snap } = useActiveSession()
  const { data: book } = useQuery('paper', () => window.folio.paper.get(bookId), [bookId])
  const pageLabelId = useId()
  const noteId = useId()
  const [page, setPage] = useState<number | null | undefined>(undefined)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  if (!book || !session || !snap) return <div className="screen" />
  const current = page === undefined ? book.currentPage : page
  const gained = current !== null ? current - (session.startPage ?? 0) : null

  const save = async (finishedBook: boolean): Promise<void> => {
    setBusy(true)
    try {
      await window.folio.session.finish({ endPage: current, note, finishedBook })
      invalidate('paper', 'stats')
      go({ name: 'paper', id: book.id })
    } finally {
      setBusy(false)
    }
  }
  // Figma AV2.
  const discard = async (): Promise<void> => {
    const ok = await dialog.confirm({
      kind: 'destructive',
      title: t('session.discardTitle'),
      message: t('session.discardText'),
      confirm: t('session.discard'),
      cancel: t('session.keepSession')
    })
    if (!ok) return
    await window.folio.session.discard()
    go({ name: 'paper', id: book.id })
  }

  const numbers = [
    [duration(snap.readSeconds), t('session.endRead')],
    session.plan.mode === 'pomodoro' ? [String(snap.blocksDone), t('session.endBlocks', { count: snap.blocksDone })] : null,
    gained !== null && gained > 0 ? [`+${gained}`, t('session.endPages')] : null
  ].filter((x): x is string[] => !!x)

  return (
    <div className="screen session-end">
      <div className="session-end-inner">
        <div className="row">
          <div className="spacer" />
          <button className="icon-btn" aria-label={t('session.discard')} title={t('session.discard')} onClick={() => void discard()}>
            <X />
          </button>
        </div>
        <p className="t-hand-l c-ember">{t('session.endHand')}</p>
        <h1 className="t-h1">{t('session.endTitle', { time: duration(snap.readSeconds), title: book.title })}</h1>
        <div className="paper-numbers">
          {numbers.map(([v, l]) => (
            <div key={l} className="card number">
              <span className="t-h2">{v}</span>
              <span className="t-caption c-secondary">{l}</span>
            </div>
          ))}
        </div>
        <div className="form-field">
          <span id={pageLabelId} className="t-label">
            {t('session.pageQuestion')}
          </span>
          <PageStepper
            labelId={pageLabelId}
            value={current}
            onChange={setPage}
            max={book.pageCount}
            hint={
              gained !== null && gained > 0
                ? plural(gained, 'session.pagesToday')
                : book.pageCount
                  ? t('session.pageOf', { total: book.pageCount })
                  : undefined
            }
          />
        </div>
        <label className="form-field" htmlFor={noteId}>
          <span className="t-label">{t('session.noteOptional')}</span>
          <textarea id={noteId} className="text-input note-input" placeholder={t('session.notePlaceholder')} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
          <PrimaryButton wide disabled={busy} onClick={() => void save(false)}>
            {t('session.save')}
          </PrimaryButton>
          <button className="btn btn-text" disabled={busy} onClick={() => void save(true)}>
            {t('session.finishedBook')}
          </button>
        </div>
      </div>
    </div>
  )
}
