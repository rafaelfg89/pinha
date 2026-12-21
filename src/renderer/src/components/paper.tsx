import { BookOpen, Coffee, Minus, Plus, Star, Timer } from 'lucide-react'
import { clock } from '@shared/timer'
import type { CoverColor, PaperBook } from '@shared/types'
import { useApp } from '../app-context'
import { useActiveSession } from '../lib/session'
import { useQuery } from '../lib/store'
import { useI18n } from '../i18n'
import { BookCover } from './BookCover'

// Peças da leitura no papel (Figma "Leitura física e cronômetro", adaptado ao desktop).

/** Capa do livro de papel: foto, se houver, ou a cor escolhida, sempre com a lombada. */
export function PaperCover({
  book,
  width,
  height,
  onClick
}: {
  book: Pick<PaperBook, 'id' | 'title' | 'author' | 'coverImage'> & { coverColor: CoverColor }
  width: number
  height?: number
  onClick?: () => void
}): React.ReactNode {
  return (
    <BookCover
      doc={{ id: book.id, title: book.title, author: book.author, cover: book.coverImage, missing: false }}
      color={book.coverColor}
      width={width}
      height={height}
      onClick={onClick}
    />
  )
}

/** Selo "papel" ao lado ou abaixo da capa. */
export function PaperTag(): React.ReactNode {
  const { t } = useI18n()
  return (
    <span className="tag paper-tag">
      <BookOpen size={13} strokeWidth={2.2} aria-hidden />
      {t('paper.tag')}
    </span>
  )
}

/** Anel do cronômetro: trilho suave e o progresso na cor da fase. */
export function TimerRing({ size, progress, stroke = 12 }: { size: number; progress: number; stroke?: number }): React.ReactNode {
  const r = (size - stroke) / 2 - 1
  const len = 2 * Math.PI * r
  const p = Math.max(0, Math.min(1, progress))
  return (
    <svg className="timer-ring" width={size} height={size} aria-hidden>
      <circle className="track" cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} fill="none" />
      <circle
        className="value"
        cx={size / 2}
        cy={size / 2}
        r={r}
        strokeWidth={stroke}
        fill="none"
        strokeDasharray={`${len} ${len}`}
        strokeDashoffset={len * (1 - p)}
        strokeLinecap="round"
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
    </svg>
  )
}

/** Página com − e +, e o número editável no meio. */
export function PageStepper({
  value,
  onChange,
  max,
  hint,
  labelId
}: {
  value: number | null
  onChange: (v: number | null) => void
  max: number | null
  hint?: string
  labelId: string
}): React.ReactNode {
  const { t } = useI18n()
  const v = value ?? 0
  const set = (n: number): void => onChange(Math.max(0, max ? Math.min(max, n) : n))
  return (
    <div className="page-stepper">
      <button type="button" className="icon-btn" aria-label={t('session.pageLess')} onClick={() => set(v - 1)}>
        <Minus />
      </button>
      <div className="value">
        <span className="row" style={{ gap: 6, justifyContent: 'center' }}>
          <span className="t-h2">{t('session.pagePrefix')}</span>
          <input
            className="t-h2"
            inputMode="numeric"
            aria-labelledby={labelId}
            value={value === null ? '' : String(value)}
            placeholder="0"
            onChange={(e) => {
              const n = parseInt(e.target.value.replace(/\D/g, ''), 10)
              onChange(Number.isFinite(n) ? (max ? Math.min(max, n) : n) : null)
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp') {
                e.preventDefault()
                set(v + 1)
              } else if (e.key === 'ArrowDown') {
                e.preventDefault()
                set(v - 1)
              }
            }}
          />
        </span>
        {hint && <span className="t-caption c-secondary">{hint}</span>}
      </div>
      <button type="button" className="icon-btn" aria-label={t('session.pageMore')} onClick={() => set(v + 1)}>
        <Plus />
      </button>
    </div>
  )
}

/** Nota de 1 a 5 (opcional). Clicar na mesma estrela de novo limpa. */
export function StarRating({ value, onChange, size = 26 }: { value: number | null; onChange?: (v: number | null) => void; size?: number }): React.ReactNode {
  const { t } = useI18n()
  const label = value ? t('paper.ratingA11y', { count: value }) : t('paper.noRating')
  if (!onChange) {
    return (
      <span className="stars" role="img" aria-label={label}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Star key={n} size={size} className={(value ?? 0) >= n ? 'on' : ''} strokeWidth={2} aria-hidden />
        ))}
      </span>
    )
  }
  return (
    <span className="stars" role="radiogroup" aria-label={t('paper.rate')}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={t('paper.ratingA11y', { count: n })}
          className="star-btn"
          onClick={() => onChange(value === n ? null : n)}
        >
          <Star size={size} className={(value ?? 0) >= n ? 'on' : ''} strokeWidth={2} aria-hidden />
        </button>
      ))}
    </span>
  )
}

/** Cartão "Sessão em andamento" (Início e Biblioteca): volta para o cronômetro. */
export function ActiveSessionCard(): React.ReactNode {
  const { t } = useI18n()
  const { go } = useApp()
  const { session, snap } = useActiveSession()
  const { data: book } = useQuery('paper', async () => (session ? window.folio.paper.get(session.bookId) : null), [session?.bookId])
  if (!session || !snap || !book) return null
  const rest = snap.phase === 'rest' && !snap.paused
  const time = snap.phaseRemaining !== null ? clock(snap.phaseRemaining) : clock(snap.readSeconds)
  const label = session.endedAt
    ? t('session.card.ended')
    : snap.paused
      ? t('session.paused')
      : rest
        ? t('session.live.rest', { min: session.plan.restMinutes })
        : session.plan.mode === 'free'
          ? t('session.live.free')
          : t('session.live.reading', { block: snap.block, blocks: snap.blocks })
  return (
    <button
      type="button"
      className={`session-card ${rest ? 'rest' : ''}`}
      aria-label={t('session.card.a11y', { title: book.title, phase: label, time })}
      onClick={() => go({ name: 'session', bookId: session.bookId })}
    >
      {rest ? <Coffee aria-hidden /> : <Timer aria-hidden />}
      <span className="text">
        <span className="label">{label}</span>
        <span className="t-body ellipsis">{book.title}</span>
      </span>
      {!session.endedAt && <span className="t-h2 tabular">{time}</span>}
    </button>
  )
}

/** Reduz uma imagem para ~600 px de largura (JPEG), para guardar como capa. */
export function downscaleImage(dataUrl: string, maxWidth = 600): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const scale = Math.min(1, maxWidth / img.naturalWidth)
      const w = Math.max(1, Math.round(img.naturalWidth * scale))
      const h = Math.max(1, Math.round(img.naturalHeight * scale))
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d')
      if (!ctx) return reject(new Error('canvas'))
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, w, h)
      ctx.drawImage(img, 0, 0, w, h)
      const jpeg = canvas.toDataURL('image/jpeg', 0.86)
      if (!jpeg.startsWith('data:image/jpeg')) return reject(new Error('image'))
      resolve(jpeg)
    }
    img.onerror = () => reject(new Error('image'))
    img.src = dataUrl
  })
}
