import { Check } from 'lucide-react-native'
import { StyleSheet, Text, View } from 'react-native'
import { localDay } from '@/data/db'
import { intlLocale, useI18n } from '@/i18n'
import type { Streak } from '@/lib/streak'
import { colors, radius, type } from '@/theme/tokens'

/** Dias com leitura, de segunda a domingo: a semana no Início, cinco semanas nas Estatísticas. */
export function StreakDays({ streak, weeks, label, textColor }: { streak: Streak; weeks: number; label: string; textColor: string }) {
  const { locale } = useI18n()
  const days = streak.calendar.slice(-weeks * 7)
  const today = localDay()
  // Os papéis claros valem nos dois temas: o certinho escuro por cima sempre se lê.
  const { sage, ember, ink } = { ...colors.light, ember: colors.dark.ember }
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} style={styles.rows}>
      <View style={styles.row}>
        {days.slice(0, 7).map(({ day }) => (
          <Text key={day} style={[type.caption, styles.name, { color: textColor }]}>
            {new Date(`${day}T12:00:00`).toLocaleDateString(intlLocale(locale), { weekday: 'narrow' })}
          </Text>
        ))}
      </View>
      {Array.from({ length: weeks }, (_, w) => (
        <View key={w} style={styles.row}>
          {days.slice(w * 7, w * 7 + 7).map(({ day, read }) => {
            const color = day === today ? ember : sage
            return (
              <View key={day} style={[styles.day, { borderColor: color, backgroundColor: read ? color : 'transparent', opacity: day > today ? 0.45 : 1 }]}>
                {read ? <Check size={15} strokeWidth={3} color={ink} /> : null}
              </View>
            )
          })}
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  rows: { gap: 6, alignSelf: 'stretch', maxWidth: 360 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  name: { width: 26, textAlign: 'center' },
  day: { width: 26, height: 26, borderRadius: radius.full, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
})
