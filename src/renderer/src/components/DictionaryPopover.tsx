import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUpRight, BookmarkCheck, Copy, Highlighter, Languages, Trash, Volume2, X } from 'lucide-react'
import type { ContextResult, DictEntry, HighlightColor, VocabItem } from '@shared/types'
import { invalidate, useQuery } from '../lib/store'
import { posLabel } from '../lib/format'
import { pronounce, speak } from '../lib/speech'
import { useApp } from '../app-context'
import { useI18n } from '../i18n'
import { HighlightSwatches } from './HighlightSwatches'
import { PrimaryButton } from './PrimaryButton'
import nappingArt from '../assets/illustrations/person-napping.webp'

export interface Anchor {
  x: number
  y: number
  w: number
  h: number
}

const WIDTH = 400

type Target = 'pt-BR' | 'es'

/**
 * Idioma para o qual o dicionário traduz (o mesmo cálculo do main), ou null.
 * 'auto' segue o idioma do app; com o app em inglês não há tradução.
 */
function useTranslationTarget(): Target | null {
  const { locale } = useI18n()
  const { data: settings } = useQuery('settings', () => window.folio.settings.get())
  const pref = settings?.translateTo ?? 'auto'
  if (pref === 'none') return null
  if (pref === 'pt-BR' || pref === 'es') return pref
  return locale === 'en' ? null : locale
}

const TARGET_LABEL: Record<Target, string> = { 'pt-BR': 'dict.translation.toPt', es: 'dict.translation.toEs' }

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
      <mark className="word-mark">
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
  onMark: () => void
  onNavigate: (docId: string, page: number) => void
}

export function DictionaryPopover({ word, sentence, docId, page, anchor, onClose, onWord, onMark, onNavigate }: WordProps): React.ReactNode {
  const { toast, go } = useApp()
  const { t } = useI18n()
  const target = useTranslationTarget()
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
  // Sem internet e sem nada em cache: um aviso só, no lugar da tradução e do significado (Figma › DK8).
  const offline = entry?.status === 'offline' && !meanings.length
  const shownMeanings = showAll ? meanings : meanings.slice(0, 1)
  const otherHits = (ctx?.hits ?? []).filter((h) => !(h.documentId === docId && h.page === page))

  const save = async (): Promise<void> => {
    const v = await window.folio.vocab.save({ term: word, entry, documentId: docId, page, sentence })
    setSaved(v)
    invalidate('vocab', 'stats')
    toast({
      message: t('dict.savedToast', { term: v.term, page }),
      action: { label: t('dict.viewSaved'), onClick: () => go({ name: 'saved', tab: 'words', term: v.term }) }
    })
  }

  const copy = (): void => {
    const lines = [entry?.headword ?? word, entry?.phonetic, entry?.translations.join(', ')].filter(Boolean)
    void navigator.clipboard.writeText(lines.join(' — '))
    toast({ message: t('dict.copied') })
  }

  const translateSentence = async (): Promise<void> => {
    if (!sentence || !target) return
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
        aria-label={t('dict.ariaLabel', { word })}
      >
        <div className="scroll">
          <div className="head">
            <div className="row" style={{ gap: 8 }}>
              <span className="word">{entry?.headword ?? word}</span>
              {meanings[0] && <span className="tag">{posLabel(meanings[0].partOfSpeech)}</span>}
              {saved && <span className="tag tag-ember">{t('dict.savedTag')}</span>}
              <div className="spacer" />
              <button className="icon-btn sm" aria-label={t('dict.close')} title={t('dict.close')} onClick={onClose}>
                <X />
              </button>
            </div>
            {entry && entry.headword !== entry.term && (
              <span className="t-caption c-secondary" style={{ marginTop: -8 }}>
                {t('dict.formOf', { headword: entry.headword, word })}
              </span>
            )}
            <div className="row" style={{ gap: 8 }}>
              {entry?.phonetic ? (
                <span className="t-body c-secondary">{entry.phonetic}</span>
              ) : !entry ? (
                <span className="skeleton" style={{ width: 70 }} />
              ) : null}
              <button
                className="audio-btn dark"
                title={t('dict.pronounceUS')}
                aria-label={t('dict.pronounceUS')}
                onClick={() => pronounce(entry, word, 'us')}
              >
                <Volume2 /> US
              </button>
              <button
                className="audio-btn"
                title={t('dict.pronounceUK')}
                aria-label={t('dict.pronounceUK')}
                onClick={() => pronounce(entry, word, 'uk')}
              >
                <Volume2 /> UK
              </button>
              <button
                className="audio-btn"
                title={t('dict.listenSlow')}
                aria-label={t('dict.listenSlow')}
                onClick={() => pronounce(entry, word, 'us', 0.5)}>
                0.5×
              </button>
            </div>
            {offline ? (
              <div className="offline-note" role="status">
                <img src={nappingArt} alt="" width={72} height={72} />
                <div className="col" style={{ gap: 2, flex: 1 }}>
                  <span className="t-body-strong">{t('dict.offline.title')}</span>
                  <span className="t-caption c-secondary">{t('dict.offline.body')}</span>
                </div>
              </div>
            ) : target && (
              <div className="translation">
                <Languages />
                <div className="col" style={{ gap: 2, flex: 1 }}>
                  <span className="label">{t(TARGET_LABEL[target])}</span>
                  {!entry ? (
                    <span className="skeleton" style={{ width: 180, marginTop: 4 }} />
                  ) : entry.translations.length ? (
                    <span className="t-body-strong">{entry.translations.join(', ')}</span>
                  ) : (
                    <span className="t-caption c-secondary">
                      {entry.status === 'offline' ? t('dict.translation.offline') : t('dict.translation.none')}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {!offline && (
          <div className="section">
            <span className="t-overline c-secondary">{t('dict.meaning')}</span>
            {!entry && (
              <>
                <span className="skeleton" />
                <span className="skeleton" style={{ width: '70%' }} />
              </>
            )}
            {entry?.status === 'not-found' && (
              <span className="t-caption c-secondary">{t('dict.notFound', { word })}</span>
            )}
            {shownMeanings.map((m) => (
              <div key={m.partOfSpeech} className="col" style={{ gap: 10 }}>
                {showAll && <span className="tag" style={{ alignSelf: 'flex-start' }}>{posLabel(m.partOfSpeech)}</span>}
                {m.definitions.slice(0, showAll ? 5 : 2).map((d, i) => (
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
                    <span className="t-caption c-secondary">{t('dict.synonyms')}</span>
                    {m.synonyms.slice(0, 5).map((s) => (
                      <button key={s} className="tag" onClick={() => onWord(s)} title={t('dict.lookUp', { word: s })}>
                        {s}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {meanings.length > 1 || (meanings[0]?.definitions.length ?? 0) > 2 ? (
              <button className="link" style={{ alignSelf: 'flex-start' }} onClick={() => setShowAll((v) => !v)}>
                {showAll
                  ? t('dict.showLess')
                  : t('dict.showAll', { pos: meanings.map((m) => posLabel(m.partOfSpeech)).join(', ') })}
              </button>
            ) : null}
          </div>
          )}

          {sentence && (
            <div className="section">
              <span className="t-overline c-secondary">{t('dict.inSentence', { page })}</span>
              <span className="t-example">“{highlightWord(sentence, word)}”</span>
              {!target ? null : sentenceTr === null ? (
                <button className="link row" style={{ gap: 6, alignSelf: 'flex-start' }} onClick={() => void translateSentence()}>
                  <Languages size={14} /> {t('dict.translateSentence')}
                </button>
              ) : sentenceTr === 'loading' ? (
                <span className="skeleton" style={{ width: '80%' }} />
              ) : (
                <span className="t-caption c-secondary">{sentenceTr ?? t('dict.translateFailed')}</span>
              )}
            </div>
          )}

          <div className="section">
            <div className="row" style={{ gap: 8 }}>
              <span className="t-overline c-secondary" style={{ flex: 1 }}>
                {t('dict.otherContexts')}
              </span>
              <div className="segmented sm">
                <button className={tab === 'books' ? 'on' : ''} aria-pressed={tab === 'books'} onClick={() => setTab('books')}>
                  {t('dict.tab.books', { n: ctx ? Math.max(0, ctx.total - (ctx.hits.length - otherHits.length)) : '…' })}
                </button>
                <button className={tab === 'examples' ? 'on' : ''} aria-pressed={tab === 'examples'} onClick={() => setTab('examples')}>
                  {t('dict.tab.examples', { n: examples.length })}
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
                      <span className="t-caption c-secondary">
                        {t('dict.hitSource', { title: h.title, page: h.page })}
                      </span>
                    </div>
                    <ArrowUpRight />
                  </button>
                ))
              ) : (
                <span className="t-caption c-secondary">
                  {ctx ? t('dict.noOtherHits') : t('dict.searchingBooks')}
                </span>
              ))}
            {tab === 'examples' &&
              (examples.length ? (
                examples.slice(0, 4).map((ex, i) => (
                  <div key={i} className="ctx">
                    <span className="t-example" style={{ flex: 1 }}>
                      “{ex}”
                    </span>
                    <button className="icon-btn sm" aria-label={t('dict.listenExample')} onClick={() => speak(ex)}>
                      <Volume2 />
                    </button>
                  </div>
                ))
              ) : (
                <span className="t-caption c-secondary">{t('dict.noExamples')}</span>
              ))}
          </div>
        </div>

        <div className="foot">
          {saved ? (
            <button className="btn btn-secondary" style={{ flex: 1 }} onClick={() => go({ name: 'saved', tab: 'words', term: saved.term })}>
              <BookmarkCheck color="var(--ember)" /> {t('dict.viewSaved')}
            </button>
          ) : (
            <PrimaryButton arrow={false} onClick={() => void save()}>
              {t('dict.saveWord')}
            </PrimaryButton>
          )}
          <button className="icon-btn outline" style={{ width: 56, height: 56 }} aria-label={t('dict.copy')} title={t('dict.copy')} onClick={copy}>
            <Copy />
          </button>
          <button className="icon-btn outline" style={{ width: 56, height: 56 }} aria-label={t('mark.add')} title={t('mark.add')} onClick={onMark}>
            <Highlighter />
          </button>
        </div>
      </div>
    </>
  )
}

interface PhraseProps {
  text: string
  page: number
  anchor: Anchor
  /** A cor, quando o trecho já está marcado. */
  color?: HighlightColor
  onColor: (color: HighlightColor) => void
  onRemove?: () => void
  onClose: () => void
}

/** Trecho mais longo do que isso só é traduzido por partes. */
const MAX_TRANSLATION = 1200

/** Trecho selecionado, para marcar, ou já marcado, para trocar a cor ou remover. */
export function PhrasePopover({ text, page, anchor, color, onColor, onRemove, onClose }: PhraseProps): React.ReactNode {
  const { toast } = useApp()
  const { t } = useI18n()
  const language = useTranslationTarget()
  const target = text.length <= MAX_TRANSLATION ? language : null
  const [ref, pos] = usePlacement(anchor)
  const [tr, setTr] = useState<string | null | 'loading'>('loading')
  useEsc(onClose)

  useEffect(() => {
    if (!target) return
    let alive = true
    setTr('loading')
    window.folio.dictionary.translate(text).then((r) => alive && setTr(r))
    return () => {
      alive = false
    }
  }, [text, target])

  return (
    <>
      <div className="popover-backdrop" onMouseDown={onClose} />
      <div ref={ref} className="popover" style={{ left: pos.left, top: pos.top }} role="dialog" aria-label={t(color ? 'mark.ariaLabel' : 'dict.phrase.ariaLabel')}>
        <div className="scroll">
          <div className="head">
            <div className="row">
              <span className="t-overline c-secondary" style={{ flex: 1 }}>
                {t('dict.phrase.title', { page })}
              </span>
              <button className="icon-btn sm" aria-label={t('dict.close')} title={t('dict.close')} onClick={onClose}>
                <X />
              </button>
            </div>
            <span className="t-example" style={{ maxHeight: 160, overflow: 'auto' }}>
              “{text}”
            </span>
            {target && (
              <div className="translation">
                <Languages />
                <div className="col" style={{ gap: 4, flex: 1 }}>
                  <span className="label">{t(TARGET_LABEL[target])}</span>
                  {tr === 'loading' ? (
                    <span className="skeleton" style={{ width: '90%' }} />
                  ) : (
                    <span className="t-body">{tr ?? t('dict.phrase.translateFailed')}</span>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
        <div className="foot">
          <div className="col" style={{ gap: 6, flex: 1 }}>
            <span className="t-label">{t(color ? 'mark.colors' : 'mark.add')}</span>
            <HighlightSwatches selected={color} onPick={onColor} />
          </div>
          <button className="icon-btn outline" style={{ width: 56, height: 56 }} aria-label={t('dict.listen')} title={t('dict.listen')} onClick={() => speak(text)}>
            <Volume2 />
          </button>
          <button
            className="icon-btn outline"
            style={{ width: 56, height: 56 }}
            aria-label={t('dict.copy')}
            title={t('dict.copy')}
            onClick={() => {
              void navigator.clipboard.writeText(text)
              toast({ message: t('dict.copied') })
            }}
          >
            <Copy />
          </button>
          {onRemove && (
            <button className="icon-btn outline" style={{ width: 56, height: 56 }} aria-label={t('mark.remove')} title={t('mark.remove')} onClick={onRemove}>
              <Trash />
            </button>
          )}
        </div>
      </div>
    </>
  )
}
