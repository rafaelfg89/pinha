import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, ArrowUpRight, BookOpen, Bookmark, Copy, Download, Quote, Search, Trash, Volume2 } from 'lucide-react'
import type { ContextResult, VocabItem, VocabStatus } from '@shared/types'
import { useApp, type SavedTab } from '../app-context'
import { invalidate, useQuery } from '../lib/store'
import { plural, posLabel, relativeTime } from '../lib/format'
import { pronounce } from '../lib/speech'
import { t as tGlobal, useI18n } from '../i18n'
import { PrimaryButton } from '../components/PrimaryButton'
import { WordCard } from '../components/WordCard'
import emptyArt from '../assets/illustrations/forest-books.webp'
import ribbonArt from '../assets/illustrations/person-ribbon.webp'

const statusLabel = (s: VocabStatus): string => tGlobal(`saved.status.${s}`)

function Marked({ text }: { text: string }): React.ReactNode {
  return (
    <>
      {text.split(/«|»/).map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : <span key={i}>{p}</span>))}
    </>
  )
}

function groupLabel(ts: number): string {
  const days = (Date.now() - ts) / 86400000
  if (days < 7) return tGlobal('saved.group.thisWeek')
  if (days < 14) return tGlobal('saved.group.lastWeek')
  if (days < 31) return tGlobal('saved.group.thisMonth')
  return tGlobal('saved.group.older')
}

function exportCsv(items: VocabItem[]): void {
  const esc = (s: string | null | undefined): string => `"${(s ?? '').replace(/"/g, '""')}"`
  const rows = [
    ['term', 'ipa', 'translation', 'meaning', 'sentence', 'book', 'page', 'status'].map((c) => tGlobal(`saved.csv.${c}`)).join(','),
    ...items.map((v) =>
      [
        esc(v.term),
        esc(v.ipa),
        esc(v.translation),
        esc(v.entry?.meanings[0]?.definitions[0]?.definition),
        esc(v.occurrences[0]?.sentence),
        esc(v.occurrences[0]?.title),
        v.occurrences[0]?.page ?? '',
        esc(statusLabel(v.status))
      ].join(',')
    )
  ]
  const blob = new Blob(['﻿' + rows.join('\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = tGlobal('saved.csv.filename')
  a.click()
  URL.revokeObjectURL(a.href)
}

export function Saved({ initialTab, initialTerm }: { initialTab?: SavedTab; initialTerm?: string }): React.ReactNode {
  const { openBook, toast } = useApp()
  const { t } = useI18n()
  const [tab, setTab] = useState<SavedTab>(initialTab ?? 'words')
  const { data: vocab } = useQuery('vocab', () => window.folio.vocab.list())
  const { data: bookmarks } = useQuery('bookmarks', () => window.folio.bookmarks.list())
  const { data: highlights } = useQuery('highlights', () => window.folio.highlights.list())
  const [filter, setFilter] = useState<'all' | VocabStatus>('all')
  const [q, setQ] = useState('')
  const [selTerm, setSelTerm] = useState<string | undefined>(initialTerm)
  const [ctx, setCtx] = useState<ContextResult | null>(null)

  const words = useMemo(
    () =>
      (vocab ?? [])
        .filter((v) => filter === 'all' || v.status === filter)
        .filter((v) => !q || `${v.term} ${v.translation ?? ''}`.toLowerCase().includes(q.toLowerCase())),
    [vocab, filter, q]
  )
  const sel = vocab?.find((v) => v.term === selTerm) ?? words[0]

  useEffect(() => {
    setCtx(null)
    if (sel) void window.folio.dictionary.contexts(sel.term).then(setCtx)
  }, [sel?.term])

  const setStatus = async (v: VocabItem, s: VocabStatus): Promise<void> => {
    await window.folio.vocab.setStatus(v.id, s)
    invalidate('vocab', 'stats')
  }
  const removeWord = async (v: VocabItem): Promise<void> => {
    await window.folio.vocab.remove(v.id)
    invalidate('vocab', 'stats')
    toast({ message: t('saved.words.removed', { term: v.term }) })
  }

  const groups: [string, VocabItem[]][] = []
  for (const w of words) {
    const g = groupLabel(w.createdAt)
    const last = groups[groups.length - 1]
    if (last && last[0] === g) last[1].push(w)
    else groups.push([g, [w]])
  }

  const total = vocab?.length ?? 0
  const tabs = (
    <div className="segmented sm" role="group" aria-label={t('saved.tabs.label')}>
      {(
        [
          ['words', t('saved.tab.words'), vocab?.length],
          ['pages', t('saved.tab.pages'), bookmarks?.length],
          ['quotes', t('saved.tab.quotes'), highlights?.length]
        ] as const
      ).map(([k, l, n]) => (
        <button key={k} className={tab === k ? 'on' : ''} aria-pressed={tab === k} onClick={() => setTab(k)}>
          {l} <span className="count">{n ?? 0}</span>
        </button>
      ))}
    </div>
  )
  const header = (
    <div className="col" style={{ gap: 12 }}>
      <h1 className="t-h1">{t('saved.title')}</h1>
      <p className="t-hand c-ember">{total ? plural(total, 'saved.subtitle') : t('saved.subtitleEmpty')}</p>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {tabs}
        {tab === 'words' && !!vocab?.length && (
          <button className="btn btn-text btn-sm" onClick={() => exportCsv(vocab)}>
            <Download /> {t('saved.exportCsv')}
          </button>
        )}
      </div>
    </div>
  )

  if (tab === 'words' && vocab && vocab.length) {
    return (
      <div className="saved-layout">
        <div className="saved-list">
          {header}
          <label className="search-field">
            <Search />
            <input
              placeholder={t('saved.words.filterPlaceholder')}
              aria-label={t('saved.words.filterPlaceholder')}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
          <div className="row" style={{ gap: 8 }} role="group" aria-label={t('saved.filter.label')}>
            {(['all', 'learning', 'known'] as const).map((f) => (
              <button key={f} className={`chip ${filter === f ? 'on' : ''}`} aria-pressed={filter === f} onClick={() => setFilter(f)}>
                {t(`saved.filter.${f}`)}
              </button>
            ))}
          </div>
          <div className="items">
            {groups.map(([g, list]) => (
              <div key={g} className="col" style={{ gap: 12 }}>
                {groups.length > 1 && <span className="t-overline c-secondary group-label">{g}</span>}
                {list.map((v) => (
                  <WordCard key={v.id} item={v} selected={sel?.id === v.id} onSelect={() => setSelTerm(v.term)} />
                ))}
              </div>
            ))}
            {!words.length && <p className="t-body c-secondary">{t('saved.words.noMatch')}</p>}
          </div>
        </div>

        <div className="saved-panes">
          {sel && (
            <section className="saved-detail" aria-label={sel.term}>
              <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
                <h2 className="t-display">{sel.entry?.headword ?? sel.term}</h2>
                <span className={`tag ${sel.status === 'known' ? 'tag-success' : 'tag-ember'}`}>{t(`saved.status.${sel.status}`)}</span>
                {sel.entry?.meanings[0] && <span className="tag">{posLabel(sel.entry.meanings[0].partOfSpeech)}</span>}
                <div className="spacer" />
                <button
                  className="icon-btn"
                  aria-label={t('saved.detail.copy')}
                  title={t('saved.detail.copy')}
                  onClick={() => {
                    void navigator.clipboard.writeText([sel.term, sel.ipa, sel.translation].filter(Boolean).join(' — '))
                    toast({ message: t('saved.detail.copied') })
                  }}
                >
                  <Copy />
                </button>
                <button className="icon-btn" aria-label={t('saved.detail.remove')} title={t('saved.detail.remove')} onClick={() => void removeWord(sel)}>
                  <Trash />
                </button>
              </div>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                {sel.ipa && <span className="t-body c-secondary">{sel.ipa}</span>}
                <button className="audio-btn lg dark" aria-label={t('saved.detail.listenUs')} onClick={() => pronounce(sel.entry, sel.term, 'us')}>
                  <Volume2 /> US
                </button>
                <button className="audio-btn lg" aria-label={t('saved.detail.listenUk')} onClick={() => pronounce(sel.entry, sel.term, 'uk')}>
                  <Volume2 /> UK
                </button>
                <button className="audio-btn lg" aria-label={t('saved.detail.slow')} onClick={() => pronounce(sel.entry, sel.term, 'us', 0.5)}>
                  0.5×
                </button>
              </div>

              {sel.translation && (
                <div className="translation" style={{ padding: 14 }}>
                  <div className="col" style={{ gap: 2 }}>
                    <span className="label">{t('saved.detail.translation')}</span>
                    <span className="t-h3">{sel.translation}</span>
                  </div>
                </div>
              )}

              <span className="t-overline c-secondary">{t('saved.detail.meaning')}</span>
              {sel.entry?.meanings.length ? (
                sel.entry.meanings.slice(0, 3).map((m) => (
                  <div key={m.partOfSpeech} className="col" style={{ gap: 8 }}>
                    {sel.entry!.meanings.length > 1 && (
                      <span className="tag" style={{ alignSelf: 'flex-start' }}>
                        {posLabel(m.partOfSpeech)}
                      </span>
                    )}
                    {m.definitions.slice(0, 3).map((d, i) => (
                      <div className="def" key={i}>
                        <span className="n">{i + 1}</span>
                        <div className="col" style={{ gap: 4 }}>
                          <span className="t-body">{d.definition}</span>
                          {d.example && <span className="t-example c-secondary">“{d.example}”</span>}
                        </div>
                      </div>
                    ))}
                    {m.synonyms.length > 0 && (
                      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                        <span className="t-caption c-secondary">{t('saved.detail.synonyms')}</span>
                        {m.synonyms.slice(0, 6).map((s) => (
                          <span key={s} className="tag">
                            {s}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              ) : (
                <span className="t-body c-secondary">{t('saved.detail.noDefinition')}</span>
              )}

              {sel.occurrences[0] && (
                <>
                  <span className="t-overline c-secondary">{t('saved.detail.whereFound')}</span>
                  {sel.occurrences.slice(0, 3).map((o, i) => (
                    <div key={o.id} className="occurrence">
                      <div className="text">
                        {o.sentence && <span className="t-body">“{o.sentence}”</span>}
                        <span className="t-caption c-secondary">
                          {t('saved.detail.occurrence', {
                            title: o.title ?? t('saved.detail.bookRemoved'),
                            page: o.page ?? '',
                            when: relativeTime(o.createdAt)
                          })}
                        </span>
                      </div>
                      {i === 0 && o.documentId && (
                        <button className="btn btn-secondary" onClick={() => openBook(o.documentId!, o.page ?? 1)}>
                          {t('saved.detail.goToPage', { page: o.page ?? 1 })} <ArrowRight />
                        </button>
                      )}
                    </div>
                  ))}
                </>
              )}

              <div className="section-head" style={{ marginTop: 4 }}>
                <span className="t-overline c-secondary">{t('saved.detail.otherContexts')}</span>
                <span className="t-label c-ember">{ctx ? plural(ctx.total, 'saved.detail.occurrences') : '…'}</span>
              </div>
              <div className="ctx-grid">
                {ctx?.hits.slice(0, 6).map((h, i) => (
                  <button key={i} className="ctx" onClick={() => openBook(h.documentId, h.page)}>
                    <div className="col" style={{ gap: 4, flex: 1 }}>
                      <span className="t-example">
                        <Marked text={h.snippet} />
                      </span>
                      <span className="t-caption c-secondary">{t('saved.detail.contextSource', { title: h.title, page: h.page })}</span>
                    </div>
                    <ArrowUpRight />
                  </button>
                ))}
                {ctx && !ctx.hits.length && <span className="t-body c-secondary">{t('saved.detail.noContexts')}</span>}
              </div>

              <div className="spacer" />
              <div className="state-row">
                {sel.status !== 'known' ? (
                  <PrimaryButton wide arrow={false} onClick={() => void setStatus(sel, 'known')}>
                    {t('saved.detail.markKnown')}
                  </PrimaryButton>
                ) : (
                  <button className="btn btn-secondary btn-wide" onClick={() => void setStatus(sel, 'learning')}>
                    {t('saved.detail.backToLearning')}
                  </button>
                )}
                {sel.status === 'new' && (
                  <button className="btn btn-text" onClick={() => void setStatus(sel, 'learning')}>
                    {t('saved.detail.markLearning')}
                  </button>
                )}
                <span className="t-label c-secondary">{t('saved.detail.lookups', { count: sel.lookupCount, when: relativeTime(sel.createdAt) })}</span>
              </div>
            </section>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="screen">
      {header}

      {tab === 'words' && vocab && (
        <div className="card empty" style={{ flex: 1 }}>
          <img className="art" src={emptyArt} alt="" width={220} height={220} />
          <h2 className="t-h2">{t('saved.words.emptyTitle')}</h2>
          <p className="t-body">{t('saved.words.emptyBody')}</p>
        </div>
      )}

      {tab === 'pages' && (
        <div className="col" style={{ gap: 12 }}>
          {bookmarks?.length ? (
            bookmarks.map((b) => (
              <div key={b.id} className="list-card">
                <Bookmark size={20} aria-hidden />
                <div className="col" style={{ flex: 1, minWidth: 0 }}>
                  <span className="t-body-strong">{t('saved.pages.item', { title: b.title, page: b.page })}</span>
                  <span className="t-caption c-secondary">{t('saved.pages.savedAt', { when: relativeTime(b.createdAt) })}</span>
                </div>
                <button className="btn btn-secondary btn-sm" onClick={() => openBook(b.documentId, b.page)}>
                  {t('saved.pages.goToPage')} <ArrowRight />
                </button>
                <button
                  className="icon-btn"
                  aria-label={t('saved.pages.remove')}
                  onClick={async () => {
                    await window.folio.bookmarks.remove(b.id)
                    invalidate('bookmarks')
                  }}
                >
                  <Trash />
                </button>
              </div>
            ))
          ) : (
            <div className="card empty">
              <Bookmark size={28} color="var(--ember)" aria-hidden />
              <p className="t-body">{t('saved.pages.empty')}</p>
            </div>
          )}
        </div>
      )}

      {tab === 'quotes' && (
        <div className="col" style={{ gap: 12 }}>
          {highlights?.length ? (
            highlights.map((h) => (
              <div key={h.id} className="list-card quote-card" data-color={h.color} style={{ alignItems: 'flex-start' }}>
                <Quote size={20} aria-hidden />
                <div className="col" style={{ flex: 1, gap: 6, minWidth: 0 }}>
                  <span className="t-example" style={{ userSelect: 'text' }}>
                    “{h.text}”
                  </span>
                  <span className="t-caption c-secondary">{t('saved.quotes.source', { title: h.title, page: h.page, when: relativeTime(h.createdAt) })}</span>
                </div>
                <button className="btn btn-secondary btn-sm" onClick={() => openBook(h.documentId, h.page)}>
                  <BookOpen /> {t('saved.quotes.open')}
                </button>
                <button
                  className="icon-btn"
                  aria-label={t('saved.quotes.remove')}
                  onClick={async () => {
                    await window.folio.highlights.remove(h.id)
                    invalidate('highlights')
                  }}
                >
                  <Trash />
                </button>
              </div>
            ))
          ) : (
            <div className="card empty">
              <img className="art" src={ribbonArt} alt="" width={200} height={200} />
              <p className="t-body">{t('saved.quotes.empty')}</p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
