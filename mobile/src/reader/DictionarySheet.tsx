import * as Clipboard from 'expo-clipboard'
import { router } from 'expo-router'
import { ArrowUpRight, Languages, Volume2 } from 'lucide-react-native'
import { useEffect, useMemo, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { Button } from '@/components/Button'
import { IconButton } from '@/components/IconButton'
import { useToast } from '@/components/Toast'
import { lookup, normalizeWord, translateText, type DictEntry } from '@/data/dictionary'
import { useLive } from '@/data/live'
import { contexts } from '@/data/textIndex'
import { track } from '@/data/telemetry'
import { useTranslationTarget } from '@/data/translation'
import { isSaved, saveWord } from '@/data/vocabulary'
import { useI18n } from '@/i18n'
import { pronounce, speak, stopSpeaking } from '@/lib/speech'
import { minTouch, radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'
import { Sheet } from './Sheet'

export interface WordHit {
  word: string
  sentence: string | null
  page: number | null
  /** Ponto exato no livro (para "Ir para a página" nos Salvos). */
  locator?: string | null
}

const LOOKUP_RESULT = { ok: 'found', 'not-found': 'not_found', offline: 'error' } as const
const kindOf = (term: string) => (/\s/.test(term.trim()) ? 'phrase' : 'word')
const TARGET_LABEL = { 'pt-BR': 'dict.translation.toPt', es: 'dict.translation.toEs' } as const
const KNOWN_POS = new Set([
  'noun', 'verb', 'adjective', 'adverb', 'pronoun', 'preposition', 'conjunction', 'interjection',
  'determiner', 'article', 'numeral', 'exclamation',
])

/**
 * Dicionário da palavra tocada — o mesmo do desktop (DictionaryPopover.tsx),
 * adaptado ao toque: pronúncia US/UK/0.5× com a gravação do dicionário,
 * tradução, significado (com "ver verbete completo" e sinônimos que abrem o
 * próprio verbete), a frase com "Traduzir a frase", "Em outros contextos"
 * (seus livros · exemplos) e Salvar/Copiar.
 */
export function DictionarySheet({ hit, bookId, onClose, onNavigate }: {
  hit: WordHit | null
  bookId: string
  onClose: () => void
  onNavigate: (bookId: string, locator: string) => void
}) {
  const { t } = useI18n()
  const { c } = useTheme()
  const toast = useToast()
  const target = useTranslationTarget()
  // Um sinônimo tocado troca a palavra da folha (como no desktop).
  const [override, setOverride] = useState<{ from: WordHit; word: string } | null>(null)
  const word = hit ? (override?.from === hit ? override.word : hit.word) : ''
  const term = normalizeWord(word)
  const request = hit ? `${word}|${target}` : null

  const [result, setResult] = useState<{ request: string; entry: DictEntry } | null>(null)
  const [retry, setRetry] = useState(0)
  const [tab, setTab] = useState<'books' | 'examples'>('books')
  const [showAll, setShowAll] = useState<string | null>(null)
  const [sentenceTr, setSentenceTr] = useState<{ request: string; value: string | null | 'loading' } | null>(null)

  const saved = useLive('vocab', () => (term ? isSaved(term) : false), term)
  const ctx = useMemo(() => (term ? contexts(term) : null), [term])

  useEffect(() => {
    if (!hit || !request) return
    let alive = true
    lookup(word, target).then(e => {
      // Só o tipo e o resultado da consulta: a palavra nunca vai.
      track('word_looked_up', { kind: kindOf(word), result: LOOKUP_RESULT[e.status], from_cache: e.fromCache })
      if (alive) setResult({ request, entry: e })
    })
    return () => {
      alive = false
    }
  }, [hit, word, target, request, retry])
  useEffect(() => () => stopSpeaking(), [])

  if (!hit) return null

  const entry = result?.request === request ? result.entry : null
  const meanings = entry?.meanings ?? []
  const expanded = showAll === request
  const shownMeanings = expanded ? meanings : meanings.slice(0, 1)
  const examples = meanings.flatMap(m => m.definitions.filter(d => d.example).map(d => d.example!))
  const otherHits = (ctx?.hits ?? []).filter(h => !(h.bookId === bookId && h.page === hit.page))
  const booksCount = ctx ? Math.max(0, ctx.total - (ctx.hits.length - otherHits.length)) : 0
  const posLabel = (p: string) => (KNOWN_POS.has(p) ? t(`pos.${p}` as 'pos.noun') : p)
  const sentenceState = sentenceTr?.request === request ? sentenceTr.value : null
  const page = hit.page ?? 0

  const close = () => {
    setOverride(null)
    onClose()
  }

  const viewSaved = (savedTerm: string) => {
    close()
    router.push({ pathname: '/saved', params: { term: savedTerm } })
  }

  const save = () => {
    const e: DictEntry = entry ?? { term, headword: term, phonetic: null, audio: {}, meanings: [], translations: [], status: 'not-found', fromCache: false }
    saveWord(e, { bookId, page: hit.page, sentence: hit.sentence, locator: hit.locator ?? null })
    track('word_saved', { kind: kindOf(e.term) })
    toast({
      message: t('dict.savedToast', { term: e.term, page }),
      action: { label: t('dict.viewSaved'), onPress: () => viewSaved(e.term) },
    })
  }

  const copy = async () => {
    const lines = [entry?.headword ?? word, entry?.phonetic, entry?.translations.join(', ')].filter(Boolean)
    await Clipboard.setStringAsync(lines.join(' — '))
    toast({ message: t('dict.copied') })
  }

  const translateSentence = async () => {
    if (!hit.sentence || !target || !request) return
    setSentenceTr({ request, value: 'loading' })
    const value = await translateText(hit.sentence, target)
    setSentenceTr({ request, value })
  }

  return (
    <Sheet
      visible
      title={entry?.headword ?? word}
      titleStyle={styles.word}
      onClose={close}
      footer={
        <>
          {saved ? (
            <Button style={styles.flex} variant="secondary" label={t('dict.viewSaved')} onPress={() => viewSaved(term)} />
          ) : (
            <Button style={styles.flex} label={t('dict.saveWord')} arrow={false} onPress={save} />
          )}
          <Button variant="secondary" label={t('dict.copy')} onPress={copy} />
          {entry?.fromCache ? (
            <Text accessibilityLabel={t('dict.offlineReadyHint')} style={[type.caption, { color: c.textSecondary }]}>
              {t('dict.offlineReady')}
            </Text>
          ) : null}
        </>
      }
    >
      {/* Cabeçalho: classe gramatical, "Salva", forma, fonética e pronúncia */}
      <View style={styles.tags}>
        {meanings[0] ? <Tag label={posLabel(meanings[0].partOfSpeech)} /> : null}
        {saved ? <Tag label={t('dict.savedTag')} accent /> : null}
      </View>
      {entry && entry.headword !== entry.term ? (
        <Text style={[type.subhead, { color: c.textSecondary }]}>{t('dict.formOf', { headword: entry.headword, word })}</Text>
      ) : null}
      <View style={styles.row}>
        {entry?.phonetic ? <Text style={[type.body, { color: c.textSecondary }]}>{entry.phonetic}</Text> : !entry ? <Skeleton width={70} /> : null}
        <AudioButton label="US" a11y={t('dict.pronounceUS')} dark onPress={() => pronounce(entry, word, 'us')} />
        <AudioButton label="UK" a11y={t('dict.pronounceUK')} onPress={() => pronounce(entry, word, 'uk')} />
        <AudioButton label="0.5×" a11y={t('dict.listenSlow')} icon={false} onPress={() => pronounce(entry, word, 'us', 0.5)} />
      </View>

      {/* Tradução */}
      {target ? (
        <View style={[styles.translation, { backgroundColor: c.emberSoft }]}>
          <Languages size={20} color={c.ember} />
          <View style={styles.col}>
            <Text style={[type.caption, { color: c.emberText }]}>{t(TARGET_LABEL[target])}</Text>
            {!entry ? (
              <Skeleton width={180} />
            ) : entry.translations.length ? (
              <Text style={[type.button, { color: c.textPrimary }]}>{entry.translations.join(', ')}</Text>
            ) : (
              <Text style={[type.subhead, { color: c.textSecondary }]}>
                {entry.status === 'offline' ? t('dict.translation.offline') : t('dict.translation.none')}
              </Text>
            )}
          </View>
        </View>
      ) : null}

      {/* Significado */}
      <View style={styles.section}>
        <Label text={t('dict.meaning')} />
        {!entry ? (
          <>
            <Skeleton />
            <Skeleton width="70%" />
          </>
        ) : null}
        {entry?.status === 'offline' && !meanings.length ? (
          <>
            <Text style={[type.subhead, { color: c.textSecondary }]}>{t('dict.meaning.offline')}</Text>
            <Button variant="secondary" label={t('dict.retry')} onPress={() => setRetry(n => n + 1)} />
          </>
        ) : null}
        {entry?.status === 'not-found' ? <Text style={[type.subhead, { color: c.textSecondary }]}>{t('dict.notFound', { word })}</Text> : null}
        {shownMeanings.map(m => (
          <View key={m.partOfSpeech} style={styles.section}>
            {expanded ? <Tag label={posLabel(m.partOfSpeech)} /> : null}
            {m.definitions.slice(0, expanded ? 5 : 2).map((d, i) => (
              <View key={i} style={styles.def}>
                <Text style={[type.caption, styles.n, { color: c.textSecondary, borderColor: c.lineSoft }]}>{i + 1}</Text>
                <View style={styles.col}>
                  <Text style={[type.body, { color: c.textPrimary }]}>{d.definition}</Text>
                  {d.example ? <Text style={[styles.example, { color: c.textSecondary }]}>“{d.example}”</Text> : null}
                </View>
              </View>
            ))}
            {m.synonyms.length > 0 ? (
              <View style={styles.tags}>
                <Text style={[type.subhead, { color: c.textSecondary }]}>{t('dict.synonyms')}</Text>
                {m.synonyms.slice(0, 5).map(s => (
                  <Tag key={s} label={s} a11y={t('dict.lookUp', { word: s })} onPress={() => setOverride({ from: hit, word: s })} />
                ))}
              </View>
            ) : null}
          </View>
        ))}
        {meanings.length > 1 || (meanings[0]?.definitions.length ?? 0) > 2 ? (
          <LinkButton
            label={expanded ? t('dict.showLess') : t('dict.showAll', { pos: meanings.map(m => posLabel(m.partOfSpeech)).join(', ') })}
            onPress={() => setShowAll(expanded ? null : request)}
          />
        ) : null}
      </View>

      {/* Na frase */}
      {hit.sentence ? (
        <View style={styles.section}>
          <Label text={t('dict.inSentence', { page })} />
          <Text style={[styles.example, { color: c.textPrimary }]}>
            “<Highlighted sentence={hit.sentence} word={hit.word} color={c.highlight} />”
          </Text>
          {!target ? null : sentenceState === null ? (
            <LinkButton icon label={t('dict.translateSentence')} onPress={() => void translateSentence()} />
          ) : sentenceState === 'loading' ? (
            <Skeleton width="80%" />
          ) : (
            <Text style={[type.subhead, { color: c.textSecondary }]}>{sentenceState ?? t('dict.translateFailed')}</Text>
          )}
        </View>
      ) : null}

      {/* Em outros contextos */}
      <View style={styles.section}>
        <Label text={t('dict.otherContexts')} />
        <View accessibilityRole="tablist" style={[styles.segment, { backgroundColor: c.paper2 }]}>
          {(['books', 'examples'] as const).map(k => {
            const on = tab === k
            return (
              <Pressable
                key={k}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                onPress={() => setTab(k)}
                style={[styles.segItem, on && { backgroundColor: c.card }]}
              >
                <Text style={[type.callout, { color: on ? c.textPrimary : c.textSecondary }]}>
                  {k === 'books' ? t('dict.tab.books', { n: ctx ? booksCount : '…' }) : t('dict.tab.examples', { n: examples.length })}
                </Text>
              </Pressable>
            )
          })}
        </View>
        {tab === 'books' ? (
          otherHits.length ? (
            otherHits.slice(0, 3).map((h, i) => (
              <Pressable
                key={i}
                accessibilityRole="button"
                onPress={() => {
                  close()
                  onNavigate(h.bookId, h.locator)
                }}
                style={({ pressed }) => [styles.ctx, { backgroundColor: c.card, borderColor: c.lineSoft, opacity: pressed ? 0.85 : 1 }]}
              >
                <View style={styles.col}>
                  <Text style={[styles.example, { color: c.textPrimary }]}>
                    <Marked text={h.snippet} color={c.highlight} />
                  </Text>
                  <Text style={[type.caption, { color: c.textSecondary }]}>
                    {h.label && h.locator.startsWith('section:') ? `${h.title} · ${h.label}` : t('dict.hitSource', { title: h.title, page: h.page })}
                  </Text>
                </View>
                <ArrowUpRight size={18} color={c.textSecondary} />
              </Pressable>
            ))
          ) : (
            <Text style={[type.subhead, { color: c.textSecondary }]}>{ctx ? t('dict.noOtherHits') : t('dict.searchingBooks')}</Text>
          )
        ) : examples.length ? (
          examples.slice(0, 4).map((ex, i) => (
            <View key={i} style={[styles.ctx, { backgroundColor: c.card, borderColor: c.lineSoft }]}>
              <Text style={[styles.example, styles.flex, { color: c.textPrimary }]}>“{ex}”</Text>
              <IconButton accessibilityLabel={t('dict.listenExample')} icon={<Volume2 size={18} color={c.textPrimary} />} onPress={() => speak(ex)} />
            </View>
          ))
        ) : (
          <Text style={[type.subhead, { color: c.textSecondary }]}>{t('dict.noExamples')}</Text>
        )}
      </View>
    </Sheet>
  )
}

function Label({ text }: { text: string }) {
  const { c } = useTheme()
  return <Text style={[type.caption, styles.label, { color: c.textSecondary }]}>{text.toUpperCase()}</Text>
}

function Tag({ label, accent, a11y, onPress }: { label: string; accent?: boolean; a11y?: string; onPress?: () => void }) {
  const { c } = useTheme()
  const style = [styles.tag, { backgroundColor: accent ? c.emberSoft : c.paper2 }]
  const text = <Text style={[type.caption, { color: accent ? c.emberText : c.textPrimary }]}>{label}</Text>
  if (!onPress) return <View style={style}>{text}</View>
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={a11y} hitSlop={8} onPress={onPress} style={[style, styles.tagTouch]}>
      {text}
    </Pressable>
  )
}

function AudioButton({ label, a11y, dark, icon = true, onPress }: { label: string; a11y: string; dark?: boolean; icon?: boolean; onPress: () => void }) {
  const { c } = useTheme()
  const fg = dark ? c.onInk : c.textPrimary
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => [
        styles.audio,
        dark ? { backgroundColor: c.ink, borderColor: c.ink } : { backgroundColor: 'transparent', borderColor: c.lineStrong },
        { opacity: pressed ? 0.8 : 1 },
      ]}
    >
      {icon ? <Volume2 size={16} color={fg} /> : null}
      <Text style={[type.callout, { color: fg }]}>{label}</Text>
    </Pressable>
  )
}

function LinkButton({ label, icon, onPress }: { label: string; icon?: boolean; onPress: () => void }) {
  const { c } = useTheme()
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={8} style={styles.link}>
      {icon ? <Languages size={14} color={c.emberText} /> : null}
      <Text style={[type.callout, { color: c.emberText }]}>{label}</Text>
    </Pressable>
  )
}

function Skeleton({ width = '100%' }: { width?: number | `${number}%` }) {
  const { c } = useTheme()
  return <View style={[styles.skeleton, { width, backgroundColor: c.paper2 }]} />
}

/** Trecho do índice com a palavra entre « » (o snippet do FTS5), em destaque. */
function Marked({ text, color }: { text: string; color: string }) {
  const parts = text.split(/«|»/)
  return (
    <>
      {parts.map((p, i) => (i % 2 ? <Text key={i} style={{ backgroundColor: color }}>{p}</Text> : <Text key={i}>{p}</Text>))}
    </>
  )
}

function Highlighted({ sentence, word, color }: { sentence: string; word: string; color: string }) {
  const i = sentence.toLowerCase().indexOf(word.toLowerCase())
  if (i < 0) return <>{sentence}</>
  return (
    <>
      {sentence.slice(0, i)}
      <Text style={{ backgroundColor: color }}>{sentence.slice(i, i + word.length)}</Text>
      {sentence.slice(i + word.length)}
    </>
  )
}

const styles = StyleSheet.create({
  word: { fontFamily: 'Fraunces-Black', fontSize: 36, lineHeight: 40 },
  flex: { flex: 1 },
  col: { flex: 1, gap: 4 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  tag: { borderRadius: radius.full, paddingHorizontal: 10, paddingVertical: 4 },
  tagTouch: { minHeight: 32, justifyContent: 'center' },
  audio: { minHeight: minTouch - 4, paddingHorizontal: 16, borderRadius: radius.full, borderWidth: 1.5, flexDirection: 'row', alignItems: 'center', gap: 6 },
  translation: { flexDirection: 'row', gap: 12, borderRadius: radius.md, padding: 14, alignItems: 'flex-start' },
  section: { gap: 10 },
  label: { letterSpacing: 0.6 },
  def: { flexDirection: 'row', gap: 10 },
  n: { width: 22, height: 22, borderRadius: 11, borderWidth: 1, textAlign: 'center', lineHeight: 20 },
  example: { fontFamily: 'Literata-Italic', fontSize: 15, lineHeight: 22 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', minHeight: 36 },
  segment: { flexDirection: 'row', borderRadius: radius.md, padding: 4 },
  segItem: { flex: 1, minHeight: minTouch - 8, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm, paddingHorizontal: 8 },
  ctx: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: radius.md, borderWidth: 1, padding: 12 },
  skeleton: { height: 14, borderRadius: 7 },
})
