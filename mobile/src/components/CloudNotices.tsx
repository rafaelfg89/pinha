import { router } from 'expo-router'
import { Cloud } from 'lucide-react-native'
import { useEffect } from 'react'
import { onCloudNotice } from '@/data/cloud'
import { useI18n } from '@/i18n'
import { useDialog } from './Dialog'

// Os avisos da Pinha Cloud que pedem a atenção da pessoa (Figma N06 e N07). O motor decide quando:
// um livro protegido aparece uma vez, e a nuvem cheia uma vez até abrir espaço.
export function CloudNotices() {
  const { t } = useI18n()
  const dialog = useDialog()
  useEffect(
    () =>
      onCloudNotice(async notice => {
        if (notice.kind === 'protected') {
          await dialog.info({ title: t('cloud.protected.title'), message: t('cloud.protected.body', { title: notice.title }), icon: Cloud })
          return
        }
        const see = await dialog.confirm({ title: t('cloud.full.title'), message: t('cloud.full.body'), confirm: t('cloud.full.action'), icon: Cloud })
        if (see) router.push({ pathname: '/settings/[section]', params: { section: 'cloud' } })
      }),
    [dialog, t],
  )
  return null
}
