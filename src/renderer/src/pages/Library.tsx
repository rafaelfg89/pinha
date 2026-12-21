import { useMemo, useState } from 'react'
import { ArrowRight, BookOpen, Ellipsis, FolderOpen, FolderPlus, LoaderCircle, MapPin, Plus, Search } from 'lucide-react'
import type { Doc, PaperBook } from '@shared/types'
import { useApp } from '../app-context'
import { BookCover, Progress } from '../components/BookCover'
import { useDialog } from '../components/Dialog'
import { PaperBookForm } from '../components/PaperBookForm'
import { ActiveSessionCard, PaperCover, PaperTag } from '../components/paper'
import { invalidate, useQuery } from '../lib/store'
import { useImport } from '../lib/useImport'
import { docState, ipcErrorMessage, plural, progressOf, relativeTime } from '../lib/format'
import { getIntlLocale, useI18n } from '../i18n'
import { paperProgress } from './PaperBook'
import emptyArt from '../assets/illustrations/reader-under-araucaria.webp'

type Filter = 'all' | 'reading' | 'new' | 'done' | 'words'
type Kind = 'all' | 'digital' | 'paper'
type Sort = 'recent' | 'title' | 'added'
type State = 'reading' | 'new' | 'done'

/** Livro na estante: digital (PDF) ou de papel. */
type Item = { kind: 'digital'; doc: Doc } | { kind: 'paper'; book: PaperBook }

const titleOf = (i: Item): string => (i.kind === 'digital' ? i.doc.title : i.book.title)
const authorOf = (i: Item): string | null => (i.kind === 'digital' ? i.doc.author : i.book.author)
const idOf = (i: Item): string => (i.kind === 'digital' ? i.doc.id : i.book.id)
const stateOf = (i: Item): State =>
  i.kind === 'digital' ? docState(i.doc) : i.book.status === 'done' ? 'done' : i.book.status === 'want' ? 'new' : 'reading'
const recentOf = (i: Item): number => (i.kind === 'digital' ? (i.doc.lastOpenedAt ?? i.doc.addedAt) : i.book.updatedAt)
const addedOf = (i: Item): number => (i.kind === 'digital' ? i.doc.addedAt : i.book.addedAt)

export function LibraryPage({ docs }: { docs: Doc[] | undefined }): React.ReactNode {
  const { openBook, processing, toast, go } = useApp()
  const { t } = useI18n()
  const { importFiles, importFolder } = useImport()
  const dialog = useDialog()
  const { data: vocab } = useQuery('vocab', () => window.folio.vocab.list())
  const { data: paperBooks } = useQuery('paper', () => window.folio.paper.list())
  const [filterChoice, setFilter] = useState<Filter>('all')
  const [kindChoice, setKindChoice] = useState<Kind>('all')
  const [sort, setSort] = useState<Sort>('recent')
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)

  const withWords = useMemo(() => {
    const s = new Set<string>()
    for (const v of vocab ?? []) for (const o of v.occurrences) if (o.documentId) s.add(o.documentId)
    return s
  }, [vocab])

  const all: Item[] = useMemo(
    () => [...(docs ?? []).map((doc): Item => ({ kind: 'digital', doc })), ...(paperBooks ?? []).map((book): Item => ({ kind: 'paper', book }))],
    [docs, paperBooks]
  )
  const kindCounts = { digital: (docs ?? []).length, paper: (paperBooks ?? []).length }
  // Digitais / Papel só aparecem quando há dos dois; sem os chips, nenhum filtro escondido fica valendo.
  const mixed = kindCounts.digital > 0 && kindCounts.paper > 0
  const kind: Kind = mixed ? kindChoice : 'all'
  const canFilterWords = kindCounts.digital > 0 && kind !== 'paper'
  const filter: Filter = filterChoice === 'words' && !canFilterWords ? 'all' : filterChoice
  const totals = {
    reading: all.filter((i) => stateOf(i) === 'reading').length,
    done: all.filter((i) => stateOf(i) === 'done').length
  }
  const ofKind = all.filter((i) => kind === 'all' || i.kind === kind)
  const counts = {
    all: ofKind.length,
    reading: ofKind.filter((i) => stateOf(i) === 'reading').length,
    new: ofKind.filter((i) => stateOf(i) === 'new').length,
    done: ofKind.filter((i) => stateOf(i) === 'done').length
  }

  const shown = ofKind
    .filter((i) => filter === 'all' || (filter === 'words' ? i.kind === 'digital' && withWords.has(i.doc.id) : stateOf(i) === filter))
    .filter((i) => !q || `${titleOf(i)} ${authorOf(i) ?? ''}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) =>
      sort === 'title'
        ? titleOf(a).localeCompare(titleOf(b), getIntlLocale())
        : sort === 'added'
          ? addedOf(b) - addedOf(a)
          : recentOf(b) - recentOf(a)
    )
  const readingNow = ofKind.filter((i) => stateOf(i) === 'reading').sort((a, b) => recentOf(b) - recentOf(a)).slice(0, 3)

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
    ...(canFilterWords ? ([['words', t('library.filter.words')]] as [Filter, string][]) : [])
  ]

  const month = (ts: number | null): string => (ts ? new Date(ts).toLocaleDateString(getIntlLocale(), { month: 'short' }).replace('.', '') : '')
  const statusOf = (i: Item): string => {
    if (i.kind === 'paper') {
      const b = i.book
      if (b.status === 'done') return `${t('paper.status.done')} · ${month(b.finishedAt)}`
      if (b.status === 'want') return t('paper.status.want')
      return b.pageCount && b.currentPage ? `${Math.round(paperProgress(b) * 100)}%` : t('paper.status.reading')
    }
    const st = docState(i.doc)
    return st === 'done' ? t('library.statusDone') : st === 'new' ? t('library.statusNew') : `${Math.round(progressOf(i.doc) * 100)}%`
  }
  const loaded = docs && paperBooks

  return (
    <div className="screen">
      <div className="lib-head">
        <h1 className="t-h1">{t('nav.library')}</h1>
        <div className="lib-actions">
          <label className="search-field">
            <Search />
            <input placeholder={t('library.search')} aria-label={t('library.search')} value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <button className="btn btn-secondary" onClick={() => setAdding(true)}>
            <BookOpen /> {t('paper.addButton')}
          </button>
          <button className="icon-btn outline lib-import" aria-label={t('shell.importFolder')} title={t('shell.importFolder')} onClick={() => void importFolder()}>
            <FolderOpen />
          </button>
          <button className="btn btn-primary" onClick={() => void importFiles()}>
            <Plus /> {t('shell.openPdf')}
          </button>
        </div>
        {all.length > 0 && (
          <div className="lib-summary t-body c-secondary">
            <span>
              {[
                plural(all.length, 'library.count.books'),
                totals.reading > 0 ? plural(totals.reading, 'library.count.reading') : null,
                kindCounts.paper > 0 ? plural(kindCounts.paper, 'library.count.paper') : null
              ]
                .filter(Boolean)
                .join(' · ')}
              {totals.done > 0 && (
                <>
                  {' · '}
                  <button className="link" title={t('library.finishedLink')} onClick={() => go({ name: 'finished' })}>
                    {plural(totals.done, 'library.count.done')}
                  </button>
                </>
              )}
            </span>
            {processing.title && (
              <span className="processing" title={processing.title} role="status">
                <LoaderCircle size={16} className="spin" aria-hidden />
                {t('library.processing', { done: processing.done + 1, total: processing.total })}
              </span>
            )}
          </div>
        )}
      </div>

      <ActiveSessionCard />

      {!all.length && loaded ? (
        <div className="card empty" style={{ flex: 1 }}>
          <img className="art" src={emptyArt} alt="" width={240} height={240} />
          <h2 className="t-h2">{t('library.emptyTitle')}</h2>
          <p className="t-body">{t('library.emptyBody')}</p>
        </div>
      ) : (
        <>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            {mixed && (
              <>
                <div className="row" style={{ gap: 8 }} role="group" aria-label={t('library.kindLabel')}>
                  {(['digital', 'paper'] as const).map((k) => (
                    <button key={k} className={`chip ${kind === k ? 'on' : ''}`} aria-pressed={kind === k} onClick={() => setKindChoice(kind === k ? 'all' : k)}>
                      {t(`library.kind.${k}`, { count: kindCounts[k] })}
                    </button>
                  ))}
                </div>
                <span className="vdiv" aria-hidden />
              </>
            )}
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }} role="group" aria-label={t('library.filterLabel')}>
              {FILTERS.map(([f, label]) => (
                <button key={f} className={`chip ${filter === f ? 'on' : ''}`} aria-pressed={filter === f} onClick={() => setFilter(f)}>
                  {label}
                </button>
              ))}
            </div>
          </div>

          {filter === 'all' && !q && readingNow.length > 0 && (
            <>
              <h2 className="t-h2">{t('library.readingNow')}</h2>
              <div className="reading-now">
                {readingNow.map((i) =>
                  i.kind === 'digital' ? (
                    <button key={i.doc.id} className="reading-card" onClick={() => void open(i.doc)}>
                      <BookCover doc={i.doc} width={84} height={121} />
                      <span className="col" style={{ flex: 1, minWidth: 0, gap: 6 }}>
                        <span className="t-h3 ellipsis">{i.doc.title}</span>
                        <span className="t-caption c-secondary ellipsis">
                          {i.doc.author ?? t('shell.unknownAuthor')} · {relativeTime(i.doc.position?.updatedAt)}
                        </span>
                        <span className="spacer" />
                        <Progress value={progressOf(i.doc)} width="100%" />
                        <span className="t-caption c-secondary">
                          {t('shell.pageOf', { page: i.doc.position?.page ?? 1, total: i.doc.pageCount ?? '?' })}
                        </span>
                        <span className="row link" style={{ gap: 6 }}>
                          {t('library.continue')} <ArrowRight size={16} aria-hidden />
                        </span>
                      </span>
                    </button>
                  ) : (
                    <button key={i.book.id} className="reading-card" onClick={() => go({ name: 'paper', id: i.book.id })}>
                      <PaperCover book={i.book} width={84} height={121} />
                      <span className="col" style={{ flex: 1, minWidth: 0, gap: 6 }}>
                        <PaperTag />
                        <span className="t-h3 ellipsis">{i.book.title}</span>
                        <span className="t-caption c-secondary ellipsis">{i.book.author ?? t('shell.unknownAuthor')}</span>
                        <span className="spacer" />
                        <Progress value={paperProgress(i.book)} width="100%" />
                        <span className="row link" style={{ gap: 6 }}>
                          {t('paper.start')} <ArrowRight size={16} aria-hidden />
                        </span>
                      </span>
                    </button>
                  )
                )}
              </div>
            </>
          )}

          <div className="section-head">
            <h2 className="t-h2">{filter === 'all' && !q ? t('library.allBooks') : t('library.results')}</h2>
            <label className="row t-label c-secondary" style={{ gap: 6 }}>
              {t('library.sort')}
              <select className="sort-select" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                <option value="recent">{t('library.sort.recent')}</option>
                <option value="added">{t('library.sort.added')}</option>
                <option value="title">{t('library.sort.title')}</option>
              </select>
            </label>
          </div>
          {shown.length ? (
            <div className="lib-grid">
              {shown.map((i) => (
                <div key={`${i.kind}-${idOf(i)}`} className={`lib-item ${i.kind === 'paper' ? 'paper' : ''}`}>
                  {i.kind === 'digital' ? (
                    <BookCover doc={i.doc} width={124} height={178} onClick={() => void open(i.doc)} />
                  ) : (
                    <PaperCover book={i.book} width={124} height={178} onClick={() => go({ name: 'paper', id: i.book.id })} />
                  )}
                  {i.kind === 'digital' && (
                    <button
                      className="icon-btn sm menu"
                      aria-label={t('library.options', { title: i.doc.title })}
                      title={t('library.remove')}
                      onClick={() => void remove(i.doc)}
                    >
                      <Ellipsis />
                    </button>
                  )}
                  <span className="name" title={titleOf(i)}>
                    {titleOf(i)}
                  </span>
                  {i.kind === 'digital' && i.doc.missing ? (
                    <button className="row link" style={{ gap: 4, alignSelf: 'flex-start' }} onClick={() => void open(i.doc)}>
                      <MapPin size={14} aria-hidden /> {t('library.locate')}
                    </button>
                  ) : (
                    <span className={`t-caption row ${stateOf(i) === 'done' ? 'c-success' : 'c-secondary'}`} style={{ gap: 4, minWidth: 0 }}>
                      {i.kind === 'paper' && <BookOpen size={13} style={{ flex: 'none' }} aria-hidden />}
                      <span className="ellipsis">{i.kind === 'paper' ? `${t('paper.tag')} · ${statusOf(i)}` : statusOf(i)}</span>
                    </span>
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

      {adding && (
        <PaperBookForm
          onClose={() => setAdding(false)}
          onSaved={(b) => {
            setAdding(false)
            if (b.status !== 'done') go({ name: 'paper', id: b.id })
          }}
        />
      )}
    </div>
  )
}
