import { useMemo, useState } from 'react'
import { ArrowRight, Ellipsis, FolderOpen, FolderPlus, LoaderCircle, MapPin, Plus, Search } from 'lucide-react'
import type { Doc } from '@shared/types'
import { useApp } from '../app-context'
import { BookCover, Progress } from '../components/BookCover'
import { invalidate, useQuery } from '../lib/store'
import { useImport } from '../lib/useImport'
import { useDialog } from '../components/Dialog'
import { ipcErrorMessage } from '../lib/format'
import { docState, progressOf, relativeTime } from '../lib/format'
import { getIntlLocale, useI18n } from '../i18n'
import emptyArt from '../assets/illustrations/reader-under-araucaria.webp'

type Filter = 'all' | 'reading' | 'new' | 'done' | 'words'
type Sort = 'recent' | 'title' | 'added'

export function LibraryPage({ docs }: { docs: Doc[] | undefined }): React.ReactNode {
  const { openBook, processing, toast } = useApp()
  const { t } = useI18n()
  const { importFiles, importFolder } = useImport()
  const dialog = useDialog()
  const { data: vocab } = useQuery('vocab', () => window.folio.vocab.list())
  const [filter, setFilter] = useState<Filter>('all')
  const [sort, setSort] = useState<Sort>('recent')
  const [q, setQ] = useState('')
  const list = docs ?? []

  const withWords = useMemo(() => {
    const s = new Set<string>()
    for (const v of vocab ?? []) for (const o of v.occurrences) if (o.documentId) s.add(o.documentId)
    return s
  }, [vocab])

  const counts = {
    all: list.length,
    reading: list.filter((d) => docState(d) === 'reading').length,
    new: list.filter((d) => docState(d) === 'new').length,
    done: list.filter((d) => docState(d) === 'done').length,
    words: list.filter((d) => withWords.has(d.id)).length
  }

  const shown = list
    .filter((d) => filter === 'all' || (filter === 'words' ? withWords.has(d.id) : docState(d) === filter))
    .filter((d) => !q || `${d.title} ${d.author ?? ''}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) =>
      sort === 'title'
        ? a.title.localeCompare(b.title, getIntlLocale())
        : sort === 'added'
          ? b.addedAt - a.addedAt
          : (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0) || b.addedAt - a.addedAt
    )
  const readingNow = list.filter((d) => docState(d) === 'reading').slice(0, 3)

  const open = async (d: Doc): Promise<void> => {
    if (!d.missing) return openBook(d.id)
    try {
      const doc = await window.folio.library.relocate(d.id)
      if (doc) {
        invalidate('docs')
        openBook(doc.id)
      }
    } catch (e) {
      await dialog.info({ title: t('relocate.failedTitle'), message: ipcErrorMessage(e) })
    }
  }

  const remove = async (d: Doc): Promise<void> => {
    const ok = await dialog.confirm({
      kind: 'destructive',
      title: t('library.removeDialog.title', { title: d.title }),
      message: t('library.removeDialog.body'),
      confirm: t('library.removeDialog.confirm'),
      cancel: t('library.removeDialog.cancel')
    })
    if (ok && (await window.folio.library.remove(d.id))) {
      invalidate('docs', 'stats')
      toast({ message: t('library.removed', { title: d.title }) })
    }
  }

  const FILTERS: [Filter, string][] = [
    ['all', t('library.filter.all', { count: counts.all })],
    ['reading', t('library.filter.reading', { count: counts.reading })],
    ['new', t('library.filter.new', { count: counts.new })],
    ['done', t('library.filter.done', { count: counts.done })],
    ['words', t('library.filter.words')]
  ]

  const statusOf = (d: Doc): string => {
    const st = docState(d)
    return st === 'done' ? t('library.statusDone') : st === 'new' ? t('library.statusNew') : `${Math.round(progressOf(d) * 100)}%`
  }

  return (
    <div className="screen">
      <div className="screen-head">
        <div className="titles">
          <h1 className="t-h1">{t('nav.library')}</h1>
          <span className="t-body c-secondary">
            {t('library.summary', { count: counts.all, reading: counts.reading, done: counts.done })}
          </span>
        </div>
        <div className="spacer" />
        {processing.title && (
          <span className="processing" title={processing.title} role="status">
            <LoaderCircle size={16} className="spin" aria-hidden />
            {t('library.processing', { done: processing.done + 1, total: processing.total })}
          </span>
        )}
        <label className="search-field" style={{ width: 340 }}>
          <Search />
          <input placeholder={t('library.search')} aria-label={t('library.search')} value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <button className="btn btn-secondary" onClick={() => void importFolder()}>
          <FolderOpen /> {t('shell.importFolder')}
        </button>
        <button className="btn btn-primary" onClick={() => void importFiles()}>
          <Plus /> {t('shell.openPdf')}
        </button>
      </div>

      {!list.length && docs ? (
        <div className="card empty" style={{ flex: 1 }}>
          <img className="art" src={emptyArt} alt="" width={240} height={240} />
          <h2 className="t-h2">{t('library.emptyTitle')}</h2>
          <p className="t-body">{t('library.emptyBody')}</p>
        </div>
      ) : (
        <>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }} role="group" aria-label={t('library.filterLabel')}>
            {FILTERS.map(([f, label]) => (
              <button key={f} className={`chip ${filter === f ? 'on' : ''}`} aria-pressed={filter === f} onClick={() => setFilter(f)}>
                {label}
              </button>
            ))}
            <div className="spacer" />
            <label className="row t-label c-secondary" style={{ gap: 6 }}>
              {t('library.sort')}
              <select className="sort-select" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                <option value="recent">{t('library.sort.recent')}</option>
                <option value="added">{t('library.sort.added')}</option>
                <option value="title">{t('library.sort.title')}</option>
              </select>
            </label>
          </div>

          {filter === 'all' && !q && readingNow.length > 0 && (
            <>
              <h2 className="t-h2">{t('library.readingNow')}</h2>
              <div className="reading-now">
                {readingNow.map((d) => (
                  <button key={d.id} className="reading-card" onClick={() => void open(d)}>
                    <BookCover doc={d} width={84} height={121} />
                    <span className="col" style={{ flex: 1, minWidth: 0, gap: 6 }}>
                      <span className="t-h3 ellipsis">{d.title}</span>
                      <span className="t-caption c-secondary ellipsis">
                        {d.author ?? t('shell.unknownAuthor')} · {relativeTime(d.position?.updatedAt)}
                      </span>
                      <span className="spacer" />
                      <Progress value={progressOf(d)} width="100%" />
                      <span className="t-caption c-secondary">
                        {t('shell.pageOf', { page: d.position?.page ?? 1, total: d.pageCount ?? '?' })}
                      </span>
                      <span className="row link" style={{ gap: 6 }}>
                        {t('library.continue')} <ArrowRight size={16} aria-hidden />
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}

          <h2 className="t-h2">{filter === 'all' && !q ? t('library.allBooks') : t('library.results')}</h2>
          {shown.length ? (
            <div className="lib-grid">
              {shown.map((d) => (
                <div key={d.id} className="lib-item">
                  <BookCover doc={d} width={124} height={178} onClick={() => void open(d)} />
                  <button className="icon-btn sm menu" aria-label={t('library.options', { title: d.title })} title={t('library.remove')} onClick={() => void remove(d)}>
                    <Ellipsis />
                  </button>
                  <span className="name" title={d.title}>
                    {d.title}
                  </span>
                  {d.missing ? (
                    <button className="row link" style={{ gap: 4, alignSelf: 'flex-start' }} onClick={() => void open(d)}>
                      <MapPin size={14} aria-hidden /> {t('library.locate')}
                    </button>
                  ) : (
                    <span className={`t-caption ${docState(d) === 'done' ? 'c-success' : 'c-secondary'}`}>{statusOf(d)}</span>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="t-body c-secondary">{t('library.empty')}</p>
          )}

          <div className="spacer" />
          <div className="dropzone">
            <FolderPlus size={20} aria-hidden />
            <span className="t-body">{t('library.dropzone')}</span>
            <button className="link" onClick={() => void importFolder()}>
              {t('library.dropzoneLink')}
            </button>
          </div>
        </>
      )}
    </div>
  )
}
