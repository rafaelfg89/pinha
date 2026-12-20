import { useMemo, useState } from 'react'
import { ArrowRight, ChevronDown, Ellipsis, FolderOpen, FolderPlus, LoaderCircle, MapPin, Search } from 'lucide-react'
import type { Doc } from '@shared/types'
import { useApp } from '../app-context'
import { BookCover, Progress } from '../components/BookCover'
import { invalidate, useQuery } from '../lib/store'
import { useImport } from '../lib/useImport'
import { docState, progressOf, relativeTime } from '../lib/format'
import { getIntlLocale, useI18n } from '../i18n'

type Filter = 'all' | 'reading' | 'new' | 'done' | 'words'
type Sort = 'recent' | 'title' | 'added'

export function LibraryPage({ docs }: { docs: Doc[] | undefined }): React.ReactNode {
  const { openBook, processing, toast } = useApp()
  const { t } = useI18n()
  const { importFiles, importFolder } = useImport()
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
      toast({ message: (e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') })
    }
  }

  const remove = async (d: Doc): Promise<void> => {
    if (await window.folio.library.remove(d.id)) {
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

  return (
    <div className="screen">
      <div className="row" style={{ alignItems: 'flex-end', gap: 12 }}>
        <div className="col" style={{ gap: 4 }}>
          <h1 className="t-display-xl" style={{ margin: 0 }}>
            {t('nav.library')}
          </h1>
          <span className="t-body-m c-secondary">
            {t('library.summary', { count: counts.all, reading: counts.reading, done: counts.done })}
          </span>
        </div>
        <div className="spacer" />
        {processing.title && (
          <span className="processing" title={processing.title}>
            <LoaderCircle size={14} className="spin" />
            {t('library.processing', { done: processing.done + 1, total: processing.total })}
          </span>
        )}
        <label className="search-field" style={{ width: 300 }}>
          <Search />
          <input
            placeholder={t('library.search')}
            aria-label={t('library.search')}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <button className="btn btn-secondary" onClick={() => void importFolder()}>
          <FolderOpen /> {t('shell.importFolder')}
        </button>
        <button className="btn btn-primary" onClick={() => void importFiles()}>
          <FolderPlus /> {t('shell.openPdf')}
        </button>
      </div>

      <div className="row" style={{ gap: 8 }}>
        {FILTERS.map(([f, label]) => (
          <button key={f} className={`tag ${filter === f ? 'tag-accent' : ''}`} onClick={() => setFilter(f)}>
            {label}
          </button>
        ))}
        <div className="spacer" />
        <label className="row t-label-m c-secondary" style={{ gap: 6 }}>
          {t('library.sort')}
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as Sort)}
            style={{ border: 0, background: 'transparent', color: 'var(--text-secondary)', outline: 0 }}
          >
            <option value="recent">{t('library.sort.recent')}</option>
            <option value="added">{t('library.sort.added')}</option>
            <option value="title">{t('library.sort.title')}</option>
          </select>
          <ChevronDown size={14} style={{ display: 'none' }} />
        </label>
      </div>

      {filter === 'all' && !q && readingNow.length > 0 && (
        <>
          <span className="t-label-s c-tertiary">{t('library.readingNow')}</span>
          <div className="reading-now">
            {readingNow.map((d) => (
              <button key={d.id} className="reading-card" onClick={() => void open(d)}>
                <BookCover doc={d} width={84} height={122} />
                <div className="col" style={{ flex: 1, minWidth: 0, justifyContent: 'space-between' }}>
                  <div>
                    <div className="t-heading-m" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {d.title}
                    </div>
                    <div className="t-body-s c-secondary">
                      {d.author ?? t('shell.unknownAuthor')} · {relativeTime(d.position?.updatedAt)}
                    </div>
                  </div>
                  <div className="row" style={{ gap: 10 }}>
                    <Progress value={progressOf(d)} width={120} />
                    <span className="t-body-s c-tertiary">
                      {t('shell.pageOf', { page: d.position?.page ?? 1, total: d.pageCount ?? '?' })}
                    </span>
                  </div>
                  <span className="row link" style={{ gap: 6 }}>
                    {t('library.continue')} <ArrowRight size={16} />
                  </span>
                </div>
              </button>
            ))}
          </div>
        </>
      )}

      <span className="t-label-s c-tertiary">{filter === 'all' && !q ? t('library.allBooks') : t('library.results')}</span>
      {shown.length ? (
        <div className="lib-grid">
          {shown.map((d) => {
            const st = docState(d)
            return (
              <div key={d.id} className="lib-item">
                <BookCover doc={d} width={128} height={186} onClick={() => void open(d)} />
                <button
                  className="icon-btn sm menu"
                  aria-label={t('library.options', { title: d.title })}
                  title={t('library.remove')}
                  onClick={() => void remove(d)}
                >
                  <Ellipsis />
                </button>
                <span className="name" title={d.title}>
                  {d.title}
                </span>
                <span className="row" style={{ gap: 8 }}>
                  {d.missing ? (
                    <button className="row link t-body-s" style={{ gap: 4 }} onClick={() => void open(d)}>
                      <MapPin size={12} /> {t('library.locate')}
                    </button>
                  ) : (
                    <>
                      {st === 'reading' && <Progress value={progressOf(d)} width={56} height={4} />}
                      <span className={`t-body-s ${st === 'done' ? 'c-success' : 'c-tertiary'}`}>
                        {st === 'done'
                          ? t('library.statusDone')
                          : st === 'new'
                            ? t('library.statusNew')
                            : `${Math.round(progressOf(d) * 100)}%`}
                      </span>
                    </>
                  )}
                </span>
              </div>
            )
          })}
        </div>
      ) : (
        <p className="t-body-m c-secondary">{t('library.empty')}</p>
      )}

      <div className="spacer" />
      <div className="dropzone">
        <FolderPlus size={20} />
        <span className="t-body-m">{t('library.dropzone')}</span>
        <button className="link" onClick={() => void importFolder()}>
          {t('library.dropzoneLink')}
        </button>
      </div>
    </div>
  )
}
