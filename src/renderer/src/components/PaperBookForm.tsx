import { useId, useRef, useState } from 'react'
import { Check, ChevronDown, ImagePlus, LoaderCircle, Trash2, X } from 'lucide-react'
import { GENRES, type BookMatch, type Genre } from '@shared/bookLookup'
import { COVER_COLORS, type CoverColor, type PaperBook, type PaperStatus } from '@shared/types'
import { COVER_COLOR_PAPER, ipcErrorMessage } from '../lib/format'
import { invalidate } from '../lib/store'
import { useI18n } from '../i18n'
import { BookSearch } from './BookSearch'
import { Modal, useDialog } from './Dialog'
import { PaperCover, downscaleImage } from './paper'
import { PrimaryButton } from './PrimaryButton'

const STATUSES: PaperStatus[] = ['reading', 'want', 'done']

/**
 * Adicionar ou editar um livro de papel (Figma › F02, como cartão central no desktop).
 * A foto da capa vem do computador (seletor do Windows), é reduzida para ~600 px e fica guardada
 * na pasta do app; "Remover foto" volta para a cor. A busca no Open Library preenche os campos, mas
 * nenhum deles depende dela: dá para digitar tudo e salvar a qualquer momento.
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
  const genreLabelId = useId()
  const genreValueId = useId()
  const titleRef = useRef<HTMLInputElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const [title, setTitle] = useState(book?.title ?? '')
  const [author, setAuthor] = useState(book?.author ?? '')
  const [pages, setPages] = useState(book?.pageCount ? String(book.pageCount) : '')
  const [color, setColor] = useState<CoverColor>(book?.coverColor ?? 'sage')
  const [status, setStatus] = useState<PaperStatus>(book?.status ?? 'reading')
  // undefined = sem mudança; null = sem foto; string = foto nova (JPEG reduzido)
  const [photo, setPhoto] = useState<string | null | undefined>(undefined)
  const [genre, setGenre] = useState<Genre | null>(book?.genre ?? null)
  const [isbn, setIsbn] = useState<string | null>(book?.isbn ?? null)
  // De quem é a capa na tela: a da pessoa nunca é trocada pela busca.
  const coverOwner = useRef<'reader' | 'lookup' | null>(book?.coverImage ? 'reader' : null)
  /** O que a última busca escreveu, para uma nova busca não apagar o que foi digitado à mão. */
  const filled = useRef<{ author?: string; pages?: string; genre?: Genre | null }>({})
  const pickTurn = useRef(0)
  /** Capa da busca ainda a caminho: se salvar antes, ela entra no livro quando chegar. */
  const pendingCover = useRef<Promise<string | null> | null>(null)
  const [loadingCover, setLoadingCover] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const shownPhoto = photo === undefined ? (book?.coverImage ?? null) : photo

  const dropPendingCover = (): void => {
    pendingCover.current = null
    setLoadingCover(false)
  }

  /** Preenche com o livro escolhido na busca. Tudo continua editável. */
  const fill = (m: BookMatch): void => {
    const mine = ++pickTurn.current
    const last = filled.current
    setTitle(m.title)
    setError(false)
    setIsbn(m.isbn)
    // Sem o dado na busca: limpa o que veio da busca anterior, mantém o que a pessoa digitou.
    const nextPages = m.pages ? String(m.pages) : ''
    setAuthor((v) => m.author ?? (v === last.author ? '' : v))
    setPages((v) => nextPages || (v === last.pages ? '' : v))
    setGenre((v) => m.genre ?? (v === last.genre ? null : v))
    filled.current = { author: m.author ?? undefined, pages: nextPages || undefined, genre: m.genre ?? undefined }

    // As páginas da edição certa chegam depois; só entram se o campo ainda está como a busca deixou.
    void window.folio.bookLookup.pages(m.id).then((n) => {
      if (mine !== pickTurn.current || !n) return
      setPages((v) => (v === nextPages ? String(n) : v))
      filled.current.pages = String(n)
    })

    if (coverOwner.current === 'reader') return
    if (coverOwner.current === 'lookup') setPhoto(null)
    coverOwner.current = null
    dropPendingCover()
    if (!m.coverId) return
    setLoadingCover(true)
    const cover: Promise<string | null> = window.folio.bookLookup
      .cover(m.id, 'L')
      .then((raw) => (raw ? downscaleImage(raw) : null))
      .catch(() => null)
    pendingCover.current = cover
    void cover.then((jpeg) => {
      // Escolheu outro livro ou pôs a própria foto enquanto esta vinha: fica a escolha mais nova.
      if (pendingCover.current !== cover) return
      dropPendingCover()
      if (!jpeg) return
      coverOwner.current = 'lookup'
      setPhoto(jpeg)
    })
  }

  const chooseGenre = async (): Promise<void> => {
    const choice = await dialog.options({
      title: t('paper.field.genre'),
      options: [
        { id: 'none', label: t('genre.none'), selected: genre === null },
        ...GENRES.map((g) => ({ id: g, label: t(`genre.${g}`), selected: genre === g }))
      ]
    })
    if (choice) setGenre(choice === 'none' ? null : (choice as Genre))
  }

  const pickPhoto = async (): Promise<void> => {
    try {
      const raw = await window.folio.paper.pickImage()
      if (!raw) return
      const jpeg = await downscaleImage(raw)
      coverOwner.current = 'reader'
      dropPendingCover()
      setPhoto(jpeg)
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
            genre,
            isbn,
            ...(photo !== undefined ? { coverImage: photo } : {})
          })
        : await window.folio.paper.add({ title, author: author || null, pageCount, coverColor: color, status, genre, isbn, coverImage: photo ?? null })
      invalidate('paper', 'stats')
      // Salvou antes de a capa chegar: ela entra sozinha, se o livro ainda estiver sem foto.
      if (saved && pendingCover.current) {
        void pendingCover.current.then(async (jpeg) => {
          if (!jpeg || (await window.folio.paper.get(saved.id))?.coverImage) return
          await window.folio.paper.update(saved.id, { coverImage: jpeg })
          invalidate('paper')
        })
      }
      if (saved) onSaved(saved)
    } catch {
      await dialog.info({ title: t('paper.saveFailedTitle'), message: t('paper.saveFailedBody') })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal className="paper-form" labelledBy={titleId} describedBy={handId} onClose={onClose} initialFocus={book ? titleRef : searchRef}>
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

      <BookSearch inputRef={searchRef} onPick={fill} />

      <div className="paper-form-cover">
        <PaperCover
          book={{ id: book?.id ?? 'new', title: title.trim() || t('paper.new.coverPlaceholder'), author: author || null, coverImage: shownPhoto, coverColor: color }}
          width={96}
          height={138}
        />
        <div className="col" style={{ gap: 10, flex: 1, minWidth: 0 }}>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void pickPhoto()}>
              <ImagePlus /> {shownPhoto ? t('paper.photo.change') : t('paper.photo.choose')}
            </button>
            {loadingCover && (
              <span className="row t-caption c-secondary" style={{ gap: 6 }} role="status">
                <LoaderCircle size={16} className="spin" aria-hidden /> {t('lookup.cover')}
              </span>
            )}
            {shownPhoto && (
              <button
                type="button"
                className="btn btn-text btn-sm"
                onClick={() => {
                  coverOwner.current = null
                  setPhoto(null)
                }}
              >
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
      <div className="form-field">
        <span id={genreLabelId} className="t-label">
          {t('paper.field.genre')}
        </span>
        <button type="button" className="text-input picker" aria-haspopup="menu" aria-labelledby={`${genreLabelId} ${genreValueId}`} onClick={() => void chooseGenre()}>
          <span id={genreValueId}>{genre ? t(`genre.${genre}`) : t('genre.none')}</span>
          <ChevronDown size={18} aria-hidden />
        </button>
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
