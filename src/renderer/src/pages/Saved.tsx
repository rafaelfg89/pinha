import { useEffect, useMemo, useState } from 'react'
import { ArrowUpRight, BookOpen, Bookmark, Check, Copy, Download, Languages, Search, Trash, Volume2 } from 'lucide-react'
import type { ContextResult, VocabItem, VocabStatus } from '@shared/types'
import { useApp, type SavedTab } from '../app-context'
import { invalidate, useQuery } from '../lib/store'
import { plural, posLabel, relativeTime } from '../lib/format'
import { pronounce } from '../lib/speech'
import { t as tGlobal, useI18n } from '../i18n'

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

  return (
    <div className="screen" style={{ height: '100%' }}>
      <div className="row" style={{ alignItems: 'flex-end', gap: 16 }}>
        <div className="col" style={{ gap: 4 }}>
          <h1 className="t-display-xl" style={{ margin: 0 }}>
            {t('saved.title')}
          </h1>
          <span className="t-body-m c-secondary">
            {t('saved.summary', {
              words: plural(vocab?.length ?? 0, 'saved.words'),
              pages: plural(bookmarks?.length ?? 0, 'saved.pages'),
              quotes: plural(highlights?.length ?? 0, 'saved.quotes')
            })}
          </span>
        </div>
        <div className="spacer" />
        <div className="segmented" role="group" aria-label={t('saved.tabs.label')}>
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
        {tab === 'words' && (
          <button className="btn btn-secondary" disabled={!vocab?.length} onClick={() => vocab && exportCsv(vocab)}>
            <Download /> {t('saved.exportCsv')}
          </button>
        )}
      </div>

      {tab === 'words' &&
        (vocab && !vocab.length ? (
          <div className="card empty" style={{ flex: 1 }}>
            <Languages size={32} color="var(--accent-ink)" />
            <p className="t-heading-m" style={{ color: 'var(--text-primary)', margin: 0 }}>
              {t('saved.words.emptyTitle')}
            </p>
            <p className="t-body-m" style={{ margin: 0, maxWidth: 460 }}>
              {t('saved.words.emptyBody')}
            </p>
          </div>
        ) : (
          <div className="saved-panes">
            <div className="saved-list">
              <div className="row" style={{ gap: 8 }}>
                <label className="search-field" style={{ height: 38, flex: 1 }}>
                  <Search />
                  <input
                    placeholder={t('saved.words.filterPlaceholder')}
                    aria-label={t('saved.words.filterPlaceholder')}
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                  />
                </label>
                {(['all', 'learning', 'known'] as const).map((f) => (
                  <button
                    key={f}
                    className={`tag ${filter === f ? 'tag-accent' : ''}`}
                    aria-pressed={filter === f}
                    onClick={() => setFilter(f)}
                  >
                    {t(`saved.filter.${f}`)}
                  </button>
                ))}
              </div>
              <div className="items">
                {groups.map(([g, list]) => (
                  <div key={g} className="col" style={{ gap: 10 }}>
                    <span className="t-label-s c-tertiary group-label">{g}</span>
                    {list.map((v) => (
                      <div
                        key={v.id}
                        role="button"
                        tabIndex={0}
                        className={`word-row ${sel?.id === v.id ? 'sel' : ''}`}
                        onClick={() => setSelTerm(v.term)}
                        onKeyDown={(e) => e.key === 'Enter' && setSelTerm(v.term)}
                      >
                        <div className="col" style={{ flex: 1, minWidth: 0, gap: 2 }}>
                          <div className="row" style={{ gap: 8, alignItems: 'baseline' }}>
                            <span className="term">{v.term}</span>
                            <span className="t-body-s c-tertiary" style={{ whiteSpace: 'nowrap' }}>
                              {v.ipa}
                            </span>
                          </div>
                          <span className="t-body-s c-secondary meaning">
                            {v.translation ?? v.entry?.meanings[0]?.definitions[0]?.definition ?? '—'}
                          </span>
                        </div>
                        {v.occurrences[0]?.title && (
                          <span className="t-body-s c-tertiary" style={{ maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {t('saved.words.bookPage', { title: v.occurrences[0].title, page: v.occurrences[0].page ?? '' })}
                          </span>
                        )}
                        <button
                          className="play"
                          aria-label={t('saved.words.listen', { term: v.term })}
                          onClick={(e) => {
                            e.stopPropagation()
                            pronounce(v.entry, v.term, 'us')
                          }}
                        >
                          <Volume2 />
                        </button>
                      </div>
                    ))}
                  </div>
                ))}
                {!words.length && <p className="t-body-s c-secondary">{t('saved.words.noMatch')}</p>}
              </div>
            </div>

            {sel && (
              <section className="card detail">
                <div className="row" style={{ alignItems: 'flex-start' }}>
                  <div className="col" style={{ gap: 10, flex: 1 }}>
                    <div className="row" style={{ gap: 10 }}>
                      <span className="t-display-xl">{sel.entry?.headword ?? sel.term}</span>
                      {sel.entry?.meanings[0] && <span className="tag">{posLabel(sel.entry.meanings[0].partOfSpeech)}</span>}
                      <span className={`tag ${sel.status === 'known' ? 'tag-success' : 'tag-accent'}`}>{t(`saved.status.${sel.status}`)}</span>
                    </div>
                    <div className="row" style={{ gap: 8 }}>
                      {sel.ipa && <span className="t-body-m c-secondary">{sel.ipa}</span>}
                      <button
                        className="audio-btn dark"
                        title={t('saved.detail.listenUs')}
                        onClick={() => pronounce(sel.entry, sel.term, 'us')}
                      >
                        <Volume2 /> US
                      </button>
                      <button className="audio-btn" title={t('saved.detail.listenUk')} onClick={() => pronounce(sel.entry, sel.term, 'uk')}>
                        <Volume2 /> UK
                      </button>
                      <button className="audio-btn" title={t('saved.detail.slow')} onClick={() => pronounce(sel.entry, sel.term, 'us', 0.5)}>
                        0.5×
                      </button>
                    </div>
                  </div>
                  <button
                    className="icon-btn outline"
                    aria-label={t('saved.detail.copy')}
                    onClick={() => {
                      void navigator.clipboard.writeText([sel.term, sel.ipa, sel.translation].filter(Boolean).join(' — '))
                      toast({ message: t('saved.detail.copied') })
                    }}
                  >
                    <Copy />
                  </button>
                  <button className="icon-btn outline" aria-label={t('saved.detail.remove')} onClick={() => void removeWord(sel)}>
                    <Trash />
                  </button>
                </div>

                {sel.translation && (
                  <div className="translation" style={{ alignItems: 'center' }}>
                    <Languages />
                    <span className="t-heading-s" style={{ flex: 1 }}>
                      {sel.translation}
                    </span>
                    <span className="t-label-s c-ink">{t('saved.detail.translation')}</span>
                  </div>
                )}

                <div className="row" style={{ alignItems: 'flex-start', gap: 24 }}>
                  <div className="col" style={{ gap: 12, flex: 1, minWidth: 0 }}>
                    <span className="t-label-s c-tertiary">{t('saved.detail.meaning')}</span>
                    {sel.entry?.meanings.length ? (
                      sel.entry.meanings.slice(0, 3).map((m) => (
                        <div key={m.partOfSpeech} className="col" style={{ gap: 10 }}>
                          {sel.entry!.meanings.length > 1 && (
                            <span className="tag" style={{ alignSelf: 'flex-start' }}>
                              {posLabel(m.partOfSpeech)}
                            </span>
                          )}
                          {m.definitions.slice(0, 3).map((d, i) => (
                            <div className="def" key={i}>
                              <span className="n">{i + 1}</span>
                              <div className="col" style={{ gap: 4 }}>
                                <span className="t-body-m">{d.definition}</span>
                                {d.example && <span className="t-example c-secondary">“{d.example}”</span>}
                              </div>
                            </div>
                          ))}
                          {m.synonyms.length > 0 && (
                            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                              <span className="t-body-s c-tertiary">{t('saved.detail.synonyms')}</span>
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
                      <span className="t-body-s c-secondary">{t('saved.detail.noDefinition')}</span>
                    )}
                  </div>

                  {sel.occurrences[0] && (
                    <div className="origin" style={{ width: 340, flex: 'none' }}>
                      <span className="t-label-s c-tertiary">{t('saved.detail.whereFound')}</span>
                      {sel.occurrences.slice(0, 3).map((o) => (
                        <div key={o.id} className="col" style={{ gap: 6 }}>
                          {o.sentence && <span className="t-example">“{o.sentence}”</span>}
                          <span className="t-body-s c-secondary">
                            {t('saved.detail.occurrence', {
                              title: o.title ?? t('saved.detail.bookRemoved'),
                              page: o.page ?? '',
                              when: relativeTime(o.createdAt)
                            })}
                          </span>
                        </div>
                      ))}
                      {sel.occurrences[0].documentId && (
                        <button
                          className="btn btn-primary"
                          style={{ alignSelf: 'flex-start' }}
                          onClick={() => openBook(sel.occurrences[0].documentId!, sel.occurrences[0].page ?? 1)}
                        >
                          <BookOpen /> {t('saved.detail.goToPage', { page: sel.occurrences[0].page ?? 1 })}
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="col" style={{ gap: 10 }}>
                  <div className="row">
                    <span className="t-label-s c-tertiary" style={{ flex: 1 }}>
                      {t('saved.detail.otherContexts')}
                    </span>
                    <span className="t-label-m c-ink">{ctx ? plural(ctx.total, 'saved.detail.occurrences') : '…'}</span>
                  </div>
                  <div className="ctx-grid">
                    {ctx?.hits.slice(0, 6).map((h, i) => (
                      <button key={i} className="ctx" onClick={() => openBook(h.documentId, h.page)}>
                        <div className="col" style={{ gap: 4, flex: 1 }}>
                          <span className="t-example">
                            <Marked text={h.snippet} />
                          </span>
                          <span className="t-body-s c-secondary">
                            {t('saved.detail.contextSource', { title: h.title, page: h.page })}
                          </span>
                        </div>
                        <ArrowUpRight />
                      </button>
                    ))}
                    {ctx && !ctx.hits.length && (
                      <span className="t-body-s c-secondary">{t('saved.detail.noContexts')}</span>
                    )}
                  </div>
                </div>

                <div className="spacer" />
                <div className="row" style={{ gap: 10 }}>
                  {sel.status !== 'known' ? (
                    <button className="btn btn-secondary" onClick={() => void setStatus(sel, 'known')}>
                      <Check /> {t('saved.detail.markKnown')}
                    </button>
                  ) : (
                    <button className="btn btn-secondary" onClick={() => void setStatus(sel, 'learning')}>
                      {t('saved.detail.backToLearning')}
                    </button>
                  )}
                  {sel.status === 'new' && (
                    <button className="btn btn-ghost" onClick={() => void setStatus(sel, 'learning')}>
                      {t('saved.detail.markLearning')}
                    </button>
                  )}
                  <div className="spacer" />
                  <span className="t-body-s c-tertiary">
                    {t('saved.detail.lookups', { count: sel.lookupCount, when: relativeTime(sel.createdAt) })}
                  </span>
                </div>
              </section>
            )}
          </div>
        ))}

      {tab === 'pages' && (
        <div className="col" style={{ gap: 10, maxWidth: 860 }}>
          {bookmarks?.length ? (
            bookmarks.map((b) => (
              <div key={b.id} className="list-card">
                <Bookmark size={18} color="var(--accent-ink)" />
                <div className="col" style={{ flex: 1 }}>
                  <span className="t-heading-s">
                    {t('saved.pages.item', { title: b.title, page: b.page })}
                  </span>
                  <span className="t-body-s c-tertiary">{t('saved.pages.savedAt', { when: relativeTime(b.createdAt) })}</span>
                </div>
                <button className="btn btn-primary btn-sm" onClick={() => openBook(b.documentId, b.page)}>
                  <BookOpen /> {t('saved.pages.goToPage')}
                </button>
                <button
                  className="icon-btn sm"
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
              <Bookmark size={28} color="var(--accent-ink)" />
              <p className="t-body-m" style={{ margin: 0 }}>
                {t('saved.pages.empty')}
              </p>
            </div>
          )}
        </div>
      )}

      {tab === 'quotes' && (
        <div className="col" style={{ gap: 10, maxWidth: 860 }}>
          {highlights?.length ? (
            highlights.map((h) => (
              <div key={h.id} className="list-card" style={{ alignItems: 'flex-start' }}>
                <div className="quote" style={{ flex: 1, background: 'transparent', padding: 0 }}>
                  <div className="col" style={{ gap: 6 }}>
                    <span className="t-example" style={{ userSelect: 'text' }}>
                      “{h.text}”
                    </span>
                    <span className="t-body-s c-secondary">
                      {t('saved.quotes.source', { title: h.title, page: h.page, when: relativeTime(h.createdAt) })}
                    </span>
                  </div>
                </div>
                <button className="btn btn-secondary btn-sm" onClick={() => openBook(h.documentId, h.page)}>
                  <BookOpen /> {t('saved.quotes.open')}
                </button>
                <button
                  className="icon-btn sm"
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
              <p className="t-body-m" style={{ margin: 0 }}>
                {t('saved.quotes.empty')}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
