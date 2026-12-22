import { useEffect, useRef, useState } from 'react'
import { FolderPlus } from 'lucide-react'
import { AppProvider, useApp, type Route } from './app-context'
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
import { PaperBookPage } from './pages/PaperBook'
import { PaperNotesPage } from './pages/PaperNotes'
import { SessionPage } from './pages/Session'
import { FinishedPage } from './pages/Finished'
import { SignInPage } from './pages/SignIn'
import { TermsPage } from './pages/Terms'
import { ClubsPage } from './pages/Clubs'
import { startClubsMirror } from './lib/clubs'
import type { ClubTarget } from '@shared/clubs'
import { startAccountMirror, useAccount } from './lib/account'
import { startCloudMirror } from './lib/cloud'
import type { ScreenName } from '@shared/telemetry'
import { invalidate } from './lib/store'
import { playChime, startSessionMirror } from './lib/session'

// Os clubes ainda não entram nos dados de uso.
const SCREEN_NAMES: Partial<Record<Route['name'], ScreenName>> = {
  home: 'home',
  library: 'library',
  reader: 'reader',
  saved: 'saved_words',
  stats: 'stats',
  settings: 'settings',
  signIn: 'login',
  paper: 'paper_book',
  paperNotes: 'paper_notes',
  session: 'reading_session',
  finished: 'finished'
}

function Shell(): React.ReactNode {
  const { route, openBook, go, toast } = useApp()
  const { t } = useI18n()
  const { data: docs } = useQuery('docs', () => window.folio.library.list())
  const { data: settings } = useQuery('settings', () => window.folio.settings.get())
  const { importFiles } = useImport()
  const [dragging, setDragging] = useState(false)

  useBackgroundProcessing(docs)

  const dialog = useDialog()

  // Conta: com alguém dentro e sem o aceite, só a tela dos termos aparece.
  useEffect(() => startAccountMirror(), [])
  const account = useAccount()
  const needsTerms = !!account?.account && !account.termsAccepted
  useEffect(() => {
    const screen = SCREEN_NAMES[route.name]
    if (!needsTerms && screen) void window.folio.sharing.screenViewed(screen)
  }, [route.name, needsTerms])

  // Pinha Cloud: espelho do estado e os avisos que aparecem uma vez (livro protegido, nuvem cheia).
  useEffect(() => startCloudMirror(), [])
  useEffect(
    () =>
      window.folio.onCloudNotice((n) => {
        if (n.kind === 'protected') {
          void dialog.info({ title: t('cloud.notice.protected.title'), message: t('cloud.notice.protected.body', { title: n.title }) })
          return
        }
        void dialog
          .confirm({
            title: t('cloud.notice.full.title'),
            message: t('cloud.notice.full.body'),
            confirm: t('cloud.notice.full.action'),
            cancel: t('cloud.notice.full.later')
          })
          .then((yes) => yes && go({ name: 'settings', section: 'cloud' }))
      }),
    [dialog, t, go]
  )

  // Chegou leitura de outro aparelho: as telas abertas leem de novo.
  useEffect(() => window.folio.onSync(() => invalidate('docs', 'paper', 'vocab', 'highlights', 'bookmarks', 'stats', 'settings')), [])

  // Sessão de leitura no papel: espelho do estado e avisos de troca de fase (som + aviso do app).
  useEffect(() => startSessionMirror(), [])
  const routeRef = useRef(route)
  routeRef.current = route
  useEffect(
    () =>
      window.folio.onSessionBoundary((ev) => {
        if (ev.sound) playChime(ev.kind)
        invalidate('paper', 'stats')
        const body =
          ev.kind === 'rest_start'
            ? t('session.alert.restBody', { block: ev.block, blocks: ev.blocks, min: ev.restMinutes })
            : ev.kind === 'reading_start'
              ? t('session.alert.readingBody', { block: ev.block, blocks: ev.blocks, title: ev.title })
              : t('session.alert.doneBody', { min: ev.readMinutes * ev.blocks })
        const onSession = routeRef.current.name === 'session'
        toast({
          message: `${t(`session.alert.${ev.kind}`)}. ${body}`,
          duration: 9000,
          action: onSession ? undefined : { label: t('session.openTimer'), onClick: () => window.folio.session.get().then((s) => s && go({ name: 'session', bookId: s.bookId })) }
        })
      }),
    [t, toast, go]
  )
  useEffect(() => window.folio.onSessionOpen((bookId) => go({ name: 'session', bookId })), [go])
  useEffect(
    () => window.folio.onAppError(() => void dialog.info({ title: t('appError.title'), message: t('appError.body') })),
    [dialog, t]
  )

  // Clubes: avisos do Windows e links de convite levam à tela certa.
  useEffect(() => startClubsMirror(), [])
  useEffect(() => {
    const open = (target: ClubTarget): void => {
      const nonce = Date.now()
      if (target.kind === 'invite') go({ name: 'clubs', invite: target.code, nonce })
      else if (target.kind === 'list') go({ name: 'clubs' })
      else if (target.kind === 'club') go({ name: 'clubs', clubId: target.clubId })
      else if (target.kind === 'stage') go({ name: 'clubs', clubId: target.clubId, stageId: target.stageId })
      else go({ name: 'clubs', clubId: target.clubId, meetingId: target.meetingId, nonce })
    }
    void window.folio.clubs.takePending().then((target) => target && open(target))
    return window.folio.onClubOpen(open)
  }, [go])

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
      {!docs || !settings || !account ? (
        <Splash />
      ) : needsTerms ? (
        <TermsPage />
      ) : (
        <div className="shell">
          <Sidebar />
          <main className="main">
            {route.name === 'home' && <Home docs={docs} userName={settings?.userName ?? ''} />}
            {route.name === 'library' && <LibraryPage docs={docs} />}
            {route.name === 'reader' && <Reader key={`${route.docId}-${route.nonce ?? ''}`} docId={route.docId} page={route.page} docs={docs} />}
            {route.name === 'saved' && <Saved initialTab={route.tab} initialTerm={route.term} />}
            {route.name === 'stats' && <Stats docs={docs} />}
            {route.name === 'clubs' && <ClubsPage route={route} />}
            {route.name === 'settings' && <SettingsPage section={route.section} />}
            {route.name === 'signIn' && <SignInPage />}
            {route.name === 'paper' && <PaperBookPage key={route.id} id={route.id} />}
            {route.name === 'paperNotes' && <PaperNotesPage key={route.id} id={route.id} />}
            {route.name === 'session' && <SessionPage key={route.bookId} bookId={route.bookId} />}
            {route.name === 'finished' && <FinishedPage />}
          </main>
        </div>
      )}
      {dragging && (
        <div className="drop-overlay">
          <div>
            <FolderPlus size={32} color="var(--ember)" />
            <p className="t-h2">{t('shell.drop.title')}</p>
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
