import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useI18n } from '@/i18n'
import { minTouch, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'
import type { TocItem } from './ReaderWeb'
import { Sheet } from './Sheet'

/** Sumário do livro (Figma M11). O capítulo atual aparece marcado. */
export function TocSheet({ visible, items, current, onPick, onClose }: {
  visible: boolean
  items: TocItem[]
  current: string | null
  onPick: (item: TocItem) => void
  onClose: () => void
}) {
  const { t } = useI18n()
  const { c } = useTheme()
  return (
    <Sheet visible={visible} title={t('reader.contents')} onClose={onClose}>
      {items.length === 0 ? <Text style={[type.body, { color: c.textSecondary }]}>{t('reader.contents.empty')}</Text> : null}
      <View>
      {items.map(it => {
        const on = !!current && it.label === current
        return (
          <Pressable
            key={`${it.id}-${it.label}`}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => onPick(it)}
            style={({ pressed }) => [styles.row, { paddingLeft: 4 + it.depth * 16, opacity: pressed ? 0.6 : 1, borderBottomColor: c.borderDefault }]}
          >
            <Text style={[on ? type.headline : type.body, { color: on ? c.brandAraucaria : c.textPrimary }]} numberOfLines={2}>
              {it.label}
            </Text>
          </Pressable>
        )
      })}
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  row: { minHeight: minTouch, justifyContent: 'center', paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
})
