import { Cloud } from 'lucide-react-native'
import { cloudView, downloadBook } from '@/data/cloud'
import type { Book } from '@/data/library'
import { useI18n } from '@/i18n'
import { fileSize } from '@/lib/format'
import { useDialog } from './Dialog'
import { useToast } from './Toast'

/**
 * Baixa um livro que está só na nuvem (Figma N02 e N03): fora do Wi-Fi pergunta antes de usar os
 * dados móveis; sem internet ou com erro, avisa com um toast. Devolve se o livro está pronto.
 */
export function useCloudDownload(): (book: Book) => Promise<boolean> {
  const { t, locale } = useI18n()
  const dialog = useDialog()
  const toast = useToast()
  return async book => {
    let result = await downloadBook(book.id)
    if (result === 'needs_wifi') {
      const go = await dialog.confirm({
        title: t('cloud.wifi.title'),
        message: t('cloud.wifi.body', { title: book.title, size: fileSize(locale, cloudView().files[book.fingerprint]?.sizeBytes ?? book.size) }),
        confirm: t('cloud.wifi.confirm'),
        cancel: t('cloud.wifi.cancel'),
        icon: Cloud,
      })
      if (!go) return false
      result = await downloadBook(book.id, true)
    }
    if (result === 'done') return true
    toast({ message: t(result === 'offline' ? 'cloud.download.offline' : 'cloud.download.failed') })
    return false
  }
}
