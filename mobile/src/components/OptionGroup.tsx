import { Pressable, StyleSheet, Text, View } from 'react-native'
import { minTouch, radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

export interface Option<T extends string> {
  id: T
  label: string
  /** Idioma do rótulo, para o leitor de tela pronunciar certo (ex.: "Español"). */
  lang?: string
}

/**
 * Lista de opção única (mesmo visual do LanguagePicker / Figma M21):
 * linhas de 56, círculo de seleção e `radio` + `checked` para o leitor de tela.
 */
export function OptionGroup<T extends string>({ label, options, value, onChange }: {
  label: string
  options: Option<T>[]
  value: T
  onChange: (v: T) => void
}) {
  const { c } = useTheme()
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={[styles.group, { backgroundColor: c.lineSoft }]}>
      {options.map(o => {
        const selected = o.id === value
        return (
          <Pressable
            key={o.id}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            accessibilityLanguage={o.lang}
            onPress={() => onChange(o.id)}
            style={[styles.row, { backgroundColor: c.card }]}
          >
            <Text style={[type.body, styles.label, { color: c.textPrimary }]}>{o.label}</Text>
            <View style={[styles.radio, { borderColor: selected ? c.emberText : c.textSecondary }]} importantForAccessibility="no-hide-descendants">
              {selected ? <View style={[styles.dot, { backgroundColor: c.emberText }]} /> : null}
            </View>
          </Pressable>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  group: { borderRadius: radius.lg, overflow: 'hidden', gap: 1 },
  row: { minHeight: Math.max(minTouch, 56), paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12 },
  label: { flex: 1 },
  radio: { width: 22, height: 22, borderRadius: radius.full, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 10, height: 10, borderRadius: radius.full },
})
