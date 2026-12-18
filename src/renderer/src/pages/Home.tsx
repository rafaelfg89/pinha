import { useMemo, useState } from 'react'
import { ArrowUpRight, BookOpen, FolderOpen, FolderPlus, Headphones, RotateCcw, Search, Volume2 } from 'lucide-react'
import type { Doc } from '@shared/types'
import { useApp } from '../app-context'
import { BookCover, Progress } from '../components/BookCover'
import { useQuery } from '../lib/store'
import { useImport } from '../lib/useImport'
import { docState, duration, greeting, progressOf, relativeTime } from '../lib/format'
import { pronounce } from '../lib/speech'

export function Home({ docs, userName }: { docs: Doc[] | undefined; userName: string }): React.ReactNode {
  const { openBook, go } = useApp()
  const { importFiles, importFolder } = useImport()
  const { data: vocab } = useQuery('vocab', () => window.folio.vocab.list())
  const { data: stats } = useQuery('stats', () => window.folio.stats.summary())
  const [query, setQuery] = useState('')

  const list = docs ?? []
  const current = useMemo(
    () => list.find((d) => d.lastOpenedAt && docState(d) !== 'done' && !d.missing) ?? list.find((d) => !d.missing),
    [list]
  )
  const next = list.filter((d) => d.id !== current?.id && docState(d) !== 'done').slice(0, 4)
  const [selNext, setSelNext] = useState<string | null>(null)
  const nextSel = next.find((d) => d.id === selNext) ?? next[0]
  const filtered = query
    ? list.filter((d) => `${d.title} ${d.author ?? ''}`.toLowerCase().includes(query.toLowerCase()))
    : list

  const name = userName.trim().split(' ')[0]
  const todayIdx = (new Date().getDay() + 6) % 7
  const maxSec = Math.max(1, ...(stats?.week.map((d) => d.seconds) ?? [1]))
  const days = ['S', 'T', 'Q', 'Q', 'S', 'S', 'D']

  return (
    <div className="screen">
      <div className="home-top">
        <label className="search-field">
          <Search />
          <input placeholder="Buscar livros na biblioteca" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <div className="spacer" />
        <span className="t-body-s c-secondary">
          Minha biblioteca &nbsp;/&nbsp; {new Date().getFullYear()}
        </span>
        <button className="btn btn-secondary" onClick={() => void importFolder()}>
          <FolderOpen /> Importar pasta
        </button>
        <button className="btn btn-primary" onClick={() => void importFiles()}>
          <FolderPlus /> Abrir PDF
        </button>
      </div>

      {!list.length ? (
        <div className="card empty" style={{ flex: 1 }}>
          <h1 className="t-display-xl" style={{ color: 'var(--text-primary)', margin: 0 }}>
            {greeting()}
            {name ? `, ${name}` : ''}
          </h1>
          <p className="t-body-m" style={{ maxWidth: 520 }}>
            Abra seus PDFs aqui. O Pinha Book lembra exatamente onde você parou em cada livro, e com um duplo clique
            numa palavra mostra pronúncia, significado e tradução.
          </p>
          <div className="row">
            <button className="btn btn-primary" onClick={() => void importFiles()}>
              <FolderPlus /> Abrir PDF
            </button>
            <button className="btn btn-secondary" onClick={() => void importFolder()}>
              <FolderOpen /> Importar uma pasta
            </button>
          </div>
          <p className="t-body-s c-tertiary">Ou arraste arquivos PDF para esta janela.</p>
        </div>
      ) : (
        <>
          <div className="home-grid">
            <section className="card hero">
              <div className="col" style={{ gap: 6 }}>
                <h1 className="t-display-xl" style={{ margin: 0 }}>
                  {greeting()}
                  {name ? `, ${name}` : ''}
                </h1>
                <p className="t-body-m c-secondary" style={{ margin: 0 }}>
                  {current?.position && current.position.page > 1
                    ? `Você parou na página ${current.position.page} de ${current.title} ${relativeTime(current.position.updatedAt)}. Bora continuar?`
                    : 'Escolha um livro para começar. O Pinha Book guarda sua posição automaticamente.'}
                </p>
              </div>
              {current && (
                <div className="hero-book">
                  <BookCover doc={current} width={150} height={218} onClick={() => openBook(current.id)} />
                  <div className="hero-info">
                    <span className="t-label-s c-ink">{current.position ? 'Continuar lendo' : 'Começar a ler'}</span>
                    <div>
                      <div className="t-display-l">{current.title}</div>
                      <div className="t-body-s c-secondary">
                        {current.author ?? 'Autor desconhecido'}
                        {current.pageCount ? ` · ${current.pageCount} páginas` : ''}
                      </div>
                    </div>
                    <div className="row" style={{ marginTop: 'auto' }}>
                      <Progress value={progressOf(current)} width={300} />
                      <span className="t-label-m c-secondary">
                        {current.position ? `pág. ${current.position.page} de ${current.pageCount ?? '?'}` : 'não iniciado'} ·{' '}
                        {Math.round(progressOf(current) * 100)}%
                      </span>
                    </div>
                    <div className="row" style={{ gap: 10 }}>
                      <button className="btn btn-primary" onClick={() => openBook(current.id)}>
                        <BookOpen />
                        {current.position && current.position.page > 1
                          ? `Continuar da pág. ${current.position.page}`
                          : 'Começar a leitura'}
                      </button>
                      <button className="btn btn-secondary" onClick={() => openBook(current.id)} title="Abre o livro; use o botão Ouvir na barra do leitor">
                        <Headphones /> Ouvir
                      </button>
                      {current.position && current.position.page > 1 && (
                        <button className="btn btn-ghost" onClick={() => openBook(current.id, 1)}>
                          <RotateCcw /> Voltar ao início
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </section>

            <div className="col" style={{ gap: 24 }}>
              <section className="card">
                <div className="card-header">
                  <span className="t-label-s">Próximos na estante</span>
                  <div className="spacer" />
                  <button className="icon-btn sm" aria-label="Ver biblioteca" onClick={() => go({ name: 'library' })}>
                    <ArrowUpRight />
                  </button>
                </div>
                {next.length ? (
                  <>
                    <div className="shelf">
                      {next.map((d) => (
                        <BookCover
                          key={d.id}
                          doc={d}
                          width={d.id === nextSel?.id ? 66 : 60}
                          height={d.id === nextSel?.id ? 96 : 88}
                          className={d.id === nextSel?.id ? 'sel' : ''}
                          onClick={() => (d.id === nextSel?.id ? openBook(d.id) : setSelNext(d.id))}
                        />
                      ))}
                    </div>
                    {nextSel && (
                      <div style={{ marginTop: 14 }}>
                        <div className="t-heading-m" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {nextSel.title}
                        </div>
                        <div className="t-body-s c-secondary">
                          {nextSel.author ?? 'Autor desconhecido'}
                          {nextSel.pageCount ? ` · ${nextSel.pageCount} págs` : ''} ·{' '}
                          {docState(nextSel) === 'new' ? 'não iniciado' : `${Math.round(progressOf(nextSel) * 100)}% lido`}
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <p className="t-body-s c-secondary">Adicione mais livros para montar sua estante.</p>
                )}
              </section>

              <section className="card">
                <div className="card-header">
                  <span className="t-label-s">Leitura da semana</span>
                  <div className="spacer" />
                  <button className="icon-btn sm" aria-label="Ver estatísticas" onClick={() => go({ name: 'stats' })}>
                    <ArrowUpRight />
                  </button>
                </div>
                <div className="row" style={{ alignItems: 'flex-end' }}>
                  <div className="week-bars">
                    {days.map((d, i) => {
                      const s = stats?.week[i]?.seconds ?? 0
                      const future = i > todayIdx
                      return (
                        <div key={i} className={`day ${i === todayIdx ? 'today' : ''}`} title={duration(s)}>
                          {i === todayIdx && s > 0 && <span className="t-label-m c-ink">{duration(s)}</span>}
                          <div
                            className="bar"
                            style={{
                              height: Math.max(8, (s / maxSec) * 84),
                              background: future || !s ? 'var(--border-default)' : i === todayIdx ? 'var(--accent-primary)' : undefined
                            }}
                          />
                          {d}
                        </div>
                      )
                    })}
                  </div>
                  <div className="spacer" />
                  <div className="col" style={{ alignItems: 'flex-end', gap: 8 }}>
                    <span className="t-body-s c-secondary">
                      {stats ? Math.round((stats.finishedThisYear / stats.yearlyGoal) * 100) : 0}% da meta {new Date().getFullYear()}
                    </span>
                    <div className="goal-grid">
                      {Array.from({ length: Math.min(25, stats?.yearlyGoal ?? 12) }, (_, i) => (
                        <span key={i} className={i < (stats?.finishedThisYear ?? 0) ? 'on' : ''} />
                      ))}
                    </div>
                    <span className="t-label-m">
                      {stats?.finishedThisYear ?? 0} de {stats?.yearlyGoal ?? 12} livros
                    </span>
                  </div>
                </div>
              </section>
            </div>
          </div>

          <div className="home-grid">
            <section className="card">
              <div className="card-header">
                <span className="t-label-s">{query ? `Resultados para “${query}”` : 'Biblioteca'}</span>
                <div className="spacer" />
                <button className="link" onClick={() => go({ name: 'library' })}>
                  Ver todos ({list.length})
                </button>
              </div>
              <div className="book-strip">
                {filtered.slice(0, 8).map((d) => {
                  const st = docState(d)
                  return (
                    <button key={d.id} className="book-tile" onClick={() => openBook(d.id)}>
                      <BookCover doc={d} width={86} height={124} />
                      <span className="name">{d.title}</span>
                      <span className="row" style={{ gap: 8 }}>
                        {st === 'reading' && <Progress value={progressOf(d)} width={56} height={4} />}
                        <span className={`t-body-s ${st === 'done' ? 'c-success' : 'c-tertiary'}`}>
                          {st === 'done' ? 'Lido' : st === 'new' ? 'Novo' : `${Math.round(progressOf(d) * 100)}%`}
                        </span>
                      </span>
                    </button>
                  )
                })}
              </div>
            </section>

            <section className="card">
              <div className="card-header">
                <span className="t-label-s">Palavras salvas</span>
                <div className="spacer" />
                <button className="link" onClick={() => go({ name: 'saved', tab: 'words' })}>
                  Ver todas ({vocab?.length ?? 0})
                </button>
              </div>
              <div className="col" style={{ gap: 10 }}>
                {vocab?.length ? (
                  vocab.slice(0, 2).map((v) => (
                    <div key={v.id} className="word-row" role="button" tabIndex={0} onClick={() => go({ name: 'saved', tab: 'words', term: v.term })}>
                      <div className="col" style={{ flex: 1, minWidth: 0, gap: 2 }}>
                        <div className="row" style={{ gap: 8, alignItems: 'baseline' }}>
                          <span className="term">{v.term}</span>
                          <span className="t-body-s c-tertiary">{v.ipa}</span>
                        </div>
                        <span className="t-body-s c-secondary meaning">{v.translation ?? v.entry?.meanings[0]?.definitions[0]?.definition}</span>
                      </div>
                      {v.occurrences[0]?.page && <span className="t-body-s c-tertiary">p. {v.occurrences[0].page}</span>}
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
                  ))
                ) : (
                  <p className="t-body-s c-secondary" style={{ margin: 0 }}>
                    Dê um duplo clique em qualquer palavra durante a leitura para ver pronúncia e significado — e salve as
                    que quiser lembrar.
                  </p>
                )}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  )
}
