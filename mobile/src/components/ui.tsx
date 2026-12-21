import type { ReactNode } from 'react'
import { Pressable, StyleSheet, Switch, Text, View, type StyleProp, type ViewStyle } from 'react-native'
import { minTouch, paperShadow, radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

/** Cartão v2: papel creme, borda leve, cantos quase retos e sombra suave. */
export function Card({ children, style, padded = true }: { children: ReactNode; style?: StyleProp<ViewStyle>; padded?: boolean }) {
  const { c } = useTheme()
  return (
    <View style={[styles.card, paperShadow, { backgroundColor: c.card, borderColor: c.lineSoft }, padded && styles.cardPad, style]}>
      {children}
    </View>
  )
}

/** Filtro (Figma: v2/Chip). Selecionado = preenchido em ink; normal = contorno ink. */
export function Chip({ label, selected, onPress }: { label: string; selected?: boolean; onPress?: () => void }) {
  const { c } = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      onPress={onPress}
      hitSlop={4}
      style={[styles.chip, selected ? { backgroundColor: c.ink, borderColor: c.ink } : { backgroundColor: 'transparent', borderColor: c.lineStrong }]}
    >
      <Text style={[type.callout, { color: selected ? c.onInk : c.textPrimary }]}>{label}</Text>
    </Pressable>
  )
}

/** Progresso v2: trilho fino em lineSoft e preenchimento ember. Sempre com texto ao lado. */
export function ProgressBar({ value, label, style, trackColor }: { value: number; label: string; style?: StyleProp<ViewStyle>; trackColor?: string }) {
  const { c } = useTheme()
  const pct = Math.max(0, Math.min(1, value))
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(pct * 100) }}
      style={[styles.track, { backgroundColor: trackColor ?? c.lineSoft }, style]}
    >
      <View style={[styles.fill, { width: `${pct * 100}%`, backgroundColor: c.ember }]} />
    </View>
  )
}

export function FormatBadge({ label }: { label: string }) {
  const { c } = useTheme()
  return (
    <View style={[styles.badge, { borderColor: c.lineSoft, backgroundColor: c.card }]} accessibilityLabel={label}>
      <Text style={[type.caption, styles.badgeText, { color: c.textPrimary }]}>{label}</Text>
    </View>
  )
}

/** Linha de lista/ajustes (Figma: Mobile/ListRow). A linha inteira é o alvo de toque. */
export function ListRow({ title, subtitle, value, left, right, onPress, accessibilityHint }: {
  title: string
  subtitle?: string
  value?: string
  left?: ReactNode
  right?: ReactNode
  onPress?: () => void
  accessibilityHint?: string
}) {
  const { c } = useTheme()
  const body = (
    <>
      {left ? <View style={[styles.rowIcon, { backgroundColor: c.paper2 }]}>{left}</View> : null}
      <View style={styles.rowText}>
        <Text style={[type.body, { color: c.textPrimary }]}>{title}</Text>
        {subtitle ? <Text style={[type.subhead, { color: c.textSecondary }]}>{subtitle}</Text> : null}
      </View>
      {value ? <Text style={[type.subhead, { color: c.textSecondary }]}>{value}</Text> : null}
      {right}
    </>
  )
  if (!onPress) return <View style={[styles.row, { backgroundColor: c.card }]}>{body}</View>
  return (
    <Pressable accessibilityRole="button" accessibilityHint={accessibilityHint} onPress={onPress} style={({ pressed }) => [styles.row, { backgroundColor: c.card, opacity: pressed ? 0.85 : 1 }]}>
      {body}
    </Pressable>
  )
}

/** Grupo de linhas com título em caixa alta (Figma: "Grupo: …"). */
export function RowGroup({ title, children }: { title?: string; children: ReactNode }) {
  const { c } = useTheme()
  return (
    <View style={styles.group}>
      {title ? (
        <Text accessibilityRole="header" style={[type.caption, styles.groupTitle, { color: c.textSecondary }]}>
          {title.toUpperCase()}
        </Text>
      ) : null}
      <View style={[styles.groupBody, paperShadow, { backgroundColor: c.lineSoft }]}>{children}</View>
    </View>
  )
}

/** Interruptor nativo nas cores v2 (ligado = ink). */
export function Toggle({ value, onValueChange, label }: { value: boolean; onValueChange: (v: boolean) => void; label: string }) {
  const { c } = useTheme()
  return (
    <Switch
      accessibilityLabel={label}
      value={value}
      onValueChange={onValueChange}
      trackColor={{ true: c.ink, false: c.textSecondary }}
      thumbColor={c.card}
    />
  )
}

export function SectionTitle({ children, action }: { children: string; action?: ReactNode }) {
  const { c } = useTheme()
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={[type.title, styles.sectionText, { color: c.textPrimary }]}>
        {children}
      </Text>
      {action}
    </View>
  )
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.md, borderWidth: 1 },
  cardPad: { padding: 16, gap: 12 },
  chip: { minHeight: 40, paddingHorizontal: 16, borderRadius: radius.full, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  track: { height: 4, borderRadius: radius.full, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: radius.full },
  badge: { borderWidth: 1, borderRadius: 4, paddingHorizontal: 6, paddingVertical: 1, alignSelf: 'flex-start' },
  badgeText: { fontSize: 11, lineHeight: 14 },
  row: { minHeight: 60, paddingHorizontal: 16, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 14 },
  rowIcon: { width: 36, height: 36, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1, gap: 2 },
  group: { gap: 8 },
  groupTitle: { letterSpacing: 0.8, paddingHorizontal: 4 },
  groupBody: { borderRadius: radius.md, overflow: 'hidden', gap: 1 },
  section: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: minTouch },
  sectionText: { flex: 1 },
})
