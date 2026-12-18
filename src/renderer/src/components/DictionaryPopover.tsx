import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  Bookmark,
  BookmarkCheck,
  Copy,
  Highlighter,
  Languages,
  Volume2,
  X
} from 'lucide-react'
import type { ContextResult, DictEntry, VocabItem } from '@shared/types'
import { invalidate } from '../lib/store'
import { posPt } from '../lib/format'
import { pronounce, speak } from '../lib/speech'
import { useApp } from '../app-context'

export interface Anchor {
  x: number
  y: number
  w: number
  h: number
}

const WIDTH = 400

function usePlacement(anchor: Anchor): [React.RefObject<HTMLDivElement | null>, { left: number; top: number }] {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: -9999, top: -9999 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const place = (): void => {
      const h = el.offsetHeight
      const vw = window.innerWidth
      const vh = window.innerHeight
      const minTop = 44
      const left = Math.min(Math.max(12, anchor.x + anchor.w / 2 - 56), vw - WIDTH - 12)
      let top = anchor.y + anchor.h + 10
      if (top + h > vh - 12) {
        top = anchor.y - h - 10 >= minTop ? anchor.y - h - 10 : Math.max(minTop, vh - 12 - h)
      }
      setPos({ left, top })
    }
    place()
    const ro = new ResizeObserver(place)
    ro.observe(el)
    return () => ro.disconnect()
  }, [anchor.x, anchor.y, anchor.w, anchor.h])
  return [ref, pos]
}

function useEsc(onClose: () => void): void {
  useEffect(() => {
    const k = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
}

function Marked({ text }: { text: string }): React.ReactNode {
  const parts = text.split(/«|»/)
  return (
    <>
      {parts.map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : <span key={i}>{p}</span>))}
    </>
  )
}

function highlightWord(sentence: string, word: string): React.ReactNode {
  const i = sentence.toLowerCase().indexOf(word.toLowerCase())
  if (i < 0) return sentence
  return (
    <>
      {sentence.slice(0, i)}
      <mark style={{ background: 'var(--highlight-yellow)', color: 'inherit', borderRadius: 3, padding: '0 2px' }}>
        {sentence.slice(i, i + word.length)}
      </mark>
      {sentence.slice(i + word.length)}
    </>
  )
}

interface WordProps {
  word: string
  sentence: string | null
  docId: string
  page: number
  anchor: Anchor
  onClose: () => void
  onWord: (w: string) => void
  onNavigate: (docId: string, page: number) => void
}

export function DictionaryPopover({ word, sentence, docId, page, anchor, onClose, onWord, onNavigate }: WordProps): React.ReactNode {
  const { toast, go } = useApp()
  const [ref, pos] = usePlacement(anchor)
  const [entry, setEntry] = useState<DictEntry | null>(null)
  const [ctx, setCtx] = useState<ContextResult | null>(null)
  const [saved, setSaved] = useState<VocabItem | null>(null)
  const [tab, setTab] = useState<'books' | 'examples'>('books')
  const [showAll, setShowAll] = useState(false)
  const [sentenceTr, setSentenceTr] = useState<string | null | 'loading'>(null)
  useEsc(onClose)

  useEffect(() => {
    let alive = true
    setEntry(null)
    setCtx(null)
    setShowAll(false)
    setSentenceTr(null)
    window.folio.dictionary.lookup(word).then((e) => alive && setEntry(e))
    window.folio.dictionary.contexts(word).then((c) => alive && setCtx(c))
    window.folio.vocab.get(word).then((v) => alive && setSaved(v))
    return () => {
      alive = false
    }
  }, [word])

  const examples = (entry?.meanings ?? []).flatMap((m) => m.definitions.filter((d) => d.example).map((d) => d.example!))
  const meanings = entry?.meanings ?? []
  const shownMeanings = showAll ? meanings : meanings.slice(0, 1)
  const otherHits = (ctx?.hits ?? []).filter((h) => !(h.documentId === docId && h.page === page))

  const save = async (): Promise<void> => {
    const v = await window.folio.vocab.save({ term: word, entry, documentId: docId, page, sentence })
    setSaved(v)
    invalidate('vocab', 'stats')
    toast({
      message: `“${v.term}” salva com a página ${page}`,
      action: { label: 'Ver em Salvos', onClick: () => go({ name: 'saved', tab: 'words', term: v.term }) }
    })
  }

  const copy = (): void => {
    const lines = [entry?.headword ?? word, entry?.phonetic, entry?.translations.join(', ')].filter(Boolean)
    void navigator.clipboard.writeText(lines.join(' — '))
    toast({ message: 'Copiado' })
  }

  const translateSentence = async (): Promise<void> => {
    if (!sentence) return
    setSentenceTr('loading')
    setSentenceTr(await window.folio.dictionary.translate(sentence))
  }

  return (
    <>
      <div className="popover-backdrop" onMouseDown={onClose} />
      <div
        ref={ref}
        className="popover"
        style={{ left: pos.left, top: pos.top }}
        role="dialog"
        aria-label={`Dicionário: ${word}`}
      >
        <div className="scroll">
          <div className="head">
            <div className="row" style={{ gap: 8 }}>
              <span className="word">{entry?.headword ?? word}</span>
              {meanings[0] && <span className="tag">{posPt(meanings[0].partOfSpeech)}</span>}
              {saved && <span className="tag tag-accent">Salva</span>}
              <div className="spacer" />
              <button className="icon-btn" aria-label="Fechar" onClick={onClose}>
                <X />
              </button>
            </div>
            {entry && entry.headword !== entry.term && (
              <span className="t-body-s c-secondary" style={{ marginTop: -8 }}>
                forma de “{entry.headword}” · você selecionou “{word}”
              </span>
            )}
            <div className="row" style={{ gap: 8 }}>
              {entry?.phonetic ? (
                <span className="t-body-m c-secondary">{entry.phonetic}</span>
              ) : !entry ? (
                <span className="skeleton" style={{ width: 70 }} />
              ) : null}
              <button className="audio-btn dark" onClick={() => pronounce(entry, word, 'us')}>
                <Volume2 /> US
              </button>
              <button className="audio-btn" onClick={() => pronounce(entry, word, 'uk')}>
                <Volume2 /> UK
              </button>
              <button className="audio-btn" title="Ouvir devagar" onClick={() => pronounce(entry, word, 'us', 0.5)}>
                0.5×
              </button>
            </div>
            <div className="translation">
              <Languages />
              <div className="col" style={{ gap: 2, flex: 1 }}>
                <span className="t-label-s c-ink">Tradução · PT-BR</span>
                {!entry ? (
                  <span className="skeleton" style={{ width: 180, marginTop: 4 }} />
                ) : entry.translations.length ? (
                  <span className="t-heading-s">{entry.translations.join(', ')}</span>
                ) : (
                  <span className="t-body-s c-secondary">
                    {entry.status === 'offline' ? 'Sem conexão para traduzir agora.' : 'Sem tradução disponível.'}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="section">
            <span className="t-label-s c-tertiary">Significado</span>
            {!entry && (
              <>
                <span className="skeleton" />
                <span className="skeleton" style={{ width: '70%' }} />
              </>
            )}
            {entry?.status === 'offline' && !meanings.length && (
              <span className="t-body-s c-secondary">
                Sem conexão. Quando a internet voltar o significado aparece aqui — a pronúncia continua funcionando com a voz
                do Windows.
              </span>
            )}
            {entry?.status === 'not-found' && (
              <span className="t-body-s c-secondary">Não encontramos “{word}” no dicionário em inglês.</span>
            )}
            {shownMeanings.map((m) => (
              <div key={m.partOfSpeech} className="col" style={{ gap: 10 }}>
                {showAll && <span className="tag" style={{ alignSelf: 'flex-start' }}>{posPt(m.partOfSpeech)}</span>}
                {m.definitions.slice(0, showAll ? 5 : 2).map((d, i) => (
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
                    {m.synonyms.slice(0, 5).map((s) => (
                      <button key={s} className="tag" onClick={() => onWord(s)} title={`Consultar “${s}”`}>
                        {s}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {meanings.length > 1 || (meanings[0]?.definitions.length ?? 0) > 2 ? (
              <button className="link" style={{ alignSelf: 'flex-start' }} onClick={() => setShowAll((v) => !v)}>
                {showAll ? 'Mostrar menos' : `Ver verbete completo (${meanings.map((m) => posPt(m.partOfSpeech)).join(', ')})`}
              </button>
            ) : null}
          </div>

          {sentence && (
            <div className="section">
              <span className="t-label-s c-tertiary">Na frase · pág. {page}</span>
              <span className="t-example">“{highlightWord(sentence, word)}”</span>
              {sentenceTr === null ? (
                <button className="link row" style={{ gap: 6, alignSelf: 'flex-start' }} onClick={() => void translateSentence()}>
                  <Languages size={14} /> Traduzir a frase
                </button>
              ) : sentenceTr === 'loading' ? (
                <span className="skeleton" style={{ width: '80%' }} />
              ) : (
                <span className="t-body-s c-secondary">{sentenceTr ?? 'Não foi possível traduzir agora.'}</span>
              )}
            </div>
          )}

          <div className="section">
            <div className="row" style={{ gap: 8 }}>
              <span className="t-label-s c-tertiary" style={{ flex: 1 }}>
                Em outros contextos
              </span>
              <div className="segmented sm">
                <button className={tab === 'books' ? 'on' : ''} onClick={() => setTab('books')}>
                  Seus livros · {ctx ? Math.max(0, ctx.total - (ctx.hits.length - otherHits.length)) : '…'}
                </button>
                <button className={tab === 'examples' ? 'on' : ''} onClick={() => setTab('examples')}>
                  Exemplos · {examples.length}
                </button>
              </div>
            </div>
            {tab === 'books' &&
              (otherHits.length ? (
                otherHits.slice(0, 3).map((h, i) => (
                  <button key={i} className="ctx" onClick={() => onNavigate(h.documentId, h.page)}>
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
                ))
              ) : (
                <span className="t-body-s c-secondary">
                  {ctx ? 'Essa palavra ainda não aparece em outros trechos dos seus livros indexados.' : 'Procurando nos seus livros…'}
                </span>
              ))}
            {tab === 'examples' &&
              (examples.length ? (
                examples.slice(0, 4).map((ex, i) => (
                  <div key={i} className="ctx">
                    <span className="t-example" style={{ flex: 1 }}>
                      “{ex}”
                    </span>
                    <button className="icon-btn sm" aria-label="Ouvir exemplo" onClick={() => speak(ex)}>
                      <Volume2 />
                    </button>
                  </div>
                ))
              ) : (
                <span className="t-body-s c-secondary">O dicionário não trouxe exemplos para essa palavra.</span>
              ))}
          </div>
        </div>

        <div className="foot">
          {saved ? (
            <button className="btn btn-secondary" onClick={() => go({ name: 'saved', tab: 'words', term: saved.term })}>
              <BookmarkCheck color="var(--accent-ink)" /> Ver em Salvos
            </button>
          ) : (
            <button className="btn btn-primary" onClick={() => void save()}>
              <Bookmark /> Salvar palavra
            </button>
          )}
          <button className="btn btn-secondary" onClick={copy}>
            <Copy /> Copiar
          </button>
          <div className="spacer" />
          {entry?.fromCache && <span className="t-body-s c-tertiary">offline ✓</span>}
        </div>
      </div>
    </>
  )
}

interface PhraseProps {
  text: string
  docId: string
  page: number
  anchor: Anchor
  onClose: () => void
}

export function PhrasePopover({ text, docId, page, anchor, onClose }: PhraseProps): React.ReactNode {
  const { toast } = useApp()
  const [ref, pos] = usePlacement(anchor)
  const [tr, setTr] = useState<string | null | 'loading'>('loading')
  useEsc(onClose)

  useEffect(() => {
    let alive = true
    window.folio.dictionary.translate(text).then((t) => alive && setTr(t))
    return () => {
      alive = false
    }
  }, [text])

  const saveQuote = async (): Promise<void> => {
    await window.folio.highlights.add(docId, page, text)
    invalidate('highlights')
    toast({ message: `Trecho salvo · pág. ${page}` })
    onClose()
  }

  return (
    <>
      <div className="popover-backdrop" onMouseDown={onClose} />
      <div ref={ref} className="popover" style={{ left: pos.left, top: pos.top }} role="dialog" aria-label="Trecho selecionado">
        <div className="scroll">
          <div className="head">
            <div className="row">
              <span className="t-label-s c-tertiary" style={{ flex: 1 }}>
                Trecho · pág. {page}
              </span>
              <button className="icon-btn" aria-label="Fechar" onClick={onClose}>
                <X />
              </button>
            </div>
            <span className="t-example" style={{ maxHeight: 160, overflow: 'auto' }}>
              “{text}”
            </span>
            <div className="translation">
              <Languages />
              <div className="col" style={{ gap: 4, flex: 1 }}>
                <span className="t-label-s c-ink">Tradução · PT-BR</span>
                {tr === 'loading' ? (
                  <span className="skeleton" style={{ width: '90%' }} />
                ) : (
                  <span className="t-body-m">{tr ?? 'Não foi possível traduzir agora (sem conexão?).'}</span>
                )}
              </div>
            </div>
          </div>
        </div>
        <div className="foot">
          <button className="btn btn-primary" onClick={() => void saveQuote()}>
            <Highlighter /> Salvar trecho
          </button>
          <button className="btn btn-secondary" onClick={() => speak(text)}>
            <Volume2 /> Ouvir
          </button>
          <button
            className="icon-btn"
            aria-label="Copiar"
            onClick={() => {
              void navigator.clipboard.writeText(text)
              toast({ message: 'Copiado' })
            }}
          >
            <Copy />
          </button>
        </div>
      </div>
    </>
  )
}
