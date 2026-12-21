import { useId, useRef, useState } from 'react'
import { Check, ImagePlus, Trash2, X } from 'lucide-react'
import { COVER_COLORS, type CoverColor, type PaperBook, type PaperStatus } from '@shared/types'
import { COVER_COLOR_PAPER, ipcErrorMessage } from '../lib/format'
import { invalidate } from '../lib/store'
import { useI18n } from '../i18n'
import { Modal, useDialog } from './Dialog'
import { PaperCover, downscaleImage } from './paper'
import { PrimaryButton } from './PrimaryButton'

const STATUSES: PaperStatus[] = ['reading', 'want', 'done']

/**
 * Adicionar ou editar um livro de papel (Figma › F02, como cartão central no desktop).
 * A foto da capa vem do computador (seletor do Windows), é reduzida para ~600 px e fica guardada
 * na pasta do app; "Remover foto" volta para a cor.
 */
export function PaperBookForm({ book, onClose, onSaved }: { book?: PaperBook; onClose: () => void; onSaved: (b: PaperBook) => void }): React.ReactNode {
  const { t } = useI18n()
  const dialog = useDialog()
  const titleId = useId()
  const handId = useId()
  const titleInputId = useId()
  const errorId = useId()
  const colorLabelId = useId()
  const statusLabelId = useId()
  const titleRef = useRef<HTMLInputElement>(null)
  const [title, setTitle] = useState(book?.title ?? '')
  const [author, setAuthor] = useState(book?.author ?? '')
  const [pages, setPages] = useState(book?.pageCount ? String(book.pageCount) : '')
  const [color, setColor] = useState<CoverColor>(book?.coverColor ?? 'sage')
  const [status, setStatus] = useState<PaperStatus>(book?.status ?? 'reading')
  // undefined = sem mudança; null = sem foto; string = foto nova (JPEG reduzido)
  const [photo, setPhoto] = useState<string | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const shownPhoto = photo === undefined ? (book?.coverImage ?? null) : photo

  const pickPhoto = async (): Promise<void> => {
    try {
      const raw = await window.folio.paper.pickImage()
      if (!raw) return
      setPhoto(await downscaleImage(raw))
    } catch (e) {
      // HEIC, arquivo corrompido ou sem permissão: o detalhe técnico não ajuda quem está lendo.
      // Só o "grande demais" tem um texto próprio, que já vem traduzido.
      const tooLarge = t('paper.photo.tooLarge')
      const message = ipcErrorMessage(e) === tooLarge ? tooLarge : t('paper.photo.failedBody')
      await dialog.info({ title: t('paper.photo.failedTitle'), message })
    }
  }

  const save = async (): Promise<void> => {
    if (!title.trim()) {
      setError(true)
      titleRef.current?.focus()
      return
    }
    setBusy(true)
    try {
      const pageCount = parseInt(pages, 10) || null
      const saved = book
        ? await window.folio.paper.update(book.id, {
            title,
            author: author || null,
            pageCount,
            coverColor: color,
            ...(photo !== undefined ? { coverImage: photo } : {})
          })
        : await window.folio.paper.add({ title, author: author || null, pageCount, coverColor: color, status, coverImage: photo ?? null })
      invalidate('paper', 'stats')
      if (saved) onSaved(saved)
    } catch {
      await dialog.info({ title: t('paper.saveFailedTitle'), message: t('paper.saveFailedBody') })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal className="paper-form" labelledBy={titleId} describedBy={handId} onClose={onClose} initialFocus={titleRef}>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div className="col" style={{ flex: 1, gap: 2 }}>
          <h2 id={titleId} className="t-h2">
            {book ? t('paper.edit.title') : t('paper.new.title')}
          </h2>
          <p id={handId} className="t-hand c-ember">
            {t('paper.new.hand')}
          </p>
        </div>
        <button type="button" className="icon-btn" aria-label={t('dialog.cancel')} title={t('dialog.cancel')} onClick={onClose}>
          <X />
        </button>
      </div>

      <div className="paper-form-cover">
        <PaperCover
          book={{ id: book?.id ?? 'new', title: title.trim() || t('paper.new.coverPlaceholder'), author: author || null, coverImage: shownPhoto, coverColor: color }}
          width={96}
          height={138}
        />
        <div className="col" style={{ gap: 10, flex: 1, minWidth: 0 }}>
          <p className="t-caption c-secondary">{t('paper.photo.hint')}</p>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void pickPhoto()}>
              <ImagePlus /> {shownPhoto ? t('paper.photo.change') : t('paper.photo.choose')}
            </button>
            {shownPhoto && (
              <button type="button" className="btn btn-text btn-sm" onClick={() => setPhoto(null)}>
                <Trash2 /> {t('paper.photo.remove')}
              </button>
            )}
          </div>
          <div className="swatches" role="radiogroup" aria-labelledby={colorLabelId}>
            <span id={colorLabelId} className="sr-only">
              {t('paper.new.color')}
            </span>
            {COVER_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={color === c}
                aria-label={t(`paper.color.${c}`)}
                title={t(`paper.color.${c}`)}
                className={`swatch ${color === c ? 'on' : ''}`}
                style={{ background: COVER_COLOR_PAPER[c].background, color: COVER_COLOR_PAPER[c].ink }}
                onClick={() => setColor(c)}
              >
                {color === c && <Check size={16} strokeWidth={3} aria-hidden />}
              </button>
            ))}
          </div>
        </div>
      </div>

      <label className="form-field" htmlFor={titleInputId}>
        <span className="t-label">{t('paper.field.title')}</span>
        <input
          ref={titleRef}
          id={titleInputId}
          className={`text-input ${error ? 'invalid' : ''}`}
          value={title}
          placeholder={t('paper.field.titlePlaceholder')}
          aria-invalid={error || undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(e) => {
            setTitle(e.target.value)
            setError(false)
          }}
          onKeyDown={(e) => e.key === 'Enter' && void save()}
        />
        {error && (
          <span id={errorId} className="t-caption field-error">
            {t('paper.titleRequired')}
          </span>
        )}
      </label>
      <div className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
        <label className="form-field" style={{ flex: 1 }}>
          <span className="t-label">{t('paper.field.author')}</span>
          <input className="text-input" value={author} onChange={(e) => setAuthor(e.target.value)} />
        </label>
        <label className="form-field" style={{ width: 160 }}>
          <span className="t-label">{t('paper.field.pages')}</span>
          <input
            className="text-input"
            inputMode="numeric"
            placeholder="256"
            value={pages}
            onChange={(e) => setPages(e.target.value.replace(/\D/g, '').slice(0, 5))}
          />
        </label>
      </div>

      {!book && (
        <div className="form-field">
          <span id={statusLabelId} className="t-label">
            {t('paper.field.status')}
          </span>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }} role="radiogroup" aria-labelledby={statusLabelId}>
            {STATUSES.map((s) => (
              <button key={s} type="button" role="radio" aria-checked={status === s} className={`chip ${status === s ? 'on' : ''}`} onClick={() => setStatus(s)}>
                {t(`paper.status.${s}`)}
              </button>
            ))}
          </div>
          <span className="t-caption c-secondary">{t(`paper.statusHint.${status}`)}</span>
        </div>
      )}

      <div className="dialog-actions">
        <PrimaryButton wide disabled={busy} onClick={() => void save()}>
          {book ? t('paper.edit.save') : t('paper.new.save')}
        </PrimaryButton>
      </div>
    </Modal>
  )
}
