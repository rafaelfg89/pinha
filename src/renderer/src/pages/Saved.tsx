import { useEffect, useMemo, useState } from 'react'
import { ArrowUpRight, BookOpen, Bookmark, Check, Copy, Download, Languages, Search, Trash, Volume2 } from 'lucide-react'
import type { ContextResult, VocabItem, VocabStatus } from '@shared/types'
import { useApp, type SavedTab } from '../app-context'
import { invalidate, useQuery } from '../lib/store'
import { plural, posPt, relativeTime } from '../lib/format'
import { pronounce } from '../lib/speech'

const STATUS: Record<VocabStatus, string> = { new: 'Nova', learning: 'Aprendendo', known: 'Dominada' }

function Marked({ text }: { text: string }): React.ReactNode {
  return (
    <>
      {text.split(/«|»/).map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : <span key={i}>{p}</span>))}
    </>
  )
}

function groupLabel(ts: number): string {
  const days = (Date.now() - ts) / 86400000
  if (days < 7) return 'Esta semana'
  if (days < 14) return 'Semana passada'
  if (days < 31) return 'Este mês'
  return 'Mais antigas'
}

function exportCsv(items: VocabItem[]): void {
  const esc = (s: string | null | undefined): string => `"${(s ?? '').replace(/"/g, '""')}"`
  const rows = [
    ['palavra', 'ipa', 'traducao', 'significado', 'frase', 'livro', 'pagina', 'status'].join(','),
    ...items.map((v) =>
      [
        esc(v.term),
        esc(v.ipa),
        esc(v.translation),
        esc(v.entry?.meanings[0]?.definitions[0]?.definition),
        esc(v.occurrences[0]?.sentence),
        esc(v.occurrences[0]?.title),
        v.occurrences[0]?.page ?? '',
        STATUS[v.status]
      ].join(',')
    )
  ]
  const blob = new Blob(['﻿' + rows.join('\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'folio-vocabulario.csv'
  a.click()
  URL.revokeObjectURL(a.href)
}

export function Saved({ initialTab, initialTerm }: { initialTab?: SavedTab; initialTerm?: string }): React.ReactNode {
  const { openBook, toast } = useApp()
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
    toast({ message: `“${v.term}” removida` })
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
            Salvos
          </h1>
          <span className="t-body-m c-secondary">
            {plural(vocab?.length ?? 0, 'palavra', 'palavras')} · {plural(bookmarks?.length ?? 0, 'página', 'páginas')} ·{' '}
            {plural(highlights?.length ?? 0, 'trecho', 'trechos')} — tudo com o livro e a página de origem
          </span>
        </div>
        <div className="spacer" />
        <div className="segmented">
          {(
            [
              ['words', 'Palavras', vocab?.length],
              ['pages', 'Páginas', bookmarks?.length],
              ['quotes', 'Trechos', highlights?.length]
            ] as const
          ).map(([k, l, n]) => (
            <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
              {l} <span className="count">{n ?? 0}</span>
            </button>
          ))}
        </div>
        {tab === 'words' && (
          <button className="btn btn-secondary" disabled={!vocab?.length} onClick={() => vocab && exportCsv(vocab)}>
            <Download /> Exportar CSV
          </button>
        )}
      </div>

      {tab === 'words' &&
        (vocab && !vocab.length ? (
          <div className="card empty" style={{ flex: 1 }}>
            <Languages size={32} color="var(--accent-ink)" />
            <p className="t-heading-m" style={{ color: 'var(--text-primary)', margin: 0 }}>
              Nenhuma palavra salva ainda
            </p>
            <p className="t-body-m" style={{ margin: 0, maxWidth: 460 }}>
              Durante a leitura, dê um duplo clique numa palavra e toque em “Salvar palavra”. Ela aparece aqui com a frase,
              o livro e a página.
            </p>
          </div>
        ) : (
          <div className="saved-panes">
            <div className="saved-list">
              <div className="row" style={{ gap: 8 }}>
                <label className="search-field" style={{ height: 38, flex: 1 }}>
                  <Search />
                  <input placeholder="Filtrar palavras" value={q} onChange={(e) => setQ(e.target.value)} />
                </label>
                {(['all', 'learning', 'known'] as const).map((f) => (
                  <button key={f} className={`tag ${filter === f ? 'tag-accent' : ''}`} onClick={() => setFilter(f)}>
                    {f === 'all' ? 'Todas' : f === 'learning' ? 'Aprendendo' : 'Dominadas'}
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
                            {v.occurrences[0].title} · p. {v.occurrences[0].page}
                          </span>
                        )}
                        <button
                          className="play"
                          aria-label={`Ouvir ${v.term}`}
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
                {!words.length && <p className="t-body-s c-secondary">Nada com esse filtro.</p>}
              </div>
            </div>

            {sel && (
              <section className="card detail">
                <div className="row" style={{ alignItems: 'flex-start' }}>
                  <div className="col" style={{ gap: 10, flex: 1 }}>
                    <div className="row" style={{ gap: 10 }}>
                      <span className="t-display-xl">{sel.entry?.headword ?? sel.term}</span>
                      {sel.entry?.meanings[0] && <span className="tag">{posPt(sel.entry.meanings[0].partOfSpeech)}</span>}
                      <span className={`tag ${sel.status === 'known' ? 'tag-success' : 'tag-accent'}`}>{STATUS[sel.status]}</span>
                    </div>
                    <div className="row" style={{ gap: 8 }}>
                      {sel.ipa && <span className="t-body-m c-secondary">{sel.ipa}</span>}
                      <button className="audio-btn dark" onClick={() => pronounce(sel.entry, sel.term, 'us')}>
                        <Volume2 /> US
                      </button>
                      <button className="audio-btn" onClick={() => pronounce(sel.entry, sel.term, 'uk')}>
                        <Volume2 /> UK
                      </button>
                      <button className="audio-btn" onClick={() => pronounce(sel.entry, sel.term, 'us', 0.5)}>
                        0.5×
                      </button>
                    </div>
                  </div>
                  <button
                    className="icon-btn outline"
                    aria-label="Copiar"
                    onClick={() => {
                      void navigator.clipboard.writeText([sel.term, sel.ipa, sel.translation].filter(Boolean).join(' — '))
                      toast({ message: 'Copiado' })
                    }}
                  >
                    <Copy />
                  </button>
                  <button className="icon-btn outline" aria-label="Remover palavra" onClick={() => void removeWord(sel)}>
                    <Trash />
                  </button>
                </div>

                {sel.translation && (
                  <div className="translation" style={{ alignItems: 'center' }}>
                    <Languages />
                    <span className="t-heading-s" style={{ flex: 1 }}>
                      {sel.translation}
                    </span>
                    <span className="t-label-s c-ink">Tradução · PT-BR</span>
                  </div>
                )}

                <div className="row" style={{ alignItems: 'flex-start', gap: 24 }}>
                  <div className="col" style={{ gap: 12, flex: 1, minWidth: 0 }}>
                    <span className="t-label-s c-tertiary">Significado</span>
                    {sel.entry?.meanings.length ? (
                      sel.entry.meanings.slice(0, 3).map((m) => (
                        <div key={m.partOfSpeech} className="col" style={{ gap: 10 }}>
                          {sel.entry!.meanings.length > 1 && (
                            <span className="tag" style={{ alignSelf: 'flex-start' }}>
                              {posPt(m.partOfSpeech)}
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
                              <span className="t-body-s c-tertiary">Sinônimos</span>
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
                      <span className="t-body-s c-secondary">Sem definição salva (a palavra foi salva sem conexão).</span>
                    )}
                  </div>

                  {sel.occurrences[0] && (
                    <div className="origin" style={{ width: 340, flex: 'none' }}>
                      <span className="t-label-s c-tertiary">Onde você encontrou</span>
                      {sel.occurrences.slice(0, 3).map((o) => (
                        <div key={o.id} className="col" style={{ gap: 6 }}>
                          {o.sentence && <span className="t-example">“{o.sentence}”</span>}
                          <span className="t-body-s c-secondary">
                            {o.title ?? 'Livro removido'} · pág. {o.page} · salvo {relativeTime(o.createdAt)}
                          </span>
                        </div>
                      ))}
                      {sel.occurrences[0].documentId && (
                        <button
                          className="btn btn-primary"
                          style={{ alignSelf: 'flex-start' }}
                          onClick={() => openBook(sel.occurrences[0].documentId!, sel.occurrences[0].page ?? 1)}
                        >
                          <BookOpen /> Ir para a página {sel.occurrences[0].page}
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="col" style={{ gap: 10 }}>
                  <div className="row">
                    <span className="t-label-s c-tertiary" style={{ flex: 1 }}>
                      Em outros contextos · nos seus livros
                    </span>
                    <span className="t-label-m c-ink">{ctx ? `${ctx.total} ocorrências` : '…'}</span>
                  </div>
                  <div className="ctx-grid">
                    {ctx?.hits.slice(0, 6).map((h, i) => (
                      <button key={i} className="ctx" onClick={() => openBook(h.documentId, h.page)}>
                        <div className="col" style={{ gap: 4, flex: 1 }}>
                          <span className="t-example">
                            <Marked text={h.snippet} />
                          </span>
                          <span className="t-body-s c-secondary">
                            {h.title} · pág. {h.page}
                          </span>
                        </div>
                        <ArrowUpRight />
                      </button>
                    ))}
                    {ctx && !ctx.hits.length && (
                      <span className="t-body-s c-secondary">Ainda não aparece nos livros indexados.</span>
                    )}
                  </div>
                </div>

                <div className="spacer" />
                <div className="row" style={{ gap: 10 }}>
                  {sel.status !== 'known' ? (
                    <button className="btn btn-secondary" onClick={() => void setStatus(sel, 'known')}>
                      <Check /> Marcar como dominada
                    </button>
                  ) : (
                    <button className="btn btn-secondary" onClick={() => void setStatus(sel, 'learning')}>
                      Voltar para “aprendendo”
                    </button>
                  )}
                  {sel.status === 'new' && (
                    <button className="btn btn-ghost" onClick={() => void setStatus(sel, 'learning')}>
                      Estou aprendendo
                    </button>
                  )}
                  <div className="spacer" />
                  <span className="t-body-s c-tertiary">
                    Consultada {sel.lookupCount}× · salva {relativeTime(sel.createdAt)}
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
                    {b.title} · página {b.page}
                  </span>
                  <span className="t-body-s c-tertiary">Salva {relativeTime(b.createdAt)}</span>
                </div>
                <button className="btn btn-primary btn-sm" onClick={() => openBook(b.documentId, b.page)}>
                  <BookOpen /> Ir para a página
                </button>
                <button
                  className="icon-btn sm"
                  aria-label="Remover"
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
                Use o marcador na barra do leitor para salvar páginas importantes.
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
                      {h.title} · pág. {h.page} · {relativeTime(h.createdAt)}
                    </span>
                  </div>
                </div>
                <button className="btn btn-secondary btn-sm" onClick={() => openBook(h.documentId, h.page)}>
                  <BookOpen /> Abrir
                </button>
                <button
                  className="icon-btn sm"
                  aria-label="Remover"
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
                Selecione uma frase ou parágrafo durante a leitura e toque em “Salvar trecho”.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
