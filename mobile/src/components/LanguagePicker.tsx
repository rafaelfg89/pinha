import { Pressable, StyleSheet, Text, View } from 'react-native'
import { LOCALES, intlLocale, useI18n, type LanguageSetting } from '@/i18n'
import { minTouch, radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

/**
 * Lista de opção única (Figma: Ajustes › Idioma do app). Cada idioma aparece no
 * próprio idioma, com accessibilityLanguage para o leitor de tela pronunciar certo.
 */
export function LanguagePicker() {
  const { c } = useTheme()
  const { t, setting, setLanguage } = useI18n()
  const options: { id: LanguageSetting; label: string; lang?: string }[] = [
    { id: 'system', label: t('settings.language.system') },
    ...LOCALES.map(l => ({ id: l.id as LanguageSetting, label: l.native, lang: intlLocale(l.id) })),
  ]
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={t('settings.language')} style={[styles.group, { backgroundColor: c.borderDefault }]}>
      {options.map(o => {
        const selected = o.id === setting
        return (
          <Pressable
            key={o.id}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            accessibilityLanguage={o.lang}
            onPress={() => setLanguage(o.id)}
            style={[styles.row, { backgroundColor: c.bgSurface }]}
          >
            <Text style={[type.body, styles.label, { color: c.textPrimary }]}>{o.label}</Text>
            <View
              style={[styles.radio, { borderColor: selected ? c.accentInk : c.textSecondary }]}
              importantForAccessibility="no-hide-descendants"
            >
              {selected ? <View style={[styles.dot, { backgroundColor: c.accentInk }]} /> : null}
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
