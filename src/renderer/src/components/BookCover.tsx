import type { Doc } from '@shared/types'
import { coverGradient } from '../lib/format'
import { useI18n } from '../i18n'

interface Props {
  doc: Pick<Doc, 'id' | 'title' | 'author' | 'cover' | 'missing'>
  width: number
  height?: number
  className?: string
  onClick?: () => void
  title?: string
}

export function BookCover({ doc, width, height, className = '', onClick, title }: Props): React.ReactNode {
  const { t } = useI18n()
  const h = height ?? Math.round(width * 1.45)
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag
      className={`cover ${className}`}
      style={{ width, height: h }}
      onClick={onClick}
      title={title ?? doc.title}
      aria-label={onClick ? t('shell.openBook', { title: doc.title }) : undefined}
    >
      {doc.cover ? (
        <img src={doc.cover} alt="" draggable={false} />
      ) : (
        <div className="cover-generated" style={{ background: coverGradient(doc.id) }}>
          <span className="ct" style={{ fontSize: Math.max(9, Math.round(width / 8)) }}>
            {doc.title}
          </span>
          {doc.author && width > 90 && <span className="ca">{doc.author}</span>}
        </div>
      )}
      {doc.missing && <span className="missing">{t('shell.fileMissing')}</span>}
    </Tag>
  )
}

export function Progress({ value, width, height = 6 }: { value: number; width?: number; height?: number }): React.ReactNode {
  return (
    <div className={`progress ${value >= 1 ? 'done' : ''}`} style={{ width, height }}>
      <div style={{ width: `${Math.max(value > 0 ? 3 : 0, Math.min(100, value * 100))}%` }} />
    </div>
  )
}
