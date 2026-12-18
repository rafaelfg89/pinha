import { useCallback } from 'react'
import type { Doc } from '@shared/types'
import { invalidate } from './store'
import { useApp } from '../app-context'
import { plural } from './format'

export function useImport(): {
  importFiles: (paths?: string[]) => Promise<Doc[]>
  importFolder: () => Promise<Doc[]>
} {
  const { toast, openBook } = useApp()

  const done = useCallback(
    (docs: Doc[]) => {
      if (!docs.length) return docs
      invalidate('docs')
      if (docs.length === 1) {
        toast({
          message: `“${docs[0].title}” está na biblioteca`,
          action: { label: 'Abrir', onClick: () => openBook(docs[0].id) }
        })
      } else {
        toast({ message: `${plural(docs.length, 'livro adicionado', 'livros adicionados')} à biblioteca` })
      }
      return docs
    },
    [toast, openBook]
  )

  const importFiles = useCallback(
    async (paths?: string[]) => done(await window.folio.library.importFiles(paths)),
    [done]
  )
  const importFolder = useCallback(async () => done(await window.folio.library.importFolder()), [done])

  return { importFiles, importFolder }
}
