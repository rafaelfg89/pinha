import { router } from 'expo-router'
import { BookOpen, Coffee, Minus, Plus, Star, Timer } from 'lucide-react-native'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import Svg, { Circle } from 'react-native-svg'
import { getPaperBook } from '@/data/paperBooks'
import { useI18n } from '@/i18n'
import { useActiveSession } from '@/reading/session'
import { clock } from '@/reading/timer'
import { minTouch, radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

// Peças da leitura no papel (Figma "Leitura física e cronômetro").

/** Selo "papel" ao lado ou abaixo da capa. */
export function PaperTag() {
  const { c } = useTheme()
  const { t } = useI18n()
  return (
    <View style={[styles.tag, { backgroundColor: c.paper2 }]}>
      <BookOpen size={12} color={c.textPrimary} strokeWidth={2.2} />
      <Text style={[type.caption, { color: c.textPrimary }]}>{t('paper.tag')}</Text>
    </View>
  )
}

/** Anel do cronômetro: trilho em lineSoft e progresso na cor da fase. */
export function TimerRing({ size, progress, color, track, stroke = 12 }: { size: number; progress: number; color: string; track: string; stroke?: number }) {
  const r = (size - stroke) / 2 - 1
  const len = 2 * Math.PI * r
  const p = Math.max(0, Math.min(1, progress))
  return (
    <Svg width={size} height={size} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
      <Circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        stroke={color}
        strokeWidth={stroke}
        fill="none"
        strokeDasharray={`${len} ${len}`}
        strokeDashoffset={len * (1 - p)}
        strokeLinecap="round"
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
    </Svg>
  )
}

/** Seletor de página com − e +, e o número editável no meio. */
export function PageStepper({ value, onChange, max, hint }: { value: number | null; onChange: (v: number | null) => void; max: number | null; hint?: string }) {
  const { c } = useTheme()
  const { t } = useI18n()
  const v = value ?? 0
  const set = (n: number) => onChange(Math.max(0, max ? Math.min(max, n) : n))
  return (
    <View style={[styles.stepper, { backgroundColor: c.card, borderColor: c.lineStrong }]}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('session.pageLess')} onPress={() => set(v - 1)} style={styles.stepBtn}>
        <Minus size={22} color={c.textPrimary} />
      </Pressable>
      <View style={styles.stepValue}>
        <View style={styles.stepRow}>
          <Text style={[type.title, { color: c.textPrimary }]}>{t('session.pagePrefix')}</Text>
          <TextInput
            value={value === null ? '' : String(value)}
            onChangeText={s => {
              const n = parseInt(s.replace(/\D/g, ''), 10)
              onChange(Number.isFinite(n) ? (max ? Math.min(max, n) : n) : null)
            }}
            keyboardType="number-pad"
            placeholder="0"
            placeholderTextColor={c.textSecondary}
            accessibilityLabel={t('session.pageQuestion')}
            style={[type.title, styles.stepInput, { color: c.textPrimary }]}
            selectTextOnFocus
          />
        </View>
        {hint ? <Text style={[type.caption, { color: c.textSecondary }]}>{hint}</Text> : null}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={t('session.pageMore')} onPress={() => set(v + 1)} style={styles.stepBtn}>
        <Plus size={22} color={c.textPrimary} />
      </Pressable>
    </View>
  )
}

/** Nota de 1 a 5 (opcional). Tocar na mesma estrela de novo limpa. */
export function StarRating({ value, onChange, size = 28 }: { value: number | null; onChange?: (v: number | null) => void; size?: number }) {
  const { c } = useTheme()
  const { t } = useI18n()
  return (
    <View
      style={styles.stars}
      accessibilityRole={onChange ? 'adjustable' : 'text'}
      accessibilityLabel={value ? t('paper.ratingA11y', { count: value }) : t('paper.noRating')}
      accessibilityActions={onChange ? [{ name: 'increment' }, { name: 'decrement' }] : undefined}
      onAccessibilityAction={e => {
        if (!onChange) return
        const cur = value ?? 0
        if (e.nativeEvent.actionName === 'increment') onChange(Math.min(5, cur + 1))
        if (e.nativeEvent.actionName === 'decrement') onChange(cur - 1 > 0 ? cur - 1 : null)
      }}
    >
      {[1, 2, 3, 4, 5].map(n => {
        const on = (value ?? 0) >= n
        const star = <Star size={size} color={on ? c.ember : c.lineSoft} fill={on ? c.ember : 'transparent'} strokeWidth={2} />
        return onChange ? (
          <Pressable key={n} onPress={() => onChange(value === n ? null : n)} hitSlop={6} importantForAccessibility="no">
            {star}
          </Pressable>
        ) : (
          <View key={n}>{star}</View>
        )
      })}
    </View>
  )
}

/** Cartão "Sessão em andamento" (Início e Biblioteca): volta para o cronômetro. */
export function ActiveSessionCard() {
  const { c } = useTheme()
  const { t } = useI18n()
  const { session, snap } = useActiveSession()
  if (!session || !snap) return null
  const book = getPaperBook(session.bookId)
  if (!book) return null
  const rest = snap.phase === 'rest' && !snap.paused
  const time = snap.phaseRemaining !== null ? clock(snap.phaseRemaining) : clock(snap.readSeconds)
  const label = session.endedAt
    ? t('session.card.ended')
    : snap.paused
      ? t('session.paused')
      : rest
        ? t('session.live.rest', { min: session.plan.restMinutes })
        : session.plan.mode === 'free'
          ? t('session.live.free')
          : t('session.live.reading', { block: snap.block, blocks: snap.blocks })
  const fg = rest ? c.onForest : c.textPrimary
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('session.card.a11y', { title: book.title, phase: label, time })}
      onPress={() => router.push({ pathname: '/session/[bookId]', params: { bookId: session.bookId } })}
      style={({ pressed }) => [styles.card, { backgroundColor: rest ? c.forest : c.emberSoft, opacity: pressed ? 0.9 : 1 }]}
    >
      {rest ? <Coffee size={22} color={fg} /> : <Timer size={22} color={c.emberText} />}
      <View style={styles.cardText}>
        <Text style={[type.callout, { color: rest ? fg : c.emberText, fontFamily: 'Shantell-Bold' }]}>{label}</Text>
        <Text style={[type.body, { color: fg }]} numberOfLines={1}>
          {book.title}
        </Text>
      </View>
      <Text style={[type.title, { color: fg }]}>{session.endedAt ? '' : time}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  tag: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', borderRadius: radius.full, paddingHorizontal: 8, paddingVertical: 2 },
  stepper: { flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderRadius: radius.sm, paddingHorizontal: 4, minHeight: 64 },
  stepBtn: { width: minTouch, height: minTouch, alignItems: 'center', justifyContent: 'center' },
  stepValue: { flex: 1, alignItems: 'center' },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepInput: { minWidth: 48, textAlign: 'center', paddingVertical: 0 },
  stars: { flexDirection: 'row', gap: 4 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: radius.md, padding: 14, minHeight: 64 },
  cardText: { flex: 1, gap: 2 },
})
