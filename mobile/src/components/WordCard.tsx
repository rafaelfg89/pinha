import { Volume2 } from 'lucide-react-native'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

/**
 * Cartão de palavra (Figma: v2/Cartão de palavra): palavra em Fraunces, IPA,
 * tradução, origem ("Frankenstein · pág. 58") e o botão redondo de ouvir.
 */
export function WordCard({ term, ipa, translation, source, selected, listenLabel, onListen, onPress }: {
  term: string
  ipa?: string | null
  translation?: string | null
  source?: string | null
  selected?: boolean
  listenLabel: string
  onListen: () => void
  onPress?: () => void
}) {
  const { c } = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: selected ? c.paper2 : c.card, borderColor: selected ? c.lineStrong : c.lineSoft, opacity: pressed ? 0.85 : 1 },
      ]}
    >
      <View style={styles.text}>
        <View style={styles.top}>
          <Text style={[type.headline, { color: c.textPrimary }]}>{term}</Text>
          {ipa ? <Text style={[type.caption, { color: c.textSecondary }]}>{ipa}</Text> : null}
        </View>
        {translation ? (
          <Text numberOfLines={2} style={[type.body, { color: c.textPrimary }]}>
            {translation}
          </Text>
        ) : null}
        {source ? <Text style={[type.caption, { color: c.textSecondary }]}>{source}</Text> : null}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={listenLabel} hitSlop={6} onPress={onListen} style={[styles.listen, { backgroundColor: c.paper2 }]}>
        <Volume2 size={20} color={c.textPrimary} strokeWidth={2} />
      </Pressable>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16, borderRadius: radius.md, borderWidth: 1 },
  text: { flex: 1, gap: 2 },
  top: { flexDirection: 'row', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' },
  listen: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
})
