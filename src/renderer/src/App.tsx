import { useEffect, useState } from 'react'
import { FolderPlus } from 'lucide-react'
import { AppProvider, useApp } from './app-context'
import { Sidebar } from './components/Sidebar'
import { Splash } from './components/Splash'
import { DialogProvider, useDialog } from './components/Dialog'
import { useQuery } from './lib/store'
import { useBackgroundProcessing } from './lib/processing'
import { useI18n } from './i18n'
import { useImport } from './lib/useImport'
import { Home } from './pages/Home'
import { LibraryPage } from './pages/Library'
import { Reader } from './pages/Reader'
import { Saved } from './pages/Saved'
import { Stats } from './pages/Stats'
import { SettingsPage } from './pages/Settings'

function Shell(): React.ReactNode {
  const { route, openBook } = useApp()
  const { t } = useI18n()
  const { data: docs } = useQuery('docs', () => window.folio.library.list())
  const { data: settings } = useQuery('settings', () => window.folio.settings.get())
  const { importFiles } = useImport()
  const [dragging, setDragging] = useState(false)

  useBackgroundProcessing(docs)

  const dialog = useDialog()
  useEffect(
    () => window.folio.onAppError(() => void dialog.info({ title: t('appError.title'), message: t('appError.body') })),
    [dialog, t]
  )

  // "Abrir com…" do Windows ou segunda instância do app
  useEffect(() => window.folio.onOpenDocument((id) => openBook(id)), [openBook])

  // Arrastar PDFs para qualquer lugar da janela
  useEffect(() => {
    let depth = 0
    const hasFiles = (e: DragEvent): boolean => !!e.dataTransfer?.types.includes('Files')
    const enter = (e: DragEvent): void => {
      if (!hasFiles(e)) return
      depth++
      setDragging(true)
    }
    const leave = (): void => {
      depth = Math.max(0, depth - 1)
      if (!depth) setDragging(false)
    }
    const over = (e: DragEvent): void => {
      if (hasFiles(e)) e.preventDefault()
    }
    const drop = (e: DragEvent): void => {
      e.preventDefault()
      depth = 0
      setDragging(false)
      const files = [...(e.dataTransfer?.files ?? [])]
      const paths = files.map((f) => window.folio.library.getPathForFile(f)).filter((p) => /\.pdf$/i.test(p))
      if (paths.length) void importFiles(paths)
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragleave', leave)
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('dragover', over)
      window.removeEventListener('drop', drop)
    }
  }, [importFiles])

  const currentDoc = route.name === 'reader' ? docs?.find((d) => d.id === route.docId) : undefined

  return (
    <div className="app">
      <header className="titlebar">
        <span>Pinha Book</span>
        {currentDoc && (
          <>
            <span className="sep" aria-hidden>
              —
            </span>
            <span>{currentDoc.title}</span>
          </>
        )}
      </header>
      {!docs || !settings ? (
        <Splash />
      ) : (
        <div className="shell">
          <Sidebar />
          <main className="main">
            {route.name === 'home' && <Home docs={docs} userName={settings?.userName ?? ''} />}
            {route.name === 'library' && <LibraryPage docs={docs} />}
            {route.name === 'reader' && <Reader key={`${route.docId}-${route.nonce ?? ''}`} docId={route.docId} page={route.page} docs={docs} />}
            {route.name === 'saved' && <Saved initialTab={route.tab} initialTerm={route.term} />}
            {route.name === 'stats' && <Stats docs={docs} />}
            {route.name === 'settings' && <SettingsPage />}
          </main>
        </div>
      )}
      {dragging && (
        <div className="drop-overlay">
          <div>
            <FolderPlus size={32} color="var(--ember)" />
            <p className="t-h2">{t('shell.drop.title')}</p>
            <p className="t-body c-secondary">{t('shell.drop.desc')}</p>
          </div>
        </div>
      )}
    </div>
  )
}

export default function App(): React.ReactNode {
  return (
    <AppProvider>
      <DialogProvider>
        <Shell />
      </DialogProvider>
    </AppProvider>
  )
}
