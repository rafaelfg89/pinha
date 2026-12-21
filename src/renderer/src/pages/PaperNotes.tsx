import { useId, useRef, useState } from 'react'
import { ChevronLeft, Pencil, Trash2 } from 'lucide-react'
import type { BookNote } from '@shared/types'
import { useApp } from '../app-context'
import { useDialog } from '../components/Dialog'
import { PrimaryButton } from '../components/PrimaryButton'
import { relativeTime } from '../lib/format'
import { invalidate, useQuery } from '../lib/store'
import { useI18n } from '../i18n'

/** Notas do livro de papel (Figma › F08): escrever ao lado da lista no desktop. */
export function PaperNotesPage({ id }: { id: string }): React.ReactNode {
  const { t } = useI18n()
  const { go, toast } = useApp()
  const dialog = useDialog()
  const { data: book } = useQuery('paper', () => window.folio.paper.get(id), [id])
  const { data: notes } = useQuery('paper', () => window.folio.paper.notes(id), [id])
  const [editing, setEditing] = useState<BookNote | null>(null)
  const [text, setText] = useState('')
  const [page, setPage] = useState('')
  const textRef = useRef<HTMLTextAreaElement>(null)
  const formTitleId = useId()
  const pageId = useId()

  const reset = (): void => {
    setEditing(null)
    setText('')
    setPage('')
  }
  const save = async (): Promise<void> => {
    if (!text.trim()) return
    const p = parseInt(page, 10)
    const pageValue = Number.isFinite(p) ? p : null
    if (editing) await window.folio.paper.updateNote(editing.id, text, pageValue)
    else await window.folio.paper.addNote(id, text, pageValue ?? book?.currentPage ?? null)
    invalidate('paper')
    reset()
  }
  const edit = (n: BookNote): void => {
    setEditing(n)
    setText(n.text)
    setPage(n.page ? String(n.page) : '')
    textRef.current?.focus()
  }
  const remove = async (n: BookNote): Promise<void> => {
    const removed = await window.folio.paper.removeNote(n.id)
    if (editing?.id === n.id) reset()
    invalidate('paper')
    toast({
      message: t('notes.removed'),
      action: removed
        ? {
            label: t('paper.undo'),
            onClick: async () => {
              await window.folio.paper.restoreNote(removed)
              invalidate('paper')
            }
          }
        : undefined
    })
  }
  // Lista de opções da marca (Figma › AV6).
  const options = async (n: BookNote): Promise<void> => {
    const choice = await dialog.options({
      title: n.page ? t('notes.optionsTitle', { page: n.page }) : t('notes.optionsTitleNoPage'),
      subtitle: n.text.length > 80 ? `“${n.text.slice(0, 80)}…”` : `“${n.text}”`,
      options: [
        { id: 'edit', label: t('notes.edit'), icon: Pencil },
        { id: 'remove', label: t('notes.remove'), icon: Trash2, destructive: true }
      ]
    })
    if (choice === 'edit') edit(n)
    if (choice === 'remove') await remove(n)
  }

  return (
    <div className="screen">
      <div className="row" style={{ gap: 8 }}>
        <button className="icon-btn" aria-label={t('paper.backToBook')} title={t('paper.backToBook')} onClick={() => go({ name: 'paper', id })}>
          <ChevronLeft />
        </button>
        <div className="col" style={{ minWidth: 0 }}>
          <h1 className="t-h1">{t('paper.notes')}</h1>
          {book && <p className="t-caption c-secondary ellipsis">{book.title}</p>}
        </div>
      </div>

      <div className="notes-grid">
        <section className="card col notes-editor" style={{ gap: 12 }} aria-labelledby={formTitleId}>
          <h2 id={formTitleId} className="t-h3">
            {editing ? t('notes.editing') : t('notes.new')}
          </h2>
          <textarea
            ref={textRef}
            className="text-input note-input"
            aria-labelledby={formTitleId}
            placeholder={t('session.notePlaceholder')}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void save()
            }}
          />
          <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
            <label htmlFor={pageId} className="t-label">
              {t('session.notePageLabel')}
            </label>
            <input
              id={pageId}
              className="text-input"
              style={{ width: 96 }}
              inputMode="numeric"
              placeholder={book?.currentPage ? String(book.currentPage) : '–'}
              value={page}
              onChange={(e) => setPage(e.target.value.replace(/\D/g, '').slice(0, 5))}
            />
            <div className="spacer" />
            {editing && (
              <button className="btn btn-text btn-sm" onClick={reset}>
                {t('dialog.cancel')}
              </button>
            )}
          </div>
          <PrimaryButton arrow={false} disabled={!text.trim()} onClick={() => void save()}>
            {editing ? t('notes.update') : t('session.noteSave')}
          </PrimaryButton>
        </section>

        <section className="col" style={{ gap: 12, minWidth: 0 }} aria-label={t('paper.notes')}>
          {notes && !notes.length && <p className="t-body c-secondary">{t('paper.notesEmpty')}</p>}
          {notes?.map((n) => (
            <button key={n.id} type="button" className={`card note-card note-item ${editing?.id === n.id ? 'sel' : ''}`} aria-haspopup="menu" onClick={() => void options(n)}>
              <span className="t-body">{n.text}</span>
              <span className="t-caption c-secondary">
                {[n.page ? t('paper.notePage', { page: n.page }) : t('notes.noPage'), relativeTime(n.createdAt)].join(' · ')}
              </span>
            </button>
          ))}
        </section>
      </div>
    </div>
  )
}
