import { Minus, Plus, type LucideIcon } from 'lucide-react-native'
import type { ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { IconButton } from '@/components/IconButton'
import { Card } from '@/components/ui'
import { useI18n } from '@/i18n'
import { radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

// Peças das telas de Ajustes. Linhas de RowGroup com 60 de altura: a linha inteira é o alvo.

/** Um assunto dentro da categoria: título, explicação curta e o controle. */
export function Group({ title, desc, children }: { title: string; desc?: string; children?: ReactNode }) {
  const { c } = useTheme()
  return (
    <View style={styles.group}>
      <View style={styles.groupHead}>
        <Text accessibilityRole="header" style={[type.headline, { color: c.textPrimary }]}>
          {title}
        </Text>
        {desc ? <Text style={[type.subhead, { color: c.textSecondary }]}>{desc}</Text> : null}
      </View>
      {children}
    </View>
  )
}

/** Chave liga/desliga: o leitor de tela lê a linha inteira como um só interruptor. */
export function SwitchRow({ title, desc, value, onChange }: { title: string; desc: string; value: boolean; onChange: (on: boolean) => void }) {
  const { c } = useTheme()
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      accessibilityLabel={title}
      accessibilityHint={desc}
      onPress={() => onChange(!value)}
      style={[styles.row, { backgroundColor: c.card }]}
    >
      <View style={styles.text}>
        <Text style={[type.body, { color: c.textPrimary }]}>{title}</Text>
        <Text style={[type.subhead, { color: c.textSecondary }]}>{desc}</Text>
      </View>
      {/* Desenhada: na nativa do Android, o botão some contra o cartão no tema escuro. Ligada = cheia e à direita. */}
      <View style={[styles.track, value ? { backgroundColor: c.ink, borderColor: c.ink, alignItems: 'flex-end' } : { borderColor: c.textSecondary }]}>
        <View style={[styles.thumb, { backgroundColor: value ? c.onInk : c.textSecondary }]} />
      </View>
    </Pressable>
  )
}

/** Uma ação ou um link (sair, baixar, créditos). As que apagam algo ficam em vermelho e sempre pedem confirmação. */
export function ActionRow({ title, value, icon: Icon, destructive, disabled, role = 'button', onPress }: {
  title: string
  /** Texto curto embaixo do título (ex.: o nome da fonte, nos créditos). */
  value?: string
  icon: LucideIcon
  destructive?: boolean
  disabled?: boolean
  role?: 'button' | 'link'
  onPress: () => void
}) {
  const { c } = useTheme()
  const color = destructive ? c.danger : c.textPrimary
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.row, { backgroundColor: pressed ? c.paper2 : c.card, opacity: disabled ? 0.6 : 1 }]}
    >
      <View style={styles.text}>
        <Text style={[type.body, { color }]}>{title}</Text>
        {value ? <Text style={[type.subhead, { color: c.textSecondary }]}>{value}</Text> : null}
      </View>
      <Icon size={20} color={color} strokeWidth={2} />
    </Pressable>
  )
}

/** Campo numérico com − e + (metas). Alvos de 48 e valor anunciado como "ajustável". */
export function Stepper({ label, value, unit, onChange, step, min, max }: {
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
  group: { gap: 10 },
  groupHead: { gap: 2 },
  row: { minHeight: 60, paddingHorizontal: 16, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 14 },
  text: { flex: 1, gap: 2 },
  track: { width: 50, height: 30, borderRadius: radius.full, borderWidth: 2, padding: 4, justifyContent: 'center' },
  thumb: { width: 18, height: 18, borderRadius: radius.full },
  stepper: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, paddingHorizontal: 8 },
  stepValue: { flex: 1, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: 6 },
})
