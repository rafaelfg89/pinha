import { useEffect, useState } from 'react'
import { Cloud } from 'lucide-react'
import type { Doc } from '@shared/types'
import { COVER_COLOR_PAPER, coverPaper } from '../lib/format'
import type { CoverColor } from '@shared/types'
import { useI18n } from '../i18n'

interface Props {
  doc: Pick<Doc, 'id' | 'title' | 'author' | 'cover' | 'missing'>
  width: number
  height?: number
  className?: string
  onClick?: () => void
  title?: string
  /** Livro de papel: a cor escolhida pela pessoa (sem ela, a cor sai do id). */
  color?: CoverColor
  /** Está só na Pinha Cloud: a capa ganha a nuvem no canto. */
  cloud?: boolean
  /** Baixando da nuvem: 0..1. */
  downloading?: number
}

// ---------- Título que cabe na capa ----------
// O título manuscrito começa num tamanho proporcional à capa e encolhe até a palavra mais longa caber
// numa linha (sem quebrar palavras no meio).

let measureCtx: CanvasRenderingContext2D | null = null
function textWidth(text: string, size: number): number {
  measureCtx ??= document.createElement('canvas').getContext('2d')
  if (!measureCtx) return text.length * size * 0.6
  measureCtx.font = `600 ${size}px "Shantell Sans Variable", "Segoe UI", sans-serif`
  return measureCtx.measureText(text).width
}

export function fitTitleSize(title: string, coverWidth: number): number {
  const start = Math.round(coverWidth * 0.145 * 10) / 10
  // Espaço útil: a capa tem 15% de margem à esquerda (lombada) e 9% à direita.
  const available = coverWidth * 0.76
  const longest = title.split(/\s+/).reduce((a, b) => (b.length > a.length ? b : a), '')
  if (!longest) return start
  const w = textWidth(longest, start)
  const size = w > available ? (start * available) / w : start
  return Math.max(7, Math.floor(size * 10) / 10)
}

// Recalcula as capas quando as fontes terminam de carregar (a medida muda com a fonte).
let fontsReady = typeof document === 'undefined' || document.fonts?.status === 'loaded'
const fontListeners = new Set<() => void>()
if (!fontsReady && typeof document !== 'undefined') {
  void document.fonts?.ready.then(() => {
    fontsReady = true
    fontListeners.forEach((l) => l())
  })
}
function useFontsReady(): boolean {
  const [ready, setReady] = useState(fontsReady)
  useEffect(() => {
    if (ready) return
    const l = (): void => setReady(true)
    fontListeners.add(l)
    return () => {
      fontListeners.delete(l)
    }
  }, [ready])
  return ready
}

export function BookCover({ doc, width, height, className = '', onClick, title, color, cloud, downloading }: Props): React.ReactNode {
  const { t } = useI18n()
  const fonts = useFontsReady()
  const h = height ?? Math.round(width * 1.44)
  const Tag = onClick ? 'button' : 'div'
  const paper = color ? COVER_COLOR_PAPER[color] : coverPaper(doc.id)
  const titleSize = doc.cover ? 0 : fitTitleSize(doc.title, width)
  return (
    <Tag
      className={`cover ${className}`}
      style={{ width, height: h }}
      onClick={onClick}
      title={title ?? doc.title}
      aria-label={onClick ? t('shell.openBook', { title: doc.title }) : undefined}
      data-fonts={fonts ? 'ready' : 'loading'}
    >
      {doc.cover ? (
        <img src={doc.cover} alt="" draggable={false} />
      ) : (
        <div
          className="cover-generated"
          style={{
            background: paper.background,
            color: paper.ink,
            boxShadow: paper.bordered ? 'inset 0 0 0 1px #E2D7C6' : undefined
          }}
        >
          <span className="title" style={{ fontSize: titleSize }} aria-hidden={!!onClick}>
            {doc.title}
          </span>
          {doc.author && width > 90 && <span className="author">{doc.author}</span>}
        </div>
      )}
      {doc.missing && <span className="missing">{t('shell.fileMissing')}</span>}
      {cloud && (
        <span className="cloud-badge" title={t('cloud.onCloud')}>
          <Cloud size={16} aria-hidden />
        </span>
      )}
      {downloading !== undefined && (
        <span className="cover-download" aria-hidden>
          <span style={{ width: `${Math.max(4, Math.round(downloading * 100))}%` }} />
        </span>
      )}
    </Tag>
  )
}

/** Progresso de leitura (Figma › v2/Progresso): trilho suave e preenchimento em brasa. */
export function Progress({ value, width, label }: { value: number; width?: number | string; label?: string }): React.ReactNode {
  const pct = Math.max(0, Math.min(100, value * 100))
  return (
    <div
      className={`progress ${value >= 1 ? 'done' : ''}`}
      style={{ width }}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      aria-label={label}
    >
      <div style={{ width: `${Math.max(value > 0 ? 3 : 0, pct)}%` }} />
    </div>
  )
}
