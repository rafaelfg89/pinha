import Constants from 'expo-constants'
import { router } from 'expo-router'
import { ChevronRight, Minus, Plus } from 'lucide-react-native'
import { useState } from 'react'
import { StyleSheet, Text, TextInput, View } from 'react-native'
import { Mascot, PaperIcon } from '@/components/brand'
import { Button } from '@/components/Button'
import { IconButton } from '@/components/IconButton'
import { LanguagePicker } from '@/components/LanguagePicker'
import { OptionGroup } from '@/components/OptionGroup'
import { Screen } from '@/components/Screen'
import { useToast } from '@/components/Toast'
import { Card, ListRow, RowGroup, Toggle } from '@/components/ui'
import { clearDictionaryCache } from '@/data/dictionary'
import { settings, useSetting, type ThemeSetting, type TranslateSetting } from '@/data/settings'
import { useI18n } from '@/i18n'
import { READABLE_WIDTH } from '@/theme/layout'
import { radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

// Figma M17 · Ajustes (e M21 · Idioma do app). Mesmas opções do desktop
// (Settings.tsx): nome, idioma, tradução, tema, metas e cache do dicionário.
export default function SettingsScreen() {
  const { t } = useI18n()
  const { c } = useTheme()
  const toast = useToast()
  const consent = useSetting(settings.analyticsConsent)
  const translateTo = useSetting(settings.translateTo)
  const theme = useSetting(settings.theme)
  const daily = useSetting(settings.dailyGoalMinutes)
  const yearly = useSetting(settings.yearlyGoalBooks)
  const savedName = useSetting(settings.name)
  const [name, setName] = useState(savedName)

  return (
    <Screen title={t('tab.settings')} maxWidth={READABLE_WIDTH}>
      <RowGroup>
        <ListRow
          title={t('settings.account')}
          subtitle={t('settings.account.sub')}
          left={<Mascot pose="waving" size={34} />}
          right={<ChevronRight size={20} color={c.textSecondary} />}
          onPress={() => router.push('/sign-in')}
        />
      </RowGroup>

      <Section title={t('settings.name.title')} desc={t('settings.name.desc')}>
        <TextInput
          value={name}
          onChangeText={setName}
          onEndEditing={() => settings.setName(name)}
          onSubmitEditing={() => settings.setName(name)}
          placeholder={t('settings.name.placeholder')}
          placeholderTextColor={c.textSecondary}
          accessibilityLabel={t('settings.name.title')}
          maxLength={60}
          autoCapitalize="words"
          returnKeyType="done"
          style={[type.body, styles.input, { color: c.textPrimary, backgroundColor: c.card, borderColor: c.lineSoft }]}
        />
      </Section>

      <Section title={t('settings.language')}>
        <LanguagePicker />
      </Section>

      <Section title={t('settings.translateTo.title')} desc={t('settings.translateTo.desc')}>
        <OptionGroup<TranslateSetting>
          label={t('settings.translateTo.title')}
          value={translateTo}
          onChange={settings.setTranslateTo}
          options={[
            { id: 'auto', label: t('settings.translateTo.auto') },
            { id: 'pt-BR', label: 'Português (Brasil)', lang: 'pt-BR' },
            { id: 'es', label: 'Español', lang: 'es-ES' },
            { id: 'none', label: t('settings.translateTo.none') },
          ]}
        />
      </Section>

      <Section title={t('settings.theme.title')} desc={t('settings.theme.desc')}>
        <OptionGroup<ThemeSetting>
          label={t('settings.theme.title')}
          value={theme}
          onChange={settings.setTheme}
          options={[
            { id: 'system', label: t('settings.theme.system') },
            { id: 'light', label: t('settings.theme.light') },
            { id: 'dark', label: t('settings.theme.dark') },
          ]}
        />
      </Section>

      <Section title={t('settings.dailyGoal.title')} desc={t('settings.dailyGoal.desc')}>
        <Stepper
          label={t('settings.dailyGoal.title')}
          value={daily}
          unit={t('settings.dailyGoal.unit')}
          onChange={v => settings.setDailyGoalMinutes(v)}
          step={5}
          min={5}
          max={600}
        />
      </Section>

      <Section title={t('settings.yearlyGoal.title')}>
        <Stepper
          label={t('settings.yearlyGoal.title')}
          value={yearly}
          unit={t('settings.yearlyGoal.unit')}
          onChange={v => settings.setYearlyGoalBooks(v)}
          step={1}
          min={1}
          max={365}
        />
      </Section>

      <Section title={t('settings.dictionary.title')} desc={t('settings.dictionary.desc')}>
        <Button
          variant="secondary"
          label={t('settings.dictionary.clear')}
          onPress={() => {
            clearDictionaryCache()
            toast({ message: t('settings.dictionary.cleared') })
          }}
        />
      </Section>

      <RowGroup title={t('settings.privacy')}>
        <ListRow
          title={t('settings.analytics')}
          subtitle={t('settings.analytics.sub')}
          left={<PaperIcon name="stats" size={22} />}
          right={<Toggle label={t('settings.analytics')} value={consent === true} onValueChange={settings.setAnalyticsConsent} />}
        />
      </RowGroup>

      <RowGroup title={t('settings.about')}>
        <ListRow
          title="Pinha Book"
          subtitle={t('settings.version', { v: Constants.expoConfig?.version ?? '0.1.0' })}
          left={<PaperIcon name="pineNut" size={22} />}
        />
      </RowGroup>
    </Screen>
  )
}

function Section({ title, desc, children }: { title: string; desc?: string; children: React.ReactNode }) {
  const { c } = useTheme()
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={[type.caption, styles.caps, { color: c.textSecondary }]}>
        {title.toUpperCase()}
      </Text>
      {desc ? <Text style={[type.subhead, { color: c.textSecondary }]}>{desc}</Text> : null}
      {children}
    </View>
  )
}

/** Campo numérico com − e + (metas). Alvos de 48 e valor anunciado como "ajustável". */
function Stepper({ label, value, unit, onChange, step, min, max }: {
  label: string
  value: number
  unit: string
  onChange: (v: number) => void
  step: number
  min: number
  max: number
}) {
  const { t } = useI18n()
  const { c } = useTheme()
  const set = (v: number) => onChange(Math.min(max, Math.max(min, v)))
  return (
    <Card style={styles.stepper}>
      <IconButton
        variant="tonal"
        accessibilityLabel={t('settings.decrease', { what: label })}
        disabled={value <= min}
        icon={<Minus size={20} color={c.textPrimary} />}
        onPress={() => set(value - step)}
      />
      <View
        style={styles.stepValue}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ min, max, now: value, text: `${value} ${unit}` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={e => set(value + (e.nativeEvent.actionName === 'increment' ? step : -step))}
      >
        <Text style={[type.title, { color: c.textPrimary }]}>{value}</Text>
        <Text style={[type.subhead, { color: c.textSecondary }]}>{unit}</Text>
      </View>
      <IconButton
        variant="tonal"
        accessibilityLabel={t('settings.increase', { what: label })}
        disabled={value >= max}
        icon={<Plus size={20} color={c.textPrimary} />}
        onPress={() => set(value + step)}
      />
    </Card>
  )
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  caps: { letterSpacing: 0.8 },
  input: { minHeight: 48, borderRadius: radius.md, borderWidth: 1, paddingHorizontal: 14 },
  stepper: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, paddingHorizontal: 8 },
  stepValue: { flex: 1, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: 6 },
})
