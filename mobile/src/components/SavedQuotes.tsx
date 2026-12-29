import { router } from 'expo-router'
import { Trash2 } from 'lucide-react-native'
import type { ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { Button } from '@/components/Button'
import { IconButton } from '@/components/IconButton'
import { Screen } from '@/components/Screen'
import { StateView } from '@/components/StateView'
import { useToast } from '@/components/Toast'
import { addHighlight, listHighlights, removeHighlight, type Highlight } from '@/data/highlights'
import { useLive } from '@/data/live'
import { useI18n } from '@/i18n'
import { relativeTime } from '@/lib/format'
import { MARK_COLORS, radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

/** Trechos marcados no leitor, do mais novo ao mais antigo. O toque abre o livro no ponto. */
export function SavedQuotes({ tabs }: { tabs: ReactNode }) {
  const { t, locale } = useI18n()
  const { c, scheme } = useTheme()
  const toast = useToast()
  const quotes = useLive('highlights', listHighlights)

  if (!quotes.length) {
    return (
      <Screen title={t('saved.title')}>
        {tabs}
        <StateView art="personRibbon" title={t('saved.quotes.emptyTitle')} text={t('saved.quotes.empty')}>
          <Button label={t('saved.empty.open')} onPress={() => router.push('/library')} />
        </StateView>
      </Screen>
    )
  }

  const open = ({ bookId, locator, page }: Highlight) =>
    router.push({ pathname: '/reader/[id]', params: { id: bookId, at: locator ?? String(page ?? 1) } })
  const remove = (h: Highlight) => {
    removeHighlight(h.id)
    toast({ message: t('mark.removed'), action: { label: t('mark.undo'), onPress: () => void addHighlight(h) } })
  }
  const source = (h: Highlight) => {
    const when = relativeTime(t, locale, h.createdAt)
    return h.page ? t('saved.quotes.source', { title: h.title, page: h.page, when }) : `${h.title} · ${when}`
  }

  return (
    <Screen title={t('saved.title')} tagline={t('saved.quotes', { count: quotes.length })}>
      {tabs}
      {quotes.map(h => (
        <View key={h.id} style={[styles.card, { backgroundColor: c.card, borderColor: c.lineSoft, borderLeftColor: MARK_COLORS[scheme][h.color] }]}>
          <Pressable accessibilityRole="button" accessibilityHint={t('saved.quotes.open')} onPress={() => open(h)} style={styles.text}>
            <Text numberOfLines={6} style={[type.body, { color: c.textPrimary }]}>
              {h.text}
            </Text>
            <Text style={[type.caption, { color: c.textSecondary }]}>{source(h)}</Text>
          </Pressable>
          <IconButton accessibilityLabel={t('mark.remove')} icon={<Trash2 size={20} color={c.textSecondary} />} onPress={() => remove(h)} />
        </View>
      ))}
    </Screen>
  )
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', borderWidth: 1, borderLeftWidth: 6, borderRadius: radius.md, paddingVertical: 8, paddingRight: 4 },
  text: { flex: 1, gap: 6, paddingVertical: 4, paddingHorizontal: 12 },
})
