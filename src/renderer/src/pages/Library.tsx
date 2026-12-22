import { useMemo, useState } from 'react'
import { ArrowRight, BookOpen, CloudOff, CloudUpload, Download, Ellipsis, FolderOpen, FolderPlus, LoaderCircle, MapPin, Plus, Search, Trash2 } from 'lucide-react'
import type { Doc, PaperBook } from '@shared/types'
import { useApp } from '../app-context'
import { BookCover, Progress } from '../components/BookCover'
import { useDialog } from '../components/Dialog'
import { PaperBookForm } from '../components/PaperBookForm'
import { ActiveSessionCard, PaperCover, PaperTag } from '../components/paper'
import { useCloud } from '../lib/cloud'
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

/** Livro na estante: digital (PDF), de papel, ou digital que está só na Pinha Cloud (baixa ao abrir). */
type Item = { kind: 'digital'; doc: Doc } | { kind: 'cloud'; doc: Doc } | { kind: 'paper'; book: PaperBook }

const titleOf = (i: Item): string => (i.kind === 'paper' ? i.book.title : i.doc.title)
const authorOf = (i: Item): string | null => (i.kind === 'paper' ? i.book.author : i.doc.author)
const idOf = (i: Item): string => (i.kind === 'paper' ? i.book.id : i.doc.id)
const stateOf = (i: Item): State =>
  i.kind !== 'paper' ? docState(i.doc) : i.book.status === 'done' ? 'done' : i.book.status === 'want' ? 'new' : 'reading'
const recentOf = (i: Item): number => (i.kind !== 'paper' ? (i.doc.lastOpenedAt ?? i.doc.addedAt) : i.book.updatedAt)
const addedOf = (i: Item): number => (i.kind !== 'paper' ? i.doc.addedAt : i.book.addedAt)
/** Para os filtros, o livro da nuvem é digital como os outros. */
const kindOf = (i: Item): 'digital' | 'paper' => (i.kind === 'paper' ? 'paper' : 'digital')

export function LibraryPage({ docs }: { docs: Doc[] | undefined }): React.ReactNode {
  const { openBook, processing, toast, go } = useApp()
  const { t } = useI18n()
  const { importFiles, importFolder } = useImport()
  const dialog = useDialog()
  const { data: vocab } = useQuery('vocab', () => window.folio.vocab.list())
  const { data: paperBooks } = useQuery('paper', () => window.folio.paper.list())
  const cloud = useCloud()
  const inCloud = useMemo(() => new Set(cloud.storedDocIds), [cloud.storedDocIds])
  const keptOff = useMemo(() => new Set(cloud.mode === 'full' ? cloud.keptOffDocIds : []), [cloud.mode, cloud.keptOffDocIds])
  /** Livro com escolhas de nuvem: está nela, ou foi tirado e pode voltar. Sem isso, o menu é só "tirar da biblioteca". */
  const hasCloudChoice = (i: Item): boolean => i.kind === 'cloud' || (i.kind === 'digital' && (inCloud.has(i.doc.id) || keptOff.has(i.doc.id)))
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
    () => [
      ...(docs ?? []).map((doc): Item => ({ kind: 'digital', doc })),
      ...cloud.remote.map((doc): Item => ({ kind: 'cloud', doc })),
      ...(paperBooks ?? []).map((book): Item => ({ kind: 'paper', book }))
    ],
    [docs, cloud.remote, paperBooks]
  )
  const kindCounts = { digital: (docs ?? []).length + cloud.remote.length, paper: (paperBooks ?? []).length }
  // Digitais / Papel só aparecem quando há dos dois; sem os chips, nenhum filtro escondido fica valendo.
  const mixed = kindCounts.digital > 0 && kindCounts.paper > 0
  const kind: Kind = mixed ? kindChoice : 'all'
  const canFilterWords = kindCounts.digital > 0 && kind !== 'paper'
  const filter: Filter = filterChoice === 'words' && !canFilterWords ? 'all' : filterChoice
  const totals = {
    reading: all.filter((i) => stateOf(i) === 'reading').length,
    done: all.filter((i) => stateOf(i) === 'done').length
  }
  const ofKind = all.filter((i) => kind === 'all' || kindOf(i) === kind)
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

  /** Livro da nuvem: baixa e abre. O andamento aparece na própria capa. */
  const openFromCloud = async (d: Doc): Promise<void> => {
    try {
      const id = await window.folio.cloud.download(d.id)
      invalidate('docs')
      openBook(id)
    } catch (e) {
      await dialog.info({ title: t('cloud.error.title'), message: ipcErrorMessage(e) })
    }
  }

  const removeFromCloud = async (d: Doc): Promise<void> => {
    const ok = await dialog.confirm({
      kind: 'destructive',
      title: t('cloud.removeDialog.title', { title: d.title }),
      message: t('cloud.removeDialog.body'),
      confirm: t('cloud.removeDialog.confirm'),
      cancel: t('cloud.removeDialog.cancel')
    })
    if (!ok) return
    try {
      await window.folio.cloud.remove(d.id)
      toast({ message: t('cloud.removed', { title: d.title }) })
    } catch (e) {
      await dialog.info({ title: t('cloud.error.title'), message: ipcErrorMessage(e) })
    }
  }

  /** As opções de cada livro digital. Sem nuvem, a única é tirar da biblioteca, e vai direto à confirmação. */
  const options = async (i: Item): Promise<void> => {
    if (i.kind === 'paper') return
    const d = i.doc
    if (!hasCloudChoice(i)) return remove(d)
    const choice = await dialog.options({
      title: d.title,
      subtitle: d.author ?? undefined,
      options:
        i.kind === 'cloud'
          ? [
              { id: 'download', label: t('cloud.menu.download'), icon: Download },
              { id: 'cloud', label: t('cloud.menu.remove'), icon: CloudOff, destructive: true }
            ]
          : [
              keptOff.has(d.id)
                ? { id: 'keep', label: t('cloud.menu.keep'), icon: CloudUpload }
                : { id: 'cloud', label: t('cloud.menu.remove'), icon: CloudOff },
              { id: 'library', label: t('cloud.menu.removeFromLibrary'), icon: Trash2, destructive: true }
            ]
    })
    if (choice === 'download') await openFromCloud(d)
    else if (choice === 'cloud') await removeFromCloud(d)
    else if (choice === 'library') await remove(d)
    else if (choice === 'keep') await window.folio.cloud.keep(d.id)
  }

  const open = async (d: Doc): Promise<void> => {
    if (cloud.remote.some((r) => r.id === d.id)) return openFromCloud(d)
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
    if (i.kind === 'cloud') {
      const p = cloud.downloads[i.doc.id]
      return p === undefined ? t('cloud.onCloud') : t('cloud.downloading', { percent: Math.round(p * 100) })
    }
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
                  i.kind !== 'paper' ? (
                    <button key={i.doc.id} className="reading-card" onClick={() => void open(i.doc)}>
                      <BookCover doc={i.doc} width={84} height={121} cloud={i.kind === 'cloud'} downloading={cloud.downloads[i.doc.id]} />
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
                  {i.kind !== 'paper' ? (
                    <BookCover
                      doc={i.doc}
                      width={124}
                      height={178}
                      cloud={i.kind === 'cloud'}
                      downloading={cloud.downloads[i.doc.id]}
                      onClick={() => void open(i.doc)}
                    />
                  ) : (
                    <PaperCover book={i.book} width={124} height={178} onClick={() => go({ name: 'paper', id: i.book.id })} />
                  )}
                  {i.kind !== 'paper' && (
                    <button
                      className="icon-btn sm menu"
                      aria-label={t('library.options', { title: i.doc.title })}
                      title={hasCloudChoice(i) ? t('library.options', { title: i.doc.title }) : t('library.remove')}
                      onClick={() => void options(i)}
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
