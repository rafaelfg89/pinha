import * as Clipboard from 'expo-clipboard'
import * as Speech from 'expo-speech'
import { Copy, Play } from 'lucide-react-native'
import { useCallback, useEffect, useState } from 'react'
import { AccessibilityInfo, ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { Button } from '@/components/Button'
import { IconButton } from '@/components/IconButton'
import { Card } from '@/components/ui'
import { lookup, normalizeWord, type DictEntry, type TranslateTarget } from '@/data/dictionary'
import { useLive } from '@/data/live'
import { isSaved, occurrencesOf, saveWord, unsaveWord } from '@/data/vocabulary'
import { useI18n } from '@/i18n'
import { minTouch, radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'
import { Sheet } from './Sheet'

export interface WordHit {
  word: string
  sentence: string | null
  page: number | null
}

const POS = ['noun', 'verb', 'adjective', 'adverb', 'pronoun', 'preposition', 'conjunction', 'interjection'] as const

/** Dicionário da palavra tocada (Figma M08 e A04 — ordem de leitura do leitor de tela). */
export function DictionarySheet({ hit, bookId, onClose }: { hit: WordHit | null; bookId: string; onClose: () => void }) {
  const { t, locale } = useI18n()
  const { c } = useTheme()
  const target: TranslateTarget | null = locale === 'pt-BR' ? 'pt-BR' : locale === 'es' ? 'es' : null
  const [attempt, setAttempt] = useState(0)
  const term = hit ? normalizeWord(hit.word) : ''
  const request = hit ? `${hit.word}|${target}|${attempt}` : null
  // Resultado da última consulta; vale só se for da palavra atual.
  const [result, setResult] = useState<{ request: string; entry: DictEntry | null } | null>(null)
  const saved = useLive('vocab', () => (term ? isSaved(term) : false), term)
  const seen = useLive('vocab', () => (term ? occurrencesOf(term) : []), term)

  useEffect(() => {
    if (!hit || !request) return
    let alive = true
    lookup(hit.word, target)
      .then(e => alive && setResult({ request, entry: e }))
      .catch(() => alive && setResult({ request, entry: null }))
    return () => {
      alive = false
    }
  }, [hit, request, target])
  const current = result && result.request === request ? result : null
  const entry = current?.entry ?? null
  const loading = !!hit && !current

  useEffect(() => () => void Speech.stop(), [])

  const speak = useCallback(
    (language: 'en-US' | 'en-GB', rate: number) => {
      void Speech.stop()
      Speech.speak(entry?.headword ?? hit?.word ?? '', { language, rate })
    },
    [entry, hit],
  )

  const toggleSave = () => {
    if (!hit) return
    if (saved) {
      unsaveWord(term)
      return
    }
    const e: DictEntry = entry ?? { term, headword: term, phonetic: null, meanings: [], translations: [], status: 'not-found' }
    saveWord(e, { bookId, page: hit.page, sentence: hit.sentence })
    AccessibilityInfo.announceForAccessibility(t('dict.saved'))
  }

  const copy = async () => {
    await Clipboard.setStringAsync(entry?.headword ?? hit?.word ?? '')
    AccessibilityInfo.announceForAccessibility(t('dict.copied'))
  }

  const meaning = entry?.meanings[0]
  const def = meaning?.definitions[0]
  const pos = meaning && (POS as readonly string[]).includes(meaning.partOfSpeech) ? t(`pos.${meaning.partOfSpeech}` as 'pos.noun') : meaning?.partOfSpeech
  const subtitle = [entry?.phonetic, pos].filter(Boolean).join(' · ')

  return (
    <Sheet
      visible={!!hit}
      title={entry?.headword ?? hit?.word ?? ''}
      titleStyle={styles.word}
      onClose={onClose}
      footer={
        <>
          <Button
            style={styles.flex}
            label={saved ? t('dict.saved') : t('dict.save')}
            variant={saved ? 'secondary' : 'primary'}
            hint={saved ? t('dict.unsave') : undefined}
            onPress={toggleSave}
          />
          <IconButton variant="tonal" accessibilityLabel={t('dict.copy')} icon={<Copy size={20} color={c.textPrimary} />} onPress={copy} />
        </>
      }
    >
      {subtitle ? <Text style={[type.subhead, { color: c.textSecondary, marginTop: -12 }]}>{subtitle}</Text> : null}

      <View style={styles.row}>
        <AudioChip label={t('dict.american')} a11y={t('dict.listen', { accent: t('dict.american') })} primary onPress={() => speak('en-US', 0.95)} />
        <AudioChip label={t('dict.british')} a11y={t('dict.listen', { accent: t('dict.british') })} onPress={() => speak('en-GB', 0.95)} />
        <AudioChip label={t('dict.slow')} a11y={t('dict.listen', { accent: t('dict.slow') })} onPress={() => speak('en-US', 0.5)} />
      </View>

      {loading ? (
        <View style={styles.loading} accessibilityLiveRegion="polite">
          <ActivityIndicator color={c.brandTerracotta} />
          <Text style={[type.body, { color: c.textSecondary }]}>{t('dict.loading', { word: hit?.word ?? '' })}</Text>
        </View>
      ) : null}

      {entry && entry.translations.length > 0 ? (
        <View style={[styles.translation, { backgroundColor: c.accentSoft }]}>
          <Text style={[type.caption, { color: c.accentInk, textTransform: 'uppercase' }]}>{t('dict.translation')}</Text>
          <Text style={[type.headline, { color: c.textPrimary }]}>{entry.translations.join(', ')}</Text>
        </View>
      ) : null}

      {def ? (
        <View style={styles.gap8}>
          <Text style={[type.body, { color: c.textPrimary }]}>{def.definition}</Text>
          {def.example ? <Text style={[type.reading, styles.example, { color: c.textSecondary }]}>“{def.example}”</Text> : null}
          {meaning && meaning.synonyms.length > 0 ? (
            <Text style={[type.subhead, { color: c.textSecondary }]}>{t('dict.synonyms', { list: meaning.synonyms.slice(0, 4).join(', ') })}</Text>
          ) : null}
        </View>
      ) : null}

      {entry && entry.status !== 'ok' ? (
        <View style={styles.gap8}>
          <Text style={[type.headline, { color: c.textPrimary }]}>{entry.status === 'offline' ? t('dict.offline.title') : t('dict.notFound.title')}</Text>
          <Text style={[type.body, { color: c.textSecondary }]}>
            {entry.status === 'offline' ? t('dict.offline.text') : t('dict.notFound.text', { word: hit?.word ?? '' })}
          </Text>
          {entry.status === 'offline' ? <Button variant="secondary" label={t('dict.retry')} onPress={() => setAttempt(a => a + 1)} /> : null}
        </View>
      ) : null}

      {seen.length > 0 ? (
        <View style={styles.gap8}>
          <Text accessibilityRole="header" style={[type.headline, { color: c.textPrimary }]}>{t('dict.contexts')}</Text>
          {seen.map((o, i) => (
            <Card key={i} style={styles.context}>
              <Text style={[type.reading, styles.contextText, { color: c.textPrimary }]} numberOfLines={3}>
                {o.sentence}
              </Text>
              {o.title ? (
                <Text style={[type.caption, { color: c.textSecondary }]}>
                  {o.page ? t('dict.contextFrom', { title: o.title, page: o.page }) : o.title}
                </Text>
              ) : null}
            </Card>
          ))}
        </View>
      ) : null}

    </Sheet>
  )
}

function AudioChip({ label, a11y, primary, onPress }: { label: string; a11y: string; primary?: boolean; onPress: () => void }) {
  const { c } = useTheme()
  const fg = primary ? c.textInverse : c.textPrimary
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => [
        styles.chip,
        primary ? { backgroundColor: c.brandAraucaria, borderColor: c.brandAraucaria } : { backgroundColor: c.bgSurface, borderColor: c.borderDefault },
        { opacity: pressed ? 0.8 : 1 },
      ]}
    >
      {primary ? <Play size={14} color={fg} fill={fg} /> : null}
      <Text style={[type.callout, { color: fg }]}>{label}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  word: { fontSize: 30, lineHeight: 36 },
  flex: { flex: 1 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: minTouch - 8,
    paddingHorizontal: 16,
    borderRadius: radius.full,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  translation: { borderRadius: radius.md, padding: 14, gap: 4 },
  gap8: { gap: 8 },
  example: { fontFamily: 'Literata-Italic', fontSize: 15, lineHeight: 22 },
  context: { gap: 4, paddingVertical: 12 },
  contextText: { fontFamily: 'Literata-Italic', fontSize: 15, lineHeight: 22 },
})
