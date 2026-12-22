import { Check, Cloud, Download } from 'lucide-react-native'
import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useDialog } from '@/components/Dialog'
import { useToast } from '@/components/Toast'
import { Card, ProgressBar, RowGroup } from '@/components/ui'
import { useAccount } from '@/data/account'
import { booksInCloudOnly, downloadAll, setCloudCellular, useCloud, type DownloadResult } from '@/data/cloud'
import { useLive } from '@/data/live'
import { settings, useSetting } from '@/data/settings'
import { useI18n } from '@/i18n'
import { fileSize, longDate } from '@/lib/format'
import { radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'
import { ActionRow, SwitchRow } from './parts'

/** O espaço da nuvem quando o servidor ainda não respondeu (o mesmo do plano). */
const DEFAULT_QUOTA = 10 * 1024 ** 3

// Ajustes › Pinha Cloud (Figma N08 assinante, N09 encerrada, N10 sem assinatura). No Android nada
// aqui leva à página de compra nem diz preço: só que dá para assinar no site.
export function CloudSection() {
  const { t, locale } = useI18n()
  const { c } = useTheme()
  const toast = useToast()
  const dialog = useDialog()
  const { account } = useAccount()
  const cloud = useCloud()
  const cellular = useSetting(settings.cloudCellular)
  const elsewhere = useLive('books', () => booksInCloudOnly(cloud.files), cloud.files)
  const [busy, setBusy] = useState(false)
  const mode = account?.cloud.mode ?? 'none'
  const quota = cloud.usage?.quotaBytes ?? DEFAULT_QUOTA

  const report = (r: DownloadResult) => {
    if (r === 'done') toast({ message: t('cloud.downloadAll.done') })
    else if (r === 'offline') toast({ message: t('cloud.download.offline') })
    else if (r === 'failed') toast({ message: t('cloud.download.failed') })
  }
  const getAll = async () => {
    setBusy(true)
    try {
      let r = await downloadAll()
      if (r === 'needs_wifi') {
        const go = await dialog.confirm({ title: t('cloud.wifi.title'), message: t('cloud.wifi.bodyAll'), confirm: t('cloud.wifi.confirm'), cancel: t('cloud.wifi.cancel'), icon: Cloud })
        if (!go) return
        r = await downloadAll(true)
      }
      report(r)
    } finally {
      setBusy(false)
    }
  }

  const badge = (label: string, color: string) => (
    <View style={[styles.badge, { backgroundColor: color }]}>
      <Text style={[type.callout, { color: c.ink }]}>{label}</Text>
    </View>
  )

  if (mode === 'none') {
    return (
      <View style={styles.stack}>
        <Text style={[type.title, { color: c.textPrimary }]}>{t('cloud.free.title')}</Text>
        <Text style={[type.body, { color: c.textPrimary }]}>{t('cloud.free.body')}</Text>
        <Card style={styles.points}>
          {[t('cloud.free.point1'), t('cloud.free.point2'), t('cloud.free.point3', { quota: fileSize(locale, quota) })].map(p => (
            <View key={p} style={styles.point}>
              <Check size={20} color={c.textPrimary} strokeWidth={2} />
              <Text style={[type.body, styles.flex, { color: c.textPrimary }]}>{p}</Text>
            </View>
          ))}
        </Card>
        <Text style={[type.button, { color: c.textPrimary }]}>{t('cloud.free.where')}</Text>
      </View>
    )
  }

  const files = Object.keys(cloud.files).length
  const used = cloud.usage?.usedBytes ?? Object.values(cloud.files).reduce((s, f) => s + f.sizeBytes, 0)
  const sending = cloud.sending ? cloud.sending.total - cloud.sending.done : 0
  const downloadRow = (
    <ActionRow
      title={t('cloud.downloadAll')}
      value={elsewhere.length ? undefined : t('cloud.downloadAll.none')}
      icon={Download}
      disabled={busy || !elsewhere.length}
      onPress={() => void getAll()}
    />
  )
  const cellularRow = <SwitchRow title={t('cloud.cellular')} desc={t('cloud.cellular.desc')} value={cellular} onChange={setCloudCellular} />

  if (mode === 'read_only') {
    return (
      <View style={styles.stack}>
        {badge(t('cloud.badge.ended'), c.paper2)}
        <Text style={[type.title, { color: c.textPrimary }]}>
          {t('cloud.ended.title', { date: account?.cloud.readOnlyUntil ? longDate(locale, account.cloud.readOnlyUntil) : '' })}
        </Text>
        <Text style={[type.body, { color: c.textPrimary }]}>{t('cloud.ended.body')}</Text>
        <Card>
          <Text style={[type.headline, { color: c.textPrimary }]}>{t('cloud.books', { count: files })}</Text>
          <Text style={[type.caption, { color: c.textSecondary }]}>{fileSize(locale, used)}</Text>
        </Card>
        <RowGroup>
          {downloadRow}
          {cellularRow}
        </RowGroup>
        <Text style={[type.caption, { color: c.textSecondary }]}>{t('cloud.ended.again')}</Text>
      </View>
    )
  }

  return (
    <View style={styles.stack}>
      {badge(t('cloud.badge.active'), c.sage)}
      <Text style={[type.title, { color: c.textPrimary }]}>{t('cloud.active.title')}</Text>
      <Card style={styles.usage}>
        <Text style={[type.headline, { color: c.textPrimary }]}>{t('cloud.usage', { used: fileSize(locale, used), quota: fileSize(locale, quota) })}</Text>
        <ProgressBar value={quota ? used / quota : 0} label={t('cloud.usage', { used: fileSize(locale, used), quota: fileSize(locale, quota) })} />
        <Text style={[type.caption, { color: c.textSecondary }]}>
          {[t('cloud.books', { count: files }), sending ? t('cloud.sending', { count: sending }) : null].filter(Boolean).join(' · ')}
        </Text>
        {cloud.full ? <Text style={[type.caption, { color: c.textSecondary }]}>{t('cloud.fullNote')}</Text> : null}
      </Card>
      <RowGroup>
        {cellularRow}
        {downloadRow}
      </RowGroup>
      <Text style={[type.caption, { color: c.textSecondary }]}>{t('cloud.manage')}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  stack: { gap: 16 },
  flex: { flex: 1 },
  badge: { alignSelf: 'flex-start', borderRadius: radius.full, paddingHorizontal: 12, paddingVertical: 4 },
  usage: { gap: 8 },
  points: { gap: 12 },
  point: { flexDirection: 'row', alignItems: 'center', gap: 12 },
})
