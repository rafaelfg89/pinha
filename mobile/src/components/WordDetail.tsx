import * as Clipboard from 'expo-clipboard'
import { router } from 'expo-router'
import { Copy, Trash2, Volume2 } from 'lucide-react-native'
import { useMemo } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { Button } from '@/components/Button'
import { IconButton } from '@/components/IconButton'
import { useToast } from '@/components/Toast'
import { useLive } from '@/data/live'
import { contexts } from '@/data/textIndex'
import { getWord, removeWord, setWordStatus } from '@/data/vocabulary'
import { useI18n } from '@/i18n'
import { relativeTime } from '@/lib/format'
import { pronounce } from '@/lib/speech'
import { minTouch, radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

const KNOWN_POS = new Set(['noun', 'verb', 'adjective', 'adverb', 'pronoun', 'preposition', 'conjunction', 'interjection', 'determiner', 'article', 'numeral', 'exclamation'])

/**
 * Detalhe da palavra salva — o mesmo do desktop (Saved.tsx): pronúncia
 * US/UK/0.5×, copiar e remover (com "Desfazer"), tradução, significados,
 * onde você encontrou (com "Ir para a página"), outros contextos nos seus
 * livros e o estado (aprendendo / dominada).
 */
export function WordDetail({ term, onRemoved }: { term: string; onRemoved?: () => void }) {
  const { t, locale } = useI18n()
  const { c } = useTheme()
  const toast = useToast()
  const w = useLive('vocab', () => getWord(term), term)
  const ctx = useMemo(() => contexts(term, 6), [term])
  if (!w) return null
  const entry = w.entry
  const posLabel = (p: string) => (KNOWN_POS.has(p) ? t(`pos.${p}`) : p)
  const statusLabel = t(`saved.status.${w.status}`)

  const copy = async () => {
    await Clipboard.setStringAsync([w.term, w.ipa, w.translation].filter(Boolean).join(' — '))
    toast({ message: t('saved.detail.copied') })
  }
  const remove = () => {
    const undo = removeWord(w.term)
    onRemoved?.()
    toast({ message: t('saved.words.removed', { term: w.term }), action: undo ? { label: t('common.undo'), onPress: undo } : undefined })
  }

  return (
    <View style={styles.root}>
      <View style={styles.head}>
        <Text accessibilityRole="header" style={[type.largeTitle, { color: c.textPrimary }]}>{entry?.headword ?? w.term}</Text>
        {entry?.meanings[0] ? <Tag label={posLabel(entry.meanings[0].partOfSpeech)} /> : null}
        <Tag label={statusLabel} accent />
        <View style={styles.flex} />
        <IconButton variant="tonal" accessibilityLabel={t('saved.detail.remove')} icon={<Trash2 size={20} color={c.textPrimary} />} onPress={remove} />
      </View>
      <View style={styles.row}>
        {w.ipa ? <Text style={[type.body, { color: c.textSecondary }]}>{w.ipa}</Text> : null}
        <Pill label="US" a11y={t('saved.detail.listenUs')} dark onPress={() => pronounce(entry, w.term, 'us')} />
        <Pill label="UK" a11y={t('saved.detail.listenUk')} onPress={() => pronounce(entry, w.term, 'uk')} />
        <Pill label="0.5×" a11y={t('saved.detail.slow')} icon={false} onPress={() => pronounce(entry, w.term, 'us', 0.5)} />
        <Pill label={t('saved.detail.copy')} a11y={t('saved.detail.copy')} copy onPress={copy} />
      </View>

      {w.translation ? (
        <View style={[styles.translation, { backgroundColor: c.emberSoft }]}>
          <Text style={[type.caption, { color: c.emberText }]}>{t('saved.detail.translation')}</Text>
          <Text style={[type.headline, { color: c.textPrimary }]}>{w.translation}</Text>
        </View>
      ) : null}

      <Section title={t('saved.detail.meaning')}>
        {entry?.meanings.length ? (
          entry.meanings.slice(0, 3).map(m => (
            <View key={m.partOfSpeech} style={styles.gap8}>
              {entry.meanings.length > 1 ? <Tag label={posLabel(m.partOfSpeech)} /> : null}
              {m.definitions.slice(0, 3).map((d, i) => (
                <View key={i} style={styles.def}>
                  <Text style={[type.caption, styles.n, { color: c.textSecondary, borderColor: c.lineSoft }]}>{i + 1}</Text>
                  <View style={styles.col}>
                    <Text style={[type.body, { color: c.textPrimary }]}>{d.definition}</Text>
                    {d.example ? <Text style={[styles.example, { color: c.textSecondary }]}>“{d.example}”</Text> : null}
                  </View>
                </View>
              ))}
              {m.synonyms.length ? (
                <Text style={[type.subhead, { color: c.textSecondary }]}>
                  {t('saved.detail.synonyms')}: {m.synonyms.slice(0, 6).join(', ')}
                </Text>
              ) : null}
            </View>
          ))
        ) : (
          <Text style={[type.subhead, { color: c.textSecondary }]}>{t('saved.detail.noDefinition')}</Text>
        )}
      </Section>

      <Section title={t('saved.detail.whereFound')}>
        {w.occurrences.map((o, i) => (
          <View key={i} style={[styles.card, { backgroundColor: c.card, borderColor: c.lineSoft }]}>
            {o.sentence ? <Text style={[styles.example, { color: c.textPrimary }]}>“{o.sentence}”</Text> : null}
            <Text style={[type.caption, { color: c.textSecondary }]}>
              {o.title
                ? t('saved.detail.occurrence', { title: o.title, page: o.page ?? '—', when: relativeTime(t, locale, o.createdAt) })
                : t('saved.detail.bookRemoved')}
            </Text>
            {o.bookId && o.title ? (
              <Button
                variant="secondary"
                label={t('saved.detail.goToPage', { page: o.page ?? '' })}
                onPress={() => router.push({ pathname: '/reader/[id]', params: { id: o.bookId!, at: o.locator ?? String(o.page ?? '') } })}
              />
            ) : null}
          </View>
        ))}
      </Section>

      <Section title={`${t('saved.detail.otherContexts')}${ctx.total ? ` · ${t('saved.detail.occurrences', { count: ctx.total })}` : ''}`}>
        {ctx.hits.length ? (
          ctx.hits.map((h, i) => (
            <Pressable
              key={i}
              accessibilityRole="button"
              onPress={() => router.push({ pathname: '/reader/[id]', params: { id: h.bookId, at: h.locator } })}
              style={[styles.card, { backgroundColor: c.card, borderColor: c.lineSoft }]}
            >
              <Text style={[styles.example, { color: c.textPrimary }]}>{h.snippet.replace(/[«»]/g, '')}</Text>
              <Text style={[type.caption, { color: c.textSecondary }]}>
                {h.label && h.locator.startsWith('section:') ? `${h.title} · ${h.label}` : t('saved.detail.contextSource', { title: h.title, page: h.page })}
              </Text>
            </Pressable>
          ))
        ) : (
          <Text style={[type.subhead, { color: c.textSecondary }]}>{t('saved.detail.noContexts')}</Text>
        )}
      </Section>

      <View style={styles.actions}>
        {w.status === 'known' ? (
          <Button variant="secondary" label={t('saved.detail.backToLearning')} onPress={() => setWordStatus(w.term, 'learning')} />
        ) : (
          <Button label={t('saved.detail.markKnown')} onPress={() => setWordStatus(w.term, 'known')} />
        )}
        {w.status === 'new' ? <Button variant="secondary" label={t('saved.detail.markLearning')} onPress={() => setWordStatus(w.term, 'learning')} /> : null}
        <Text style={[type.subhead, { color: c.textSecondary }]}>
          {t('saved.detail.lookups', { count: w.lookupCount, when: relativeTime(t, locale, w.createdAt) })}
        </Text>
      </View>
    </View>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const { c } = useTheme()
  return (
    <View style={styles.gap8}>
      <Text accessibilityRole="header" style={[type.caption, styles.label, { color: c.textSecondary }]}>{title.toUpperCase()}</Text>
      {children}
    </View>
  )
}

function Tag({ label, accent }: { label: string; accent?: boolean }) {
  const { c } = useTheme()
  return (
    <View style={[styles.tag, { backgroundColor: accent ? c.emberSoft : c.paper2 }]}>
      <Text style={[type.caption, { color: accent ? c.emberText : c.textPrimary }]}>{label}</Text>
    </View>
  )
}

function Pill({ label, a11y, dark, icon = true, copy, onPress }: { label: string; a11y: string; dark?: boolean; icon?: boolean; copy?: boolean; onPress: () => void }) {
  const { c } = useTheme()
  const fg = dark ? c.onInk : c.textPrimary
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => [
        styles.pill,
        dark ? { backgroundColor: c.ink, borderColor: c.ink } : { backgroundColor: c.card, borderColor: c.lineSoft },
        { opacity: pressed ? 0.8 : 1 },
      ]}
    >
      {copy ? <Copy size={16} color={fg} /> : icon ? <Volume2 size={16} color={fg} /> : null}
      <Text style={[type.callout, { color: fg }]}>{label}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  root: { gap: 18 },
  flex: { flex: 1 },
  col: { flex: 1, gap: 4 },
  head: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  tag: { borderRadius: radius.full, paddingHorizontal: 10, paddingVertical: 4 },
  pill: { minHeight: minTouch - 8, paddingHorizontal: 14, borderRadius: radius.full, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  translation: { borderRadius: radius.md, padding: 14, gap: 4 },
  gap8: { gap: 8 },
  label: { letterSpacing: 0.6 },
  def: { flexDirection: 'row', gap: 10 },
  n: { width: 22, height: 22, borderRadius: 11, borderWidth: 1, textAlign: 'center', lineHeight: 20 },
  example: { fontFamily: 'Literata-Italic', fontSize: 15, lineHeight: 22 },
  card: { borderRadius: radius.md, borderWidth: 1, padding: 12, gap: 8 },
  actions: { gap: 10, alignItems: 'flex-start' },
})
