import { useCallback } from 'react'
import type { Doc } from '@shared/types'
import { invalidate } from './store'
import { useApp } from '../app-context'
import { plural } from './format'
import { useI18n } from '../i18n'

export function useImport(): {
  importFiles: (paths?: string[]) => Promise<Doc[]>
  importFolder: () => Promise<Doc[]>
} {
  const { toast, openBook } = useApp()
  const { t } = useI18n()

  const done = useCallback(
    (docs: Doc[]) => {
      if (!docs.length) return docs
      invalidate('docs')
      if (docs.length === 1) {
        toast({
          message: t('shell.bookAdded', { title: docs[0].title }),
          action: { label: t('shell.open'), onClick: () => openBook(docs[0].id) }
        })
      } else {
        toast({ message: plural(docs.length, 'shell.booksAdded') })
      }
      return docs
    },
    [toast, openBook, t]
  )

  const importFiles = useCallback(
    async (paths?: string[]) => done(await window.folio.library.importFiles(paths)),
    [done]
  )
  const importFolder = useCallback(async () => done(await window.folio.library.importFolder()), [done])

  return { importFiles, importFolder }
}
