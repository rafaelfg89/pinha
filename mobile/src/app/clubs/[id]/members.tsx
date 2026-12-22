import { router, useLocalSearchParams } from 'expo-router'
import { Check, UserMinus, X } from 'lucide-react-native'
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'
import { Avatar } from '@/components/clubs'
import { useDialog } from '@/components/Dialog'
import { IconButton } from '@/components/IconButton'
import { Screen } from '@/components/Screen'
import { useToast } from '@/components/Toast'
import { useRemote } from '@/components/useRemote'
import { approveMember, clubErrorKey, declineMember, getClub, listMembers, removeMember, type Member } from '@/data/clubs'
import { useI18n } from '@/i18n'
import { READABLE_WIDTH } from '@/theme/layout'
import { type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

// Quem participa. Quem cuida do clube também vê os pedidos e a lista de espera.
export default function MembersScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { t } = useI18n()
  const { c } = useTheme()
  const dialog = useDialog()
  const toast = useToast()
  const club = useRemote(() => getClub(id), id)
  const members = useRemote(() => listMembers(id), id)
  const manager = club.data ? club.data.me.role !== 'member' : false
  const owner = club.data?.me.role === 'owner'

  const act = async (fn: () => Promise<void>) => {
    try {
      await fn()
      await members.reload()
    } catch (e) {
      toast({ message: t(clubErrorKey(e)) })
    }
  }

  const remove = async (m: Member) => {
    const ok = await dialog.confirm({ title: t('clubs.members.removeTitle', { name: m.displayName }), message: t('clubs.members.removeText'), confirm: t('clubs.members.remove'), kind: 'destructive' })
    if (ok) await act(() => removeMember(id, m.publicId))
  }

  const all = members.data ?? []
  const groups: { key: string; title: string; items: Member[] }[] = [
    { key: 'pending', title: t('clubs.members.pending'), items: all.filter(m => m.status === 'pending') },
    { key: 'active', title: t('clubs.members.active'), items: all.filter(m => m.status === 'active') },
    { key: 'waitlisted', title: t('clubs.members.waitlisted'), items: all.filter(m => m.status === 'waitlisted') },
  ]

  return (
    <Screen title={t('clubs.members.title')} onBack={() => router.back()} maxWidth={READABLE_WIDTH}>
      {members.loading && !members.data ? <ActivityIndicator color={c.textSecondary} /> : null}
      {members.error && !members.data ? <Text style={[type.body, { color: c.textSecondary }]}>{t(clubErrorKey(members.error))}</Text> : null}
      {groups
        .filter(g => g.items.length)
        .map(g => (
          <View key={g.key} style={styles.group}>
            <Text accessibilityRole="header" style={[type.caption, { color: c.textSecondary }]}>
              {g.title.toUpperCase()}
            </Text>
            {g.items.map(m => (
              <View key={m.publicId} style={[styles.row, { backgroundColor: c.card }]}>
                <Avatar n={m.avatar} size={40} />
                <View style={styles.flex}>
                  <Text style={[type.body, { color: c.textPrimary }]}>{m.displayName}</Text>
                  <Text style={[type.caption, { color: c.textSecondary }]}>
                    {m.role !== 'member' ? t(m.role === 'owner' ? 'clubs.role.owner' : 'clubs.role.moderator') : m.progressChapter ? t('clubs.book.atChapter', { n: m.progressChapter }) : ' '}
                  </Text>
                </View>
                {manager && m.status === 'pending' ? (
                  <>
                    <IconButton accessibilityLabel={t('clubs.members.decline', { name: m.displayName })} variant="tonal" icon={<X size={20} color={c.textPrimary} />} onPress={() => void act(() => declineMember(id, m.publicId))} />
                    <IconButton accessibilityLabel={t('clubs.members.approve', { name: m.displayName })} background={c.ink} icon={<Check size={20} color={c.onInk} />} onPress={() => void act(() => approveMember(id, m.publicId))} />
                  </>
                ) : manager && m.role !== 'owner' && (owner || m.role === 'member') && m.status === 'active' ? (
                  <IconButton accessibilityLabel={t('clubs.members.removeTitle', { name: m.displayName })} icon={<UserMinus size={20} color={c.textSecondary} />} onPress={() => void remove(m)} />
                ) : null}
              </View>
            ))}
          </View>
        ))}
    </Screen>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  group: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12 },
})
