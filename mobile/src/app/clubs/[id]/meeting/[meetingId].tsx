import { router, useLocalSearchParams } from 'expo-router'
import { CalendarClock, ChevronLeft, Video } from 'lucide-react-native'
import { useState } from 'react'
import { ActivityIndicator, Image, KeyboardAvoidingView, Linking, Platform, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { ART } from '@/brand/assets'
import { Button } from '@/components/Button'
import { Field, People } from '@/components/clubs'
import { IconButton } from '@/components/IconButton'
import { StateView } from '@/components/StateView'
import { useToast } from '@/components/Toast'
import { Toggle } from '@/components/ui'
import { useRemote } from '@/components/useRemote'
import { askNotices, cancelMeetingReminders, noticesAllowed, remindersFor, scheduleMeetingReminders, shouldAskNotices, type ReminderChoice } from '@/data/clubNotices'
import { closeRoom, clubErrorKey, getClub, getMeeting, openRoom, ROOM_HOSTS, rsvp, safeExternalUrl } from '@/data/clubs'
import { intlLocale, useI18n } from '@/i18n'
import { READABLE_WIDTH, useWindowLayout } from '@/theme/layout'
import { radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

// Figma "Clubes de leitura" › K10 Encontro marcado, K11 Abrir a sala,
// K12 Sala aberta e K19 Antes de pedir os avisos. A chamada acontece no
// Meet, no Zoom, no Teams ou no YouTube: o app só leva até lá.
export default function MeetingScreen() {
  const { id, meetingId } = useLocalSearchParams<{ id: string; meetingId: string }>()
  const { t, locale } = useI18n()
  const { c } = useTheme()
  const { gutter } = useWindowLayout()
  const toast = useToast()
  // Clube e encontro juntos. Quem confirmou presença em outro aparelho ganha
  // os lembretes neste também, se os avisos já estiverem ligados.
  const data = useRemote(async () => {
    const [club, meeting] = await Promise.all([getClub(id), getMeeting(id, meetingId)])
    if (meeting.myRsvp && meeting.state === 'scheduled' && !remindersFor(meeting.id) && (await noticesAllowed())) {
      await scheduleMeetingReminders(t, { id: meeting.id, startsAt: meeting.startsAt, clubId: club.id, clubName: club.name })
    }
    return { club, meeting }
  }, `${id}:${meetingId}`)
  const [, refresh] = useState(0)
  const [askFirst, setAskFirst] = useState(false)
  const [roomUrl, setRoomUrl] = useState('')
  const [urlError, setUrlError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const m = data.data?.meeting
  const d = data.data?.club
  const reminders = remindersFor(meetingId)
  const manager = d ? d.me.role !== 'member' : false
  const fail = (e: unknown) => toast({ message: t(clubErrorKey(e)) })

  const remind = async (which: ReminderChoice) => {
    if (!m || !d) return
    if (await shouldAskNotices()) return setAskFirst(true)
    await scheduleMeetingReminders(t, { id: m.id, startsAt: m.startsAt, clubId: d.id, clubName: d.name }, which)
    refresh(n => n + 1)
  }

  if (!m || !d) {
    if (data.loading) return <ActivityIndicator color={c.textSecondary} style={styles.loading} />
    return (
      <StateView pose="lantern" title={t(clubErrorKey(data.error))}>
        <Button label={t('common.back')} onPress={() => router.back()} />
      </StateView>
    )
  }

  const when = (() => {
    const s = new Date(m.startsAt).toLocaleString(intlLocale(locale), { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
    return s.charAt(0).toUpperCase() + s.slice(1)
  })()
  const stage = d.book?.stages.find(s => s.id === m.stageId)

  const answer = async (going: boolean) => {
    setBusy(true)
    try {
      await rsvp(id, m.id, going)
      if (going) await remind({ dayBefore: true, quarterBefore: true })
      else {
        await cancelMeetingReminders(m.id)
        refresh(n => n + 1)
      }
      await data.reload()
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  const allow = async () => {
    setAskFirst(false)
    if (await askNotices(t, locale)) await remind({ dayBefore: true, quarterBefore: true })
  }

  const open = async () => {
    setBusy(true)
    setUrlError(null)
    try {
      await openRoom(id, m.id, roomUrl.trim())
      await data.reload()
    } catch (e) {
      setUrlError(t(clubErrorKey(e)))
    } finally {
      setBusy(false)
    }
  }

  const close = async () => {
    setBusy(true)
    try {
      await closeRoom(id, m.id)
      await data.reload()
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }

  const live = m.state === 'open'
  const over = m.state === 'closed' || m.state === 'cancelled'
  return (
    <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={[styles.root, { backgroundColor: c.paper }]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.root}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { paddingHorizontal: gutter, maxWidth: READABLE_WIDTH }]}>
          <View style={styles.top}>
            <IconButton accessibilityLabel={t('common.back')} icon={<ChevronLeft size={26} color={c.textPrimary} />} onPress={() => router.back()} />
          </View>
          <Image source={ART.readerWavesMeeting} accessible={false} style={[styles.art, { backgroundColor: c.paper2 }]} resizeMode="cover" />
          <Text style={[type.handSmall, { color: live ? c.emberText : c.textSecondary }]}>
            {live ? t('clubs.meeting.openNow') : over ? t('clubs.meeting.over') : d.name}
          </Text>
          <Text accessibilityRole="header" style={[type.largeTitle, { color: c.textPrimary }]}>
            {when}
          </Text>
          {stage ? <Text style={[type.body, { color: c.textSecondary }]}>{t('clubs.meeting.about', { from: stage.firstChapter, to: stage.lastChapter })}</Text> : null}
          {m.note ? <Text style={[type.body, { color: c.textPrimary }]}>{m.note}</Text> : null}
          {m.going ? <People people={m.people} label={t('clubs.meeting.going', { count: m.going })} /> : null}

          {live && m.roomUrl ? (
            <>
              <Button label={t('clubs.meeting.enter')} onPress={() => {
                const url = safeExternalUrl(m.roomUrl!, ROOM_HOSTS)
                if (url) void Linking.openURL(url)
              }} style={{ backgroundColor: c.ember, borderColor: c.ember }} />
              {manager ? <Button label={t('clubs.meeting.closeRoom')} variant="secondary" arrow={false} disabled={busy} onPress={() => void close()} /> : null}
            </>
          ) : null}

          {m.state === 'scheduled' ? (
            <>
              <View style={styles.answers}>
                <Button
                  label={t('clubs.meeting.yes')}
                  variant={m.myRsvp === true ? 'primary' : 'secondary'}
                  arrow={false}
                  disabled={busy}
                  accessibilityState={{ selected: m.myRsvp === true }}
                  onPress={() => void answer(true)}
                  style={styles.flex}
                />
                <Button
                  label={t('clubs.meeting.no')}
                  variant={m.myRsvp === false ? 'primary' : 'secondary'}
                  arrow={false}
                  disabled={busy}
                  accessibilityState={{ selected: m.myRsvp === false }}
                  onPress={() => void answer(false)}
                  style={styles.flex}
                />
              </View>

              {askFirst ? (
                <View style={[styles.card, { backgroundColor: c.card }]}>
                  <Image source={ART.readerAndBell} accessible={false} style={styles.bell} resizeMode="cover" />
                  <Text style={[type.headline, { color: c.textPrimary }]}>{t('clubs.notices.askTitle')}</Text>
                  <Text style={[type.body, { color: c.textSecondary }]}>{t('clubs.notices.askText')}</Text>
                  <Button label={t('clubs.notices.allow')} onPress={() => void allow()} />
                  <Button label={t('common.notNow')} variant="ghost" arrow={false} onPress={() => setAskFirst(false)} />
                </View>
              ) : m.myRsvp ? (
                <View style={[styles.card, { backgroundColor: c.card }]}>
                  <View style={styles.reminderHead}>
                    <CalendarClock size={20} color={c.textPrimary} />
                    <Text style={[type.headline, { color: c.textPrimary }]}>{t('clubs.meeting.reminders')}</Text>
                  </View>
                  {(['dayBefore', 'quarterBefore'] as const).map(k => (
                    <View key={k} style={styles.toggleRow}>
                      <Text style={[type.body, styles.flex, { color: c.textPrimary }]}>{t(`clubs.meeting.${k}`)}</Text>
                      <Toggle
                        label={t(`clubs.meeting.${k}`)}
                        value={!!reminders?.[k]}
                        onValueChange={v => void remind({ dayBefore: reminders?.dayBefore ?? false, quarterBefore: reminders?.quarterBefore ?? false, [k]: v })}
                      />
                    </View>
                  ))}
                </View>
              ) : null}

              {manager ? (
                <View style={[styles.card, { backgroundColor: c.card }]}>
                  <View style={styles.reminderHead}>
                    <Video size={20} color={c.textPrimary} />
                    <Text style={[type.headline, { color: c.textPrimary }]}>{t('clubs.meeting.openTitle')}</Text>
                  </View>
                  <Field
                    label={t('clubs.meeting.roomUrl')}
                    value={roomUrl}
                    onChangeText={v => {
                      setRoomUrl(v)
                      setUrlError(null)
                    }}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                    placeholder="https://meet.google.com/…"
                    error={urlError}
                    note={t('clubs.meeting.roomNote')}
                  />
                  <Button label={busy ? t('common.loading') : t('clubs.meeting.open')} disabled={busy || !roomUrl.trim()} onPress={() => void open()} />
                </View>
              ) : null}
            </>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  loading: { marginTop: 120 },
  content: { flexGrow: 1, gap: 14, paddingBottom: 32, width: '100%', alignSelf: 'center' },
  top: { flexDirection: 'row', marginHorizontal: -8 },
  art: { width: '100%', aspectRatio: 1.6, borderRadius: 20 },
  answers: { flexDirection: 'row', gap: 10 },
  card: { padding: 16, borderRadius: 14, gap: 12 },
  bell: { width: '100%', aspectRatio: 1.8, borderRadius: radius.md },
  reminderHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
})
