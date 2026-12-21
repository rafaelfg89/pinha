import { Search, X } from 'lucide-react-native'
import { Pressable, StyleSheet, TextInput, View, type StyleProp, type ViewStyle } from 'react-native'
import { useI18n } from '@/i18n'
import { radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

/** Campo de busca v2 (Figma: v2/Campo de busca): contorno ink de 1,5, cantos de 4, lupa e limpar. */
export function SearchField({ value, onChangeText, placeholder, style }: {
  value: string
  onChangeText: (v: string) => void
  placeholder: string
  style?: StyleProp<ViewStyle>
}) {
  const { c } = useTheme()
  const { t } = useI18n()
  return (
    <View style={[styles.box, { backgroundColor: c.card, borderColor: c.lineStrong }, style]}>
      <Search size={20} color={c.textPrimary} strokeWidth={2} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={c.textSecondary}
        accessibilityLabel={placeholder}
        returnKeyType="search"
        autoCorrect={false}
        style={[type.body, styles.input, { color: c.textPrimary }]}
      />
      {value ? (
        <Pressable accessibilityRole="button" accessibilityLabel={t('common.close')} hitSlop={10} onPress={() => onChangeText('')}>
          <X size={18} color={c.textSecondary} />
        </Pressable>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, borderRadius: radius.sm, borderWidth: 1.5, paddingHorizontal: 14 },
  input: { flex: 1, paddingVertical: 10 },
})
