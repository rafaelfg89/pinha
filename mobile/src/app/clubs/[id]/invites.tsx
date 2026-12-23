import { router, useLocalSearchParams } from 'expo-router'
import { Ban } from 'lucide-react-native'
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'
import { useDialog } from '@/components/Dialog'
import { IconButton } from '@/components/IconButton'
import { Screen } from '@/components/Screen'
import { useToast } from '@/components/Toast'
import { useRemote } from '@/components/useRemote'
import { clubErrorKey, listInvites, revokeInvite, type ActiveInvite } from '@/data/clubs'
import { intlLocale, useI18n } from '@/i18n'
import { READABLE_WIDTH } from '@/theme/layout'
import { type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

// Convites que ainda valem. Um código que vazou deixa de valer aqui, sem tirar ninguém do clube.
export default function InvitesScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { t, locale } = useI18n()
  const { c } = useTheme()
  const dialog = useDialog()
  const toast = useToast()
  const invites = useRemote(() => listInvites(id), id)
  const until = (iso: string) => new Date(iso).toLocaleDateString(intlLocale(locale), { day: 'numeric', month: 'long' })

  const revoke = async (inv: ActiveInvite) => {
    const ok = await dialog.confirm({
      title: t('clubs.invites.revokeTitle'),
      message: t('clubs.invites.revokeText'),
      confirm: t('clubs.invite.revoke'),
      kind: 'destructive',
    })
    if (!ok) return
    try {
      await revokeInvite(id, inv.id)
      toast({ message: t('clubs.invite.revoked') })
      await invites.reload()
    } catch (e) {
      // Já revogado ou vencido em outro aparelho: para quem cuida, o resultado é o mesmo.
      if (clubErrorKey(e) === 'clubs.error.INVITE_INVALID') {
        toast({ message: t('clubs.invite.revoked') })
        await invites.reload()
        return
      }
      toast({ message: t(clubErrorKey(e)) })
    }
  }

  const list = invites.data ?? []
  return (
    <Screen title={t('clubs.invite.active')} onBack={() => router.back()} maxWidth={READABLE_WIDTH}>
      {invites.loading && !invites.data ? <ActivityIndicator color={c.textSecondary} /> : null}
      {invites.error && !invites.data ? <Text style={[type.body, { color: c.textSecondary }]}>{t(clubErrorKey(invites.error))}</Text> : null}
      {invites.data && !list.length ? <Text style={[type.body, { color: c.textSecondary }]}>{t('clubs.invites.empty')}</Text> : null}
      <View style={styles.group}>
        {list.map(inv => (
          <View key={inv.id} style={[styles.row, { backgroundColor: c.card }]}>
            <Text style={[type.body, styles.flex, { color: c.textPrimary }]}>
              {t('clubs.invite.activeItem', { uses: inv.uses, max: inv.maxUses, until: until(inv.expiresAt) })}
            </Text>
            <IconButton
              accessibilityLabel={t('clubs.invite.revokeA11y', { until: until(inv.expiresAt) })}
              icon={<Ban size={20} color={c.textSecondary} />}
              onPress={() => void revoke(inv)}
            />
          </View>
        ))}
      </View>
    </Screen>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  group: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12 },
})
