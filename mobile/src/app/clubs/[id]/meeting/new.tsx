import { router, useLocalSearchParams } from 'expo-router'
import { Minus, Plus } from 'lucide-react-native'
import { useMemo, useState, type ReactNode } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { Button } from '@/components/Button'
import { Screen } from '@/components/Screen'
import { useToast } from '@/components/Toast'
import { Chip } from '@/components/ui'
import { useRemote } from '@/components/useRemote'
import { clubErrorKey, createMeeting, getClub } from '@/data/clubs'
import { intlLocale, useI18n } from '@/i18n'
import { READABLE_WIDTH } from '@/theme/layout'
import { radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

const DAYS = 28
const STEP = 15

// Marcar encontro (quem cuida do clube). Dia nos próximos 28 dias e horário de
// 15 em 15 minutos; o resto (o link da sala) vem na hora de abrir.
export default function NewMeetingScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { t, locale } = useI18n()
  const { c } = useTheme()
  const toast = useToast()
  const club = useRemote(() => getClub(id), id)
  const days = useMemo(() => {
    const today = new Date()
    return Array.from({ length: DAYS }, (_, i) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + i + 1))
  }, [])
  const [day, setDay] = useState(6)
  const [minutes, setMinutes] = useState(19 * 60 + 30)
  const [stageId, setStageId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const at = new Date(days[day].getFullYear(), days[day].getMonth(), days[day].getDate(), Math.floor(minutes / 60), minutes % 60)
  const time = at.toLocaleTimeString(intlLocale(locale), { hour: '2-digit', minute: '2-digit' })
  const stages = club.data?.book?.stages ?? []
  const current = stageId ?? stages.find(s => s.current)?.id ?? null

  const save = async () => {
    setSaving(true)
    try {
      const { id: meetingId } = await createMeeting(id, at.toISOString(), current)
      router.replace({ pathname: '/clubs/[id]/meeting/[meetingId]', params: { id, meetingId } })
    } catch (e) {
      toast({ message: t(clubErrorKey(e)) })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Screen title={t('clubs.meeting.newTitle')} onBack={() => router.back()} maxWidth={READABLE_WIDTH}>
      <Text style={[type.callout, { color: c.textPrimary }]}>{t('clubs.meeting.day')}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.days}>
        {days.map((d, i) => {
          const on = i === day
          return (
            <Pressable
              key={d.toISOString()}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={d.toLocaleDateString(intlLocale(locale), { weekday: 'long', day: 'numeric', month: 'long' })}
              onPress={() => setDay(i)}
              style={[styles.day, { backgroundColor: on ? c.ink : c.card }]}
            >
              <Text style={[type.caption, { color: on ? c.onInk : c.textSecondary }]}>{d.toLocaleDateString(intlLocale(locale), { weekday: 'short' })}</Text>
              <Text style={[type.title, { color: on ? c.onInk : c.textPrimary }]}>{d.getDate()}</Text>
              <Text style={[type.caption, { color: on ? c.onInk : c.textSecondary }]}>{d.toLocaleDateString(intlLocale(locale), { month: 'short' })}</Text>
            </Pressable>
          )
        })}
      </ScrollView>

      <Text style={[type.callout, { color: c.textPrimary }]}>{t('clubs.meeting.time')}</Text>
      <View style={[styles.time, { backgroundColor: c.card }]}>
        <Step label={t('clubs.meeting.earlier')} onPress={() => setMinutes(m => Math.max(6 * 60, m - STEP))} icon={<Minus size={20} color={c.textPrimary} />} />
        <Text accessibilityLiveRegion="polite" style={[type.largeTitle, styles.flex, styles.center, { color: c.textPrimary }]}>
          {time}
        </Text>
        <Step label={t('clubs.meeting.later')} onPress={() => setMinutes(m => Math.min(23 * 60 + 45, m + STEP))} icon={<Plus size={20} color={c.textPrimary} />} />
      </View>

      {stages.length ? (
        <>
          <Text style={[type.callout, { color: c.textPrimary }]}>{t('clubs.meeting.stage')}</Text>
          <View style={styles.chips}>
            {stages.map(s => (
              <Chip key={s.id} label={t('clubs.stage.chapters', { from: s.firstChapter, to: s.lastChapter })} selected={current === s.id} onPress={() => setStageId(s.id)} />
            ))}
          </View>
        </>
      ) : null}

      <Button label={saving ? t('common.loading') : t('clubs.meeting.create')} disabled={saving} onPress={() => void save()} />
    </Screen>
  )
}

function Step({ label, onPress, icon }: { label: string; onPress: () => void; icon: ReactNode }) {
  const { c } = useTheme()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6} style={[styles.step, { backgroundColor: c.paper2 }]}>
      {icon}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  days: { gap: 8, paddingVertical: 2 },
  day: { width: 64, paddingVertical: 10, borderRadius: 12, alignItems: 'center', gap: 2 },
  time: { flexDirection: 'row', alignItems: 'center', padding: 12, borderRadius: 14 },
  step: { width: 48, height: 48, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
})
