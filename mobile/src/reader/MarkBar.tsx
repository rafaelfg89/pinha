import { BookOpen, Check, Copy, Trash2, X } from 'lucide-react-native'
import { Pressable, StyleSheet, View } from 'react-native'
import { IconButton } from '@/components/IconButton'
import { HIGHLIGHT_COLORS, type HighlightColor } from '@/data/highlights'
import { useI18n } from '@/i18n'
import { MARK_COLORS, minTouch, paperShadow, radius } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

interface Props {
  /** A cor, quando o trecho já está marcado. */
  selected?: HighlightColor
  /** Palavra tocada dentro de um trecho marcado, para o dicionário. */
  word?: string | null
  onColor: (color: HighlightColor) => void
  onLookup?: () => void
  onCopy: () => void
  onRemove?: () => void
  onClose: () => void
}

/** Barra flutuante do leitor: marcar o trecho selecionado, ou mudar um que já está marcado. */
export function MarkBar({ selected, word, onColor, onLookup, onCopy, onRemove, onClose }: Props) {
  const { t } = useI18n()
  const { c, scheme } = useTheme()
  return (
    <View style={styles.wrap} pointerEvents="box-none">
      <View style={[styles.bar, paperShadow, { backgroundColor: c.card, borderColor: c.lineSoft }]} accessibilityLabel={t(selected ? 'mark.ariaLabel' : 'mark.add')}>
        {HIGHLIGHT_COLORS.map(color => (
          <Pressable
            key={color}
            accessibilityRole="button"
            accessibilityLabel={`${t(selected ? 'mark.colors' : 'mark.add')}: ${t(`mark.color.${color}`)}`}
            accessibilityState={{ selected: selected === color }}
            onPress={() => onColor(color)}
            style={styles.target}
          >
            <View style={[styles.swatch, { backgroundColor: MARK_COLORS[scheme][color], borderColor: c.lineStrong }]}>
              {selected === color ? <Check size={18} strokeWidth={3} color={c.textPrimary} /> : null}
            </View>
          </Pressable>
        ))}
        <View style={[styles.divider, { backgroundColor: c.lineSoft }]} />
        {word && onLookup ? <IconButton accessibilityLabel={t('mark.lookup', { word })} icon={<BookOpen size={20} color={c.textPrimary} />} onPress={onLookup} /> : null}
        <IconButton accessibilityLabel={t('mark.copy')} icon={<Copy size={20} color={c.textPrimary} />} onPress={onCopy} />
        {onRemove ? <IconButton accessibilityLabel={t('mark.remove')} icon={<Trash2 size={20} color={c.danger} />} onPress={onRemove} /> : null}
        <IconButton accessibilityLabel={t('common.close')} icon={<X size={20} color={c.textPrimary} />} onPress={onClose} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 8, right: 8, bottom: 12, alignItems: 'center' },
  bar: { flexDirection: 'row', alignItems: 'center', borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 4, paddingVertical: 4 },
  target: { width: 44, height: minTouch, alignItems: 'center', justifyContent: 'center' },
  swatch: { width: 32, height: 32, borderRadius: radius.full, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  divider: { width: 1, height: 28, marginHorizontal: 4 },
})
