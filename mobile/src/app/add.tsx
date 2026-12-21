import { router } from 'expo-router'
import { ChevronRight, Info, X } from 'lucide-react-native'
import { useState } from 'react'
import { AccessibilityInfo, ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native'
import { PaperIcon } from '@/components/brand'
import { useDialog } from '@/components/Dialog'
import { IconButton } from '@/components/IconButton'
import { FormatBadge, ListRow, RowGroup } from '@/components/ui'
import { importFromPicker } from '@/data/library'
import { useI18n } from '@/i18n'
import { FORMATS } from '@/lib/formats'
import { type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

// Figma M06 · Adicionar livros (folha).
export default function AddBooksScreen() {
  const { t } = useI18n()
  const { c } = useTheme()
  const [busy, setBusy] = useState(false)
  const dialog = useDialog()

  const pick = async () => {
    setBusy(true)
    try {
      const r = await importFromPicker()
      if (!r) return
      const parts = [
        r.added ? t('library.imported', { count: r.added }) : null,
        r.duplicates ? t('library.duplicates', { count: r.duplicates }) : null,
        r.unsupported.length ? t('library.unsupported', { names: r.unsupported.join(', ') }) : null,
      ].filter(Boolean) as string[]
      const msg = parts.join('. ')
      if (r.duplicates || r.unsupported.length) await dialog.info({ title: r.added ? t('add.partialTitle') : t('add.title'), message: msg })
      else if (msg) AccessibilityInfo.announceForAccessibility(msg)
      if (r.added) router.back()
    } finally {
      setBusy(false)
    }
  }

  return (
    <ScrollView style={{ backgroundColor: c.paper }} contentContainerStyle={styles.content}>
      <View style={styles.head}>
        <Text accessibilityRole="header" style={[type.title, styles.title, { color: c.textPrimary }]}>
          {t('add.title')}
        </Text>
        <IconButton accessibilityLabel={t('common.close')} variant="tonal" icon={<X size={22} color={c.textPrimary} />} onPress={() => router.back()} />
      </View>

      <RowGroup>
        <ListRow
          title={t('add.device')}
          subtitle={t('add.device.sub')}
          left={<PaperIcon name="library" size={22} />}
          right={busy ? <ActivityIndicator color={c.textSecondary} /> : <ChevronRight size={20} color={c.textSecondary} />}
          onPress={busy ? undefined : pick}
        />
        <ListRow
          title={t('add.paper')}
          subtitle={t('add.paper.sub')}
          left={<PaperIcon name="reader" size={22} />}
          right={<ChevronRight size={20} color={c.textSecondary} />}
          onPress={() => router.replace('/paper/new')}
        />
        <ListRow title={t('add.share')} subtitle={t('add.share.sub')} left={<PaperIcon name="sync" size={22} />} />
      </RowGroup>

      <Text accessibilityRole="header" style={[type.headline, { color: c.textPrimary }]}>
        {t('library.formats')}
      </Text>
      {FORMATS.map(f => {
        const d = t(f.descriptionKey)
        return (
          <View key={f.format} style={styles.format} accessible accessibilityLabel={t('library.formatA11y', { label: f.label, description: d })}>
            <View style={styles.badgeCol}>
              <FormatBadge label={f.label} />
            </View>
            <Text style={[type.subhead, styles.desc, { color: c.textPrimary }]}>{d}</Text>
          </View>
        )
      })}
      <View style={[styles.note, { backgroundColor: c.paper2 }]}>
        <Info size={20} color={c.textPrimary} />
        <Text style={[type.subhead, styles.desc, { color: c.textPrimary }]}>{t('add.drm')}</Text>
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  content: { padding: 20, gap: 14, paddingBottom: 40 },
  head: { flexDirection: 'row', alignItems: 'center' },
  title: { flex: 1 },
  format: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  badgeCol: { width: 64 },
  desc: { flex: 1 },
  note: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: 12, alignItems: 'flex-start' },
})
