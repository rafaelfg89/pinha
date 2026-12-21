import { useMemo, useState } from 'react'
import { BookOpen, ChevronLeft, MonitorSmartphone } from 'lucide-react'
import { useApp } from '../app-context'
import { BookCover } from '../components/BookCover'
import { StarRating } from '../components/paper'
import { duration } from '../lib/format'
import { useQuery } from '../lib/store'
import { getIntlLocale, useI18n } from '../i18n'

type Kind = 'all' | 'paper' | 'digital'

/** Coleção de concluídos, papel e digital (Figma › F07). */
export function FinishedPage(): React.ReactNode {
  const { t } = useI18n()
  const { go, openBook, toast } = useApp()
  const thisYear = new Date().getFullYear()
  const [year, setYear] = useState(thisYear)
  const [kind, setKind] = useState<Kind>('all')
  const { data: all } = useQuery('paper', () => window.folio.paper.finished(year), [year])
  const ids = (all ?? []).map((b) => b.id)
  const { data: seconds } = useQuery('stats', () => window.folio.paper.finishedSeconds(ids), [ids.join(',')])
  const list = useMemo(() => (kind === 'all' ? (all ?? []) : (all ?? []).filter((b) => b.kind === kind)), [all, kind])
  const pages = (all ?? []).reduce((a, b) => a + (b.pages ?? 0), 0)
  const month = (ts: number): string => new Date(ts).toLocaleDateString(getIntlLocale(), { month: 'short' }).replace('.', '')
  const count = all?.length ?? 0

  return (
    <div className="screen">
      <div className="row" style={{ gap: 8 }}>
        <button className="icon-btn" aria-label={t('reader.backToLibrary')} title={t('reader.backToLibrary')} onClick={() => go({ name: 'library' })}>
          <ChevronLeft />
        </button>
        <div className="col">
          <h1 className="t-h1">{t('finished.title')}</h1>
          <p className="t-hand c-ember">{count ? t('finished.hand', { count, year }) : t('finished.handEmpty')}</p>
        </div>
      </div>

      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <div className="row" style={{ gap: 8 }} role="group" aria-label={t('finished.yearLabel')}>
          {[thisYear, thisYear - 1].map((y) => (
            <button key={y} className={`chip ${year === y ? 'on' : ''}`} aria-pressed={year === y} onClick={() => setYear(y)}>
              {y}
            </button>
          ))}
        </div>
        <div className="row" style={{ gap: 8 }} role="group" aria-label={t('finished.kindLabel')}>
          {(['all', 'paper', 'digital'] as const).map((k) => (
            <button key={k} className={`chip ${kind === k ? 'on' : ''}`} aria-pressed={kind === k} onClick={() => setKind(k)}>
              {t(`finished.kind.${k}`)}
            </button>
          ))}
        </div>
      </div>

      {count ? (
        <div className="card-forest finished-year">
          {(
            [
              [String(count), t('finished.books', { count })],
              [pages ? pages.toLocaleString(getIntlLocale()) : '–', t('finished.pages')],
              [seconds ? duration(seconds) : '–', t('finished.time')]
            ] as const
          ).map(([v, l]) => (
            <div key={l} className="col">
              <span className="t-h1">{v}</span>
              <span className="t-label">{l}</span>
            </div>
          ))}
        </div>
      ) : (
        all && <p className="t-body c-secondary">{t('finished.empty')}</p>
      )}

      <div className="lib-grid">
        {list.map((b) => (
          <div key={`${b.kind}-${b.id}`} className="lib-item">
            <BookCover
              doc={{ id: b.id, title: b.title, author: b.author, cover: b.coverImage, missing: false }}
              color={b.coverColor ?? undefined}
              width={124}
              height={178}
              title={t('finished.itemA11y', { title: b.title, kind: t(`finished.kind.${b.kind}`), when: month(b.finishedAt) })}
              onClick={() =>
                b.kind === 'paper' ? go({ name: 'paper', id: b.id }) : b.onDevice ? openBook(b.id) : toast({ message: t('finished.elsewhere') })
              }
            />
            {b.rating ? <StarRating value={b.rating} size={14} /> : null}
            <span className="row t-caption c-secondary" style={{ gap: 4 }}>
              {b.kind === 'paper' ? <BookOpen size={13} aria-hidden /> : <MonitorSmartphone size={13} aria-hidden />}
              {`${t(`finished.kind.${b.kind}`).toLocaleLowerCase(getIntlLocale())} · ${month(b.finishedAt)}`}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}
