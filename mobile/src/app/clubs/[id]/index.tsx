import { router, useLocalSearchParams } from 'expo-router'
import { BookOpen, CalendarPlus, ChevronLeft, Flag, KeyRound, LogOut, Minus, MoreHorizontal, Plus, Settings2, Share2, ShoppingBag, Trash2, UserRound } from 'lucide-react-native'
import { useState, type ReactNode } from 'react'
import { ActivityIndicator, Linking, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Button } from '@/components/Button'
import { ClubBookCover, People, StageRow } from '@/components/clubs'
import { useDialog } from '@/components/Dialog'
import { IconButton } from '@/components/IconButton'
import { StateView } from '@/components/StateView'
import { useToast } from '@/components/Toast'
import { ProgressBar } from '@/components/ui'
import { useRemote } from '@/components/useRemote'
import { closeClub, clubErrorKey, countLinkClick, createInvite, getClub, inviteLink, leaveClub, listMeetings, safeExternalUrl, updateMe } from '@/data/clubs'
import { intlLocale, useI18n } from '@/i18n'
import { READABLE_WIDTH, useWindowLayout } from '@/theme/layout'
import { minTouch, radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

// Figma "Clubes de leitura" › K03 Página do clube.
export default function ClubScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { t, locale } = useI18n()
  const { c } = useTheme()
  const { gutter } = useWindowLayout()
  const dialog = useDialog()
  const toast = useToast()
  const club = useRemote(() => getClub(id), id)
  const meetings = useRemote(() => listMeetings(id), id)
  const [chapter, setChapter] = useState<number | null>(null)

  if (!club.data) {
    if (club.loading) return <ActivityIndicator color={c.textSecondary} style={styles.loading} />
    return (
      <StateView art="personLantern" title={t(clubErrorKey(club.error))}>
        <Button label={t('common.back')} onPress={() => router.back()} />
      </StateView>
    )
  }

  const d = club.data
  const manager = d.me.role !== 'member'
  const book = d.book
  const myChapter = chapter ?? d.me.progressChapter ?? 0
  const current = book?.stages.find(s => s.current) ?? null
  const next = meetings.data?.find(m => !m.closed) ?? null
  const fmtDay = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(intlLocale(locale), { day: 'numeric', month: 'long' })
  const fmtMeeting = (iso: string) => {
    const s = new Date(iso).toLocaleString(intlLocale(locale), { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
    return s.charAt(0).toUpperCase() + s.slice(1)
  }

  const saveChapter = async (n: number) => {
    const value = Math.max(0, Math.min(n, book?.chapters ?? n))
    setChapter(value)
    try {
      await updateMe(id, { progressChapter: value })
    } catch (e) {
      toast({ message: t(clubErrorKey(e)) })
    }
  }

  const invite = async () => {
    try {
      const { code } = await createInvite(id)
      await Share.share({ message: t('clubs.invite.share', { club: d.name, link: inviteLink(code), code }) })
    } catch (e) {
      toast({ message: t(clubErrorKey(e)) })
    }
  }

  const menu = async () => {
    const options = [
      ...(manager ? [{ id: 'invite', label: t('clubs.menu.invite'), icon: Share2 }, { id: 'invites', label: t('clubs.invite.active'), icon: KeyRound }] : []),
      { id: 'people', label: t('clubs.menu.people'), icon: UserRound },
      ...(manager ? [{ id: 'meeting', label: t('clubs.menu.newMeeting'), icon: CalendarPlus }] : []),
      // Livros, onde comprar e ajustes: só de quem criou o clube (Figma › K25 a K27).
      ...(d.me.role === 'owner'
        ? [
            { id: 'books', label: t('clubs.menu.books'), icon: BookOpen },
            { id: 'links', label: t('clubs.menu.links'), icon: ShoppingBag },
            { id: 'settings', label: t('clubs.menu.settings'), icon: Settings2 },
          ]
        : []),
      d.me.role === 'owner'
        ? { id: 'close', label: t('clubs.menu.close'), icon: Trash2, destructive: true }
        : { id: 'leave', label: t('clubs.menu.leave'), icon: LogOut, destructive: true },
    ]
    const choice = await dialog.options({ title: d.name, options })
    if (choice === 'invite') await invite()
    if (choice === 'invites') router.push({ pathname: '/clubs/[id]/invites', params: { id } })
    if (choice === 'people') router.push({ pathname: '/clubs/[id]/members', params: { id } })
    if (choice === 'meeting') router.push({ pathname: '/clubs/[id]/meeting/new', params: { id } })
    if (choice === 'books') router.push({ pathname: '/clubs/[id]/books', params: { id } })
    if (choice === 'links') router.push({ pathname: '/clubs/[id]/links', params: { id } })
    if (choice === 'settings') router.push({ pathname: '/clubs/[id]/settings', params: { id } })
    if (choice === 'leave' && (await dialog.confirm({ title: t('clubs.leave.title'), message: t('clubs.leave.text'), confirm: t('clubs.leave.confirm'), kind: 'destructive' }))) {
      await leaveClub(id).then(() => router.back(), e => toast({ message: t(clubErrorKey(e)) }))
    }
    if (choice === 'close' && (await dialog.confirm({ title: t('clubs.close.title'), message: t('clubs.close.text'), confirm: t('clubs.close.confirm'), kind: 'destructive' }))) {
      await closeClub(id).then(() => router.back(), e => toast({ message: t(clubErrorKey(e)) }))
    }
  }

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.root, { backgroundColor: c.paper }]}>
      <ScrollView contentContainerStyle={[styles.content, { paddingHorizontal: gutter, maxWidth: READABLE_WIDTH }]}>
        <View style={styles.top}>
          <IconButton accessibilityLabel={t('common.back')} icon={<ChevronLeft size={26} color={c.textPrimary} />} onPress={() => router.back()} />
          <View style={styles.flex} />
          <IconButton accessibilityLabel={t('clubs.menu.title')} icon={<MoreHorizontal size={24} color={c.textPrimary} />} onPress={() => void menu()} />
        </View>
        <Text accessibilityRole="header" style={[type.largeTitle, { color: c.textPrimary }]}>
          {d.name}
        </Text>
        <People people={d.people} label={t('clubs.people', { count: d.members })} />
        {d.status !== 'active' ? (
          <View style={[styles.notice, { backgroundColor: c.paper2 }]}>
            <Text style={[type.callout, { color: c.textPrimary }]}>{t(d.status === 'suspended' ? 'clubs.status.suspended' : 'clubs.status.readOnly')}</Text>
          </View>
        ) : null}

        {book ? (
          <View style={[styles.card, { backgroundColor: c.card }]}>
            <View style={styles.bookRow}>
              <ClubBookCover book={book} width={72} seed={d.id} />
              <View style={styles.flex}>
                <Text style={[type.handSmall, { color: c.emberText }]}>{t('clubs.book.now')}</Text>
                <Text style={[type.headline, { color: c.textPrimary }]}>{book.title}</Text>
                {current ? (
                  <Text style={[type.caption, { color: c.textSecondary }]}>
                    {t('clubs.book.stage', { n: current.position, total: book.stages.length, from: current.firstChapter, to: current.lastChapter, due: fmtDay(current.dueOn) })}
                  </Text>
                ) : null}
              </View>
            </View>
            <ProgressBar value={book.chapters ? myChapter / book.chapters : 0} label={t('clubs.book.progressA11y', { n: myChapter, total: book.chapters })} />
            <View style={styles.stepper}>
              <Text style={[type.callout, styles.flex, { color: c.textSecondary }]}>
                {myChapter ? t('clubs.book.atChapter', { n: myChapter }) : t('clubs.book.notStarted')}
              </Text>
              <Stepper label={t('clubs.book.less')} onPress={() => void saveChapter(myChapter - 1)} icon={<Minus size={18} color={c.textPrimary} />} />
              <Stepper label={t('clubs.book.more')} onPress={() => void saveChapter(myChapter + 1)} icon={<Plus size={18} color={c.textPrimary} />} />
            </View>
          </View>
        ) : null}

        {next ? (
          <View style={[styles.card, { backgroundColor: c.forest }]}>
            <Text style={[type.headline, { color: c.onForest }]}>{fmtMeeting(next.startsAt)}</Text>
            <Text style={[type.caption, { color: c.onForest }]}>
              {next.open ? t('clubs.meeting.openNow') : t('clubs.meeting.going', { count: next.going })}
            </Text>
            <Button
              label={next.open ? t('clubs.meeting.enter') : t('clubs.meeting.see')}
              onPress={() => router.push({ pathname: '/clubs/[id]/meeting/[meetingId]', params: { id, meetingId: next.id } })}
              style={{ backgroundColor: c.ember, borderColor: c.ember }}
            />
          </View>
        ) : manager && d.status === 'active' ? (
          <Button label={t('clubs.menu.newMeeting')} variant="secondary" arrow={false} onPress={() => router.push({ pathname: '/clubs/[id]/meeting/new', params: { id } })} />
        ) : null}

        {book ? (
          <>
            <Text accessibilityRole="header" style={[type.title, { color: c.textPrimary }]}>
              {t('clubs.schedule')}
            </Text>
            {book.stages.map(s => (
              <StageRow
                key={s.id}
                stage={s}
                done={!!current && s.position < current.position}
                detail={t('clubs.stage.due', { due: fmtDay(s.dueOn) })}
                onPress={() => router.push({ pathname: '/clubs/[id]/stage/[stageId]', params: { id, stageId: s.id } })}
              />
            ))}
            {book.links.length ? (
              <>
                <Text accessibilityRole="header" style={[type.title, { color: c.textPrimary }]}>
                  {t('clubs.buy')}
                </Text>
                {book.links.map(l => {
                  // O nome do botão vem do endereço (livraria conhecida) ou de quem criou o clube, nunca do rótulo digitado.
                  const title = l.store
                    ? t('clubs.buy.store', { store: l.store })
                    : d.owner
                      ? t('clubs.buy.creator', { name: d.owner.displayName })
                      : t('clubs.buy.page')
                  const detail = l.partnership ? `${l.host} · ${t('clubs.buy.partner')}` : l.host
                  return (
                    <View key={l.id} style={[styles.link, { backgroundColor: c.card, paddingRight: d.me.role === 'owner' ? 16 : 4 }]}>
                      <Pressable
                        accessibilityRole="link"
                        accessibilityLabel={`${title}, ${detail}`}
                        onPress={() => {
                          const url = safeExternalUrl(l.url)
                          if (!url) return
                          void countLinkClick(id, l.id).catch(() => {})
                          void Linking.openURL(url)
                        }}
                        style={({ pressed }) => [styles.linkMain, { opacity: pressed ? 0.7 : 1 }]}
                      >
                        {l.store ? <ShoppingBag size={20} color={c.textPrimary} /> : <UserRound size={20} color={c.textPrimary} />}
                        <View style={styles.flex}>
                          <Text style={[type.body, { color: c.textPrimary }]}>{title}</Text>
                          <Text numberOfLines={1} style={[type.caption, { color: c.textSecondary }]}>{detail}</Text>
                        </View>
                      </Pressable>
                      {d.me.role !== 'owner' ? (
                        <IconButton
                          accessibilityLabel={t('clubs.buy.report')}
                          icon={<Flag size={18} color={c.textSecondary} />}
                          onPress={() => router.push({ pathname: '/clubs/[id]/report/[targetId]', params: { id, targetId: l.id, kind: 'link' } })}
                        />
                      ) : null}
                    </View>
                  )
                })}
              </>
            ) : null}
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  )
}

function Stepper({ label, onPress, icon }: { label: string; onPress: () => void; icon: ReactNode }) {
  const { c } = useTheme()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6} style={[styles.step, { backgroundColor: c.paper2 }]}>
      {icon}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  loading: { marginTop: 120 },
  content: { gap: 14, paddingBottom: 48, width: '100%', alignSelf: 'center' },
  top: { flexDirection: 'row', alignItems: 'center', marginHorizontal: -8 },
  flex: { flex: 1 },
  notice: { padding: 14, borderRadius: radius.sm },
  card: { padding: 16, borderRadius: 14, gap: 12 },
  bookRow: { flexDirection: 'row', gap: 14 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  step: { width: minTouch - 8, height: minTouch - 8, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
  link: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: 16, paddingRight: 4, borderRadius: 12 },
  linkMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, minHeight: minTouch },
})
