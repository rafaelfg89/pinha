import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Bookmark,
  BookmarkCheck,
  ChevronLeft,
  ChevronRight,
  CircleStop,
  List,
  Moon,
  RotateCcw,
  Search,
  Sun,
  Volume2,
  X,
  ZoomIn,
  ZoomOut
} from 'lucide-react'
import { streakToast } from '@shared/streak'
import type { Bookmark as BookmarkT, Doc, Highlight, HighlightColor } from '@shared/types'
import { useApp } from '../app-context'
import { PrimaryButton } from '../components/PrimaryButton'
import { DictionaryPopover, PhrasePopover, type Anchor } from '../components/DictionaryPopover'
import { closePdf, flatOutline, loadViewer, openPdf, type OutlineEntry, type PDFDocumentProxy } from '../lib/pdf'
import { invalidate, useQuery } from '../lib/store'
import { relativeTime } from '../lib/format'
import { speak, stopSpeaking } from '../lib/speech'
import { markAt, paintMarks, quoteOf } from '../lib/textMarks'
import { useImport } from '../lib/useImport'
import { useDialog } from '../components/Dialog'
import { ipcErrorMessage } from '../lib/format'
import { useI18n } from '../i18n'
import emptyArt from '../assets/illustrations/reader-under-araucaria.webp'
import openingArt from '../assets/illustrations/person-opening-book.webp'
import missingArt from '../assets/illustrations/reader-missing-book.webp'
import ribbonArt from '../assets/illustrations/person-ribbon.webp'

/** Por que o livro não abriu: cada caso tem a sua tela (Figma › DK6 e DK7). */
type ReaderError = { kind: 'missing' } | { kind: 'notInLibrary' } | { kind: 'openFailed' }

type Pop =
  | { kind: 'word'; word: string; sentence: string | null; page: number; anchor: Anchor; locator: string; selected: string }
  | { kind: 'phrase'; text: string; page: number; anchor: Anchor; locator: string }
  | { kind: 'mark'; id: string; anchor: Anchor }

const SAVE_DELAY = 1200
/** Espera o segundo clique: dois cliques numa palavra marcada ainda abrem o dicionário. */
const DOUBLE_CLICK = 280
const TICK = 15

/** Frase que contém a seleção, montada a partir da camada de texto do pdf.js. */
function sentenceAround(pageEl: Element, range: Range): string | null {
  const layer = pageEl.querySelector('.textLayer')
  if (!layer) return null
  const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
  let full = ''
  let idx = -1
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === Node.ELEMENT_NODE) {
      if ((n as Element).tagName === 'BR') full += ' '
      continue
    }
    if (n === range.startContainer) idx = full.length + range.startOffset
    full += n.textContent ?? ''
  }
  if (idx < 0) return null
  const before = full.slice(0, idx)
  const start = before.search(/[^.!?]*$/)
  const endRel = full.slice(idx).search(/[.!?](\s|$)/)
  const end = endRel < 0 ? full.length : idx + endRel + 1
  let s = full
    .slice(start, end)
    .replace(/\s+/g, ' ')
    .trim()
    // títulos de capítulo grudados no início da frase ("CHAPTER 5 It was…")
    .replace(/^(chapter|letter|cap[ií]tulo|part|parte)\s+[\divxlc]+\.?\s+/i, '')
  if (s.length > 420) {
    const local = idx - start
    s = '…' + s.slice(Math.max(0, local - 200), local + 200).trim() + '…'
  }
  return s || null
}

function guessLang(text: string): string {
  return /[ãõçáéíóúâêô]/i.test(text) && /\b(que|não|para|uma|com)\b/i.test(text) ? 'pt-BR' : 'en-US'
}

export function Reader({ docId, page: initialPage, docs }: { docId?: string; page?: number; docs?: Doc[] }): React.ReactNode {
  const { toast, openBook, go } = useApp()
  const { importFiles } = useImport()
  const dialog = useDialog()
  const { t } = useI18n()
  const { data: settings } = useQuery('settings', () => window.folio.settings.get())

  const containerRef = useRef<HTMLDivElement>(null)
  const viewerElRef = useRef<HTMLDivElement>(null)
  const viewerRef = useRef<any>(null)
  const busRef = useRef<any>(null)
  const pdfRef = useRef<PDFDocumentProxy | null>(null)
  const restoredRef = useRef(false)
  const pendingSave = useRef<{ page: number; top: number | null; left: number | null; scale: string | null } | null>(null)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const activity = useRef({ last: Date.now(), seconds: 0, pages: 0, seen: new Set<number>() })

  const [doc, setDoc] = useState<Doc | null>(null)
  const [error, setError] = useState<ReaderError | null>(null)
  // Cada "Tentar de novo" abre o PDF outra vez.
  const [attempt, setAttempt] = useState(0)
  const [loading, setLoading] = useState(true)
  const [numPages, setNumPages] = useState(0)
  const [pageNum, setPageNum] = useState(1)
  const [pageDraft, setPageDraft] = useState('1')
  const [scale, setScale] = useState(1)
  const [outline, setOutline] = useState<OutlineEntry[]>([])
  // Painel lateral fechado por padrão: a página fica no centro, como no Figma (DK2).
  const [sideOpen, setSideOpen] = useState(false)
  const [sideTab, setSideTab] = useState<'outline' | 'bookmarks'>('outline')
  const [bookmarks, setBookmarks] = useState<BookmarkT[]>([])
  const [findOpen, setFindOpen] = useState(false)
  const [findQuery, setFindQuery] = useState('')
  const [findCount, setFindCount] = useState<{ current: number; total: number } | null>(null)
  const [pop, setPop] = useState<Pop | null>(null)
  const [speaking, setSpeaking] = useState(false)
  const findInput = useRef<HTMLInputElement>(null)

  const fallbackDoc = docs?.find((d) => d.lastOpenedAt && !d.missing)

  // ---------- Salvar posição ----------
  const flushSave = useCallback(() => {
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = null
    const p = pendingSave.current
    if (p && docId) {
      pendingSave.current = null
      void window.folio.progress.save(docId, p).then(() => invalidate('docs'))
    }
  }, [docId])

  // Quando a leitura de hoje entra na sequência, um aviso curto celebra o dia.
  const dayCounted = useRef(true)
  useEffect(() => {
    void window.folio.stats.summary().then((s) => (dayCounted.current = s.streak.todayDone))
  }, [])
  const celebrateDay = useCallback(async () => {
    if (dayCounted.current) return
    const { streak } = await window.folio.stats.summary()
    if (!streak.todayDone || dayCounted.current) return
    dayCounted.current = true
    const text = streakToast(streak)
    if (text) toast({ message: t(text.key, { count: text.count }) })
  }, [t, toast])

  const flushStats = useCallback(() => {
    const a = activity.current
    if (docId && (a.seconds || a.pages)) {
      void window.folio.stats.addReading(docId, a.seconds, a.pages).then(() => viewerRef.current && celebrateDay())
      a.seconds = 0
      a.pages = 0
      invalidate('stats')
    }
  }, [docId, celebrateDay])

  const loadBookmarks = useCallback(() => {
    if (docId) void window.folio.bookmarks.list(docId).then(setBookmarks)
  }, [docId])

  // ---------- Marcação de texto ----------
  const { data: highlights } = useQuery('highlights', () => window.folio.highlights.list())
  const marks = useMemo(() => (highlights ?? []).filter((h) => h.documentId === docId), [highlights, docId])
  const marksRef = useRef<Highlight[]>([])
  const paintPage = useCallback((page: HTMLElement | undefined) => {
    const layer = page?.querySelector('.textLayer')
    if (!page || !layer) return
    const number = Number(page.dataset.pageNumber)
    paintMarks(page, layer, marksRef.current.filter((h) => h.page === number), layer)
  }, [])
  useEffect(() => {
    marksRef.current = marks
    viewerElRef.current?.querySelectorAll<HTMLElement>('.page').forEach(paintPage)
  }, [marks, paintPage])

  // ---------- Abrir o PDF ----------
  useEffect(() => {
    if (!docId) {
      setLoading(false)
      return
    }
    let cancelled = false
    let cueTimer: ReturnType<typeof setTimeout> | null = null
    restoredRef.current = false
    setLoading(true)
    setError(null)
    ;(async () => {
      const d = await window.folio.library.get(docId)
      if (cancelled) return
      if (!d) return setError({ kind: 'notInLibrary' })
      setDoc(d)
      if (d.missing) return setError({ kind: 'missing' })
      let pdf: PDFDocumentProxy
      try {
        pdf = await openPdf(await window.folio.library.readFile(docId))
      } catch (e) {
        // O motivo técnico vai para o log; na tela, só o que a pessoa pode fazer.
        console.error('[leitor] o PDF não abriu', e)
        if (!cancelled) setError({ kind: 'openFailed' })
        return
      }
      if (cancelled) return void closePdf(pdf)
      pdfRef.current = pdf

      const { EventBus, PDFLinkService, PDFViewer, PDFFindController, LinkTarget } = await loadViewer()
      if (cancelled || !containerRef.current || !viewerElRef.current) return
      const eventBus = new EventBus()
      const linkService = new PDFLinkService({ eventBus, externalLinkTarget: LinkTarget.BLANK })
      const findController = new PDFFindController({ eventBus, linkService })
      const viewer = new PDFViewer({
        container: containerRef.current,
        viewer: viewerElRef.current,
        eventBus,
        linkService,
        findController,
        textLayerMode: 1,
        removePageBorders: true
      })
      linkService.setViewer(viewer)
      viewerRef.current = viewer
      busRef.current = eventBus

      // Dica do duplo clique, uma vez na vida: só quando há uma página com texto na tela, e depois do
      // aviso de "Retomado", para não competir com ele.
      const offerWordCue = (): void => {
        if (cueTimer || cancelled) return
        const page = viewer.getPageView(viewer.currentPageNumber - 1)?.div as HTMLElement | undefined
        if ((page?.querySelector('.textLayer')?.textContent?.length ?? 0) < 200) return
        cueTimer = setTimeout(
          () =>
            void window.folio.dictionary.claimWordCue().then((first) => {
              if (first && !cancelled) toast({ message: t('reader.wordCue'), duration: 9000 })
            }),
          (d.position?.page ?? 1) > 1 && !initialPage ? 9500 : 1500
        )
      }
      eventBus.on('textlayerrendered', offerWordCue)
      eventBus.on('textlayerrendered', (e: { source: { div: HTMLElement } }) => paintPage(e.source.div))
      eventBus.on('pagechanging', offerWordCue)

      eventBus.on('pagesinit', () => {
        const pos = d.position
        if (initialPage) {
          viewer.currentScaleValue = pos?.scale ?? 'auto'
          viewer.currentPageNumber = Math.min(initialPage, pdf.numPages)
        } else if (pos) {
          viewer.currentScaleValue = pos.scale ?? 'auto'
          viewer.scrollPageIntoView({
            pageNumber: Math.min(pos.page, pdf.numPages),
            destArray: [null, { name: 'XYZ' }, pos.left, pos.top, null],
            allowNegativeOffset: true
          })
          if (pos.page > 1) {
            toast({
              message: t('reader.resumed', { page: pos.page, when: relativeTime(pos.updatedAt) }),
              duration: 9000,
              action: {
                label: t('reader.backToStart'),
                icon: <RotateCcw />,
                onClick: () => {
                  viewer.currentPageNumber = 1
                }
              }
            })
          }
        } else {
          viewer.currentScaleValue = 'auto'
        }
        setTimeout(() => {
          restoredRef.current = true
        }, 300)
        containerRef.current?.focus()
      })
      eventBus.on('pagechanging', (e: { pageNumber: number }) => {
        setPageNum(e.pageNumber)
        setPageDraft(String(e.pageNumber))
        const a = activity.current
        if (restoredRef.current && !a.seen.has(e.pageNumber)) {
          a.seen.add(e.pageNumber)
          a.pages++
        }
      })
      eventBus.on('scalechanging', (e: { scale: number }) => setScale(e.scale))
      eventBus.on('updateviewarea', (e: { location: { pageNumber: number; top: number; left: number; scale: number | string } }) => {
        if (!restoredRef.current) return
        const loc = e.location
        pendingSave.current = {
          page: loc.pageNumber,
          top: Number.isFinite(loc.top) ? loc.top : null,
          left: Number.isFinite(loc.left) ? loc.left : null,
          scale: typeof loc.scale === 'number' ? String(Math.round(loc.scale * 100) / 10000) : String(loc.scale)
        }
        if (saveTimer.current) clearTimeout(saveTimer.current)
        saveTimer.current = setTimeout(flushSave, SAVE_DELAY)
      })
      eventBus.on('updatefindmatchescount', (e: { matchesCount: { current: number; total: number } }) =>
        setFindCount(e.matchesCount)
      )
      eventBus.on('updatefindcontrolstate', (e: { matchesCount?: { current: number; total: number } }) => {
        if (e.matchesCount) setFindCount(e.matchesCount)
      })

      viewer.setDocument(pdf)
      linkService.setDocument(pdf, null)
      setNumPages(pdf.numPages)
      setLoading(false)
      void flatOutline(pdf).then((o) => {
        if (cancelled) return
        setOutline(o)
        if (!o.length) setSideTab('bookmarks')
      })
      loadBookmarks()
      void window.folio.library.markOpened(docId).then(() => invalidate('docs'))
    })()

    const onUnload = (): void => {
      flushSave()
      flushStats()
    }
    window.addEventListener('beforeunload', onUnload)
    return () => {
      cancelled = true
      if (cueTimer) clearTimeout(cueTimer)
      window.removeEventListener('beforeunload', onUnload)
      flushSave()
      flushStats()
      stopSpeaking()
      try {
        viewerRef.current?.cleanup?.()
      } catch {
        /* ignore */
      }
      viewerRef.current = null
      void closePdf(pdfRef.current)
      pdfRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId, attempt])

  // O livro ficou aberto aqui e a leitura seguiu em outro aparelho: oferece ir para lá, sem puxar a página.
  useEffect(
    () =>
      window.folio.onSync((changed) => {
        if (!docId || !changed.includes('position')) return
        void window.folio.library.get(docId).then((d) => {
          const viewer = viewerRef.current
          const page = d?.position?.page
          if (!viewer || !page || !restoredRef.current || pendingSave.current || page === viewer.currentPageNumber) return
          toast({
            message: t('reader.elsewhere', { page }),
            duration: 12000,
            action: {
              label: t('reader.elsewhere.go'),
              onClick: () => {
                if (viewerRef.current) viewerRef.current.currentPageNumber = page
              }
            }
          })
        })
      }),
    [docId, t, toast]
  )

  // ---------- Tempo de leitura ----------
  useEffect(() => {
    if (!docId) return
    const mark = (): void => {
      activity.current.last = Date.now()
    }
    const el = containerRef.current
    el?.addEventListener('scroll', mark, { passive: true })
    window.addEventListener('mousemove', mark, { passive: true })
    window.addEventListener('keydown', mark)
    let ticks = 0
    const iv = setInterval(() => {
      const a = activity.current
      if (document.visibilityState === 'visible' && Date.now() - a.last < 120_000) a.seconds += TICK
      if (++ticks % 4 === 0) flushStats()
    }, TICK * 1000)
    return () => {
      clearInterval(iv)
      el?.removeEventListener('scroll', mark)
      window.removeEventListener('mousemove', mark)
      window.removeEventListener('keydown', mark)
    }
  }, [docId, flushStats])

  // ---------- Atalhos ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const v = viewerRef.current
      if (!v) return
      const typing = (e.target as HTMLElement)?.tagName === 'INPUT'
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        setFindOpen(true)
        setTimeout(() => findInput.current?.select(), 0)
      } else if ((e.ctrlKey || e.metaKey) && (e.key === '=' || e.key === '+')) {
        e.preventDefault()
        zoom(1)
      } else if ((e.ctrlKey || e.metaKey) && e.key === '-') {
        e.preventDefault()
        zoom(-1)
      } else if ((e.ctrlKey || e.metaKey) && e.key === '0') {
        e.preventDefault()
        v.currentScaleValue = 'auto'
      } else if (!typing && !pop && (e.key === 'ArrowRight' || e.key === 'PageDown') && !e.altKey) {
        if (e.key === 'ArrowRight') {
          e.preventDefault()
          v.nextPage()
        }
      } else if (!typing && !pop && e.key === 'ArrowLeft') {
        e.preventDefault()
        v.previousPage()
      } else if (e.key === 'Escape' && findOpen && !pop) {
        closeFind()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // ---------- Ações ----------
  const zoom = (dir: 1 | -1): void => {
    const v = viewerRef.current
    if (!v) return
    if (dir > 0 && typeof v.increaseScale === 'function') v.increaseScale()
    else if (dir < 0 && typeof v.decreaseScale === 'function') v.decreaseScale()
    else v.currentScale = Math.min(5, Math.max(0.25, v.currentScale * (dir > 0 ? 1.1 : 1 / 1.1)))
  }

  const goToPage = (n: number): void => {
    const v = viewerRef.current
    if (!v || !numPages) return
    v.currentPageNumber = Math.min(numPages, Math.max(1, Math.round(n)))
  }

  const dispatchFind = (type: string, findPrevious = false, query = findQuery): void => {
    busRef.current?.dispatch('find', {
      source: null,
      type,
      query,
      caseSensitive: false,
      entireWord: false,
      highlightAll: true,
      findPrevious,
      matchDiacritics: false
    })
  }
  const closeFind = (): void => {
    setFindOpen(false)
    setFindCount(null)
    busRef.current?.dispatch('findbarclose', { source: null })
  }

  const isBookmarked = bookmarks.some((b) => b.page === pageNum)
  const toggleBookmark = async (): Promise<void> => {
    if (!docId) return
    const on = await window.folio.bookmarks.toggle(docId, pageNum)
    loadBookmarks()
    invalidate('bookmarks')
    toast({ message: t(on ? 'reader.bookmark.added' : 'reader.bookmark.removed', { page: pageNum }) })
  }

  const toggleSpeak = async (): Promise<void> => {
    if (speaking) {
      stopSpeaking()
      setSpeaking(false)
      return
    }
    const pdf = pdfRef.current
    if (!pdf) return
    const page = await pdf.getPage(pageNum)
    const tc = await page.getTextContent()
    const text = tc.items.map((i) => ('str' in i ? i.str + (i.hasEOL ? ' ' : '') : '')).join('').trim()
    if (!text) return toast({ message: t('reader.speak.noText') })
    speak(text, guessLang(text), 1)
    setSpeaking(true)
    const poll = setInterval(() => {
      if (!speechSynthesis.speaking) {
        setSpeaking(false)
        clearInterval(poll)
      }
    }, 500)
  }

  const toggleTheme = async (): Promise<void> => {
    const dark = window.matchMedia('(prefers-color-scheme: dark)').matches
    await window.folio.settings.set({ theme: dark ? 'light' : 'dark' })
    invalidate('settings')
  }

  // ---------- Seleção → dicionário ----------
  const markTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const onMouseUp = (e: React.MouseEvent): void => {
    if (e.button !== 0) return
    if (markTimer.current) clearTimeout(markTimer.current)
    const { clientX, clientY, detail } = e
    const clicked = e.target as HTMLElement
    setTimeout(() => {
      const sel = window.getSelection()
      if (!sel || sel.isCollapsed || !sel.rangeCount) {
        const page = clicked.closest('.page')
        const mark = detail === 1 && page && !clicked.closest('a') ? markAt(page, clientX, clientY) : null
        if (!mark) return
        const { left, top, width, height } = mark.box
        markTimer.current = setTimeout(() => setPop({ kind: 'mark', id: mark.id, anchor: { x: left, y: top, w: width, h: height } }), DOUBLE_CLICK)
        return
      }
      const range = sel.getRangeAt(0)
      const startNode = range.startContainer
      const startEl = startNode.nodeType === Node.TEXT_NODE ? startNode.parentElement : (startNode as Element)
      const pageEl = startEl?.closest('.page') as HTMLElement | null
      if (!pageEl || !containerRef.current?.contains(pageEl)) return
      const page = Number(pageEl.dataset.pageNumber) || pageNum
      const layer = pageEl.querySelector('.textLayer')
      const quote = layer && quoteOf(layer, range)
      if (!quote) return
      const { text } = quote
      const locator = `${page}#${quote.offset}`
      const r = range.getClientRects()[0] ?? range.getBoundingClientRect()
      const anchor = { x: r.left, y: r.top, w: r.width, h: r.height }
      const words = text.split(' ')
      if (words.length === 1) {
        const word = text.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '')
        if (word.length < 2 || /\d/.test(word)) return
        setPop({ kind: 'word', word, sentence: sentenceAround(pageEl, range), page, anchor, locator, selected: text })
      } else {
        const b = range.getBoundingClientRect()
        setPop({ kind: 'phrase', text, page, locator, anchor: { x: b.left, y: b.top, w: b.width, h: b.height } })
      }
    }, 10)
  }

  const closePop = useCallback(() => {
    setPop(null)
    window.getSelection()?.removeAllRanges()
  }, [])

  const addMark = async (text: string, page: number, locator: string, color?: HighlightColor): Promise<void> => {
    if (!docId) return
    closePop()
    await window.folio.highlights.add({ documentId: docId, text, page, locator, color })
    invalidate('highlights')
  }
  const recolorMark = async (id: string, color: HighlightColor): Promise<void> => {
    closePop()
    await window.folio.highlights.setColor(id, color)
    invalidate('highlights')
  }
  const removeMark = async ({ id, text, page, locator, color }: Highlight): Promise<void> => {
    closePop()
    await window.folio.highlights.remove(id)
    invalidate('highlights')
    toast({
      message: t('mark.removed'),
      action: { label: t('mark.undo'), icon: <RotateCcw />, onClick: () => void addMark(text, page, locator ?? String(page), color) }
    })
  }
  const openMark = pop?.kind === 'mark' ? marks.find((h) => h.id === pop.id) : undefined

  const navigateTo = (targetDoc: string, page: number): void => {
    closePop()
    if (targetDoc === docId) goToPage(page)
    else openBook(targetDoc, page)
  }

  const currentOutline = useMemo(() => {
    let idx = -1
    outline.forEach((o, i) => {
      if (o.page != null && o.page <= pageNum) idx = i
    })
    return idx
  }, [outline, pageNum])

  const darkNow = settings?.theme === 'dark' || (settings?.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)

  // ---------- Sem livro selecionado ----------
  if (!docId) {
    return (
      <div className="screen">
        <div className="card empty" style={{ flex: 1 }}>
          <img className="art" src={emptyArt} alt="" width={240} height={240} />
          <h1 className="t-h1">{t('reader.empty.title')}</h1>
          {fallbackDoc ? (
            <>
              <p className="t-body">{t('reader.empty.lastBook', { title: fallbackDoc.title })}</p>
              <PrimaryButton wide onClick={() => openBook(fallbackDoc.id)}>
                {fallbackDoc.position
                  ? t('reader.empty.continueFrom', { page: fallbackDoc.position.page })
                  : t('reader.empty.continue')}
              </PrimaryButton>
            </>
          ) : (
            <PrimaryButton wide onClick={() => void importFiles()}>
              {t('reader.empty.openPdf')}
            </PrimaryButton>
          )}
        </div>
      </div>
    )
  }

  const pct = numPages ? Math.round((pageNum / numPages) * 100) : 0
  const chapter = currentOutline >= 0 ? outline[currentOutline].title : null

  return (
    <div className="reader">
      <div className="reader-toolbar">
        <div className="reader-title">
          <h1 className="t-h2">{doc?.title ?? '…'}</h1>
          <p className="t-caption c-secondary">{[doc?.author, chapter].filter(Boolean).join(' · ') || '\u00a0'}</p>
        </div>
        <div className="spacer" />
        <div className="toolbar-group" role="group" aria-label={t('reader.toolbar.zoomGroup')}>
          <button className="icon-btn" aria-label={t('reader.toolbar.zoomOut')} title={t('reader.toolbar.zoomOut')} onClick={() => zoom(-1)}>
            <ZoomOut />
          </button>
          <button
            className="zoom-label"
            title={t('reader.toolbar.fitWidth')}
            aria-label={`${Math.round(scale * 100)}% · ${t('reader.toolbar.fitWidth')}`}
            onClick={() => viewerRef.current && (viewerRef.current.currentScaleValue = 'page-width')}
          >
            {Math.round(scale * 100)}%
          </button>
          <button className="icon-btn" aria-label={t('reader.toolbar.zoomIn')} title={t('reader.toolbar.zoomIn')} onClick={() => zoom(1)}>
            <ZoomIn />
          </button>
        </div>
        <label className="page-input" title={t('reader.toolbar.goToPage')}>
          <input
            value={pageDraft}
            inputMode="numeric"
            aria-label={t('reader.toolbar.currentPage')}
            onChange={(e) => setPageDraft(e.target.value.replace(/\D/g, ''))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') goToPage(Number(pageDraft) || pageNum)
            }}
            onBlur={() => setPageDraft(String(pageNum))}
          />
          <span className="c-secondary">/ {numPages || '…'}</span>
        </label>
        <div className="vdiv" />
        <button
          className={`icon-btn ${findOpen ? 'active' : ''}`}
          aria-label={t('reader.toolbar.search')}
          title={t('reader.toolbar.search')}
          onClick={() => {
            setFindOpen(true)
            setTimeout(() => findInput.current?.select(), 0)
          }}
        >
          <Search />
        </button>
        <button
          className={`icon-btn ${sideOpen ? 'active' : ''}`}
          aria-label={t('reader.toolbar.sidePanel')}
          title={t('reader.toolbar.sidePanel')}
          aria-pressed={sideOpen}
          onClick={() => setSideOpen((v) => !v)}
        >
          <List />
        </button>
        <button
          className="icon-btn"
          aria-label={darkNow ? t('reader.toolbar.lightTheme') : t('reader.toolbar.darkTheme')}
          title={darkNow ? t('reader.toolbar.lightTheme') : t('reader.toolbar.darkTheme')}
          onClick={() => void toggleTheme()}
        >
          {darkNow ? <Sun /> : <Moon />}
        </button>
        <button
          className={`icon-btn ${speaking ? 'active' : ''}`}
          aria-label={speaking ? t('reader.toolbar.stopReading') : t('reader.toolbar.listenPage')}
          title={speaking ? t('reader.toolbar.stop') : t('reader.toolbar.listenPageHint')}
          aria-pressed={speaking}
          onClick={() => void toggleSpeak()}
        >
          {speaking ? <CircleStop /> : <Volume2 />}
        </button>
        <button
          className={`icon-btn ${isBookmarked ? 'active' : ''}`}
          aria-label={isBookmarked ? t('reader.toolbar.unbookmark') : t('reader.toolbar.bookmark')}
          title={isBookmarked ? t('reader.toolbar.unbookmark') : t('reader.toolbar.bookmark')}
          aria-pressed={isBookmarked}
          onClick={() => void toggleBookmark()}
        >
          {isBookmarked ? <BookmarkCheck /> : <Bookmark />}
        </button>
      </div>

      <div className="reader-content" style={{ gridTemplateColumns: sideOpen ? '272px minmax(0, 1fr)' : 'minmax(0, 1fr)', columnGap: sideOpen ? 16 : 0 }}>
        <aside className="reader-side" style={{ display: sideOpen ? undefined : 'none' }} aria-label={t('reader.contents')}>
          <div className="segmented sm" role="group" aria-label={t('reader.contents')}>
            <button className={sideTab === 'outline' ? 'on' : ''} aria-pressed={sideTab === 'outline'} onClick={() => setSideTab('outline')}>
              {t('reader.contents')}
            </button>
            <button className={sideTab === 'bookmarks' ? 'on' : ''} aria-pressed={sideTab === 'bookmarks'} onClick={() => setSideTab('bookmarks')}>
              {t('reader.side.bookmarks', { n: bookmarks.length })}
            </button>
          </div>
          <div className="list">
            {sideTab === 'outline' &&
              (outline.length ? (
                outline.map((o, i) => (
                  <button
                    key={i}
                    className={`outline-item ${i === currentOutline ? 'current' : o.page != null && o.page < pageNum ? 'done' : ''}`}
                    style={{ paddingLeft: 12 + o.depth * 14 }}
                    aria-current={i === currentOutline ? 'location' : undefined}
                    onClick={() => o.page && goToPage(o.page)}
                    disabled={!o.page}
                  >
                    <span className="dot" />
                    <span className="label" title={o.title}>
                      {o.title}
                    </span>
                    {o.page && <span className="pg">{o.page}</span>}
                  </button>
                ))
              ) : (
                <p className="t-caption c-secondary" style={{ padding: '0 6px' }}>
                  {t('reader.side.noOutline')}
                </p>
              ))}
            {sideTab === 'bookmarks' &&
              (bookmarks.length ? (
                [...bookmarks]
                  .sort((a, b) => a.page - b.page)
                  .map((b) => (
                    <button key={b.id} className={`outline-item ${b.page === pageNum ? 'current' : ''}`} onClick={() => goToPage(b.page)}>
                      <Bookmark size={16} aria-hidden />
                      <span className="label">{t('reader.side.bookmarkPage', { page: b.page })}</span>
                      <span className="pg">{relativeTime(b.createdAt)}</span>
                    </button>
                  ))
              ) : (
                <p className="t-caption c-secondary" style={{ padding: '0 6px' }}>
                  {t('reader.side.noBookmarks')}
                </p>
              ))}
          </div>
        </aside>

        <div className="reader-canvas">
          {findOpen && (
            <div className="findbar" role="search">
              <Search size={18} aria-hidden />
              <input
                ref={findInput}
                placeholder={t('reader.find.placeholder')}
                aria-label={t('reader.find.placeholder')}
                value={findQuery}
                onChange={(e) => {
                  setFindQuery(e.target.value)
                  dispatchFind('', false, e.target.value)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') dispatchFind('again', e.shiftKey)
                  if (e.key === 'Escape') closeFind()
                }}
              />
              <span className="t-caption c-secondary" style={{ minWidth: 56, textAlign: 'right' }} aria-live="polite">
                {findQuery && findCount ? `${findCount.current}/${findCount.total}` : ''}
              </span>
              <button className="icon-btn sm" aria-label={t('reader.find.prev')} onClick={() => dispatchFind('again', true)}>
                <ChevronLeft />
              </button>
              <button className="icon-btn sm" aria-label={t('reader.find.next')} onClick={() => dispatchFind('again', false)}>
                <ChevronRight />
              </button>
              <button className="icon-btn sm" aria-label={t('reader.find.close')} onClick={closeFind}>
                <X />
              </button>
            </div>
          )}
          <div ref={containerRef} className="viewer-container" tabIndex={0} onMouseUp={onMouseUp} aria-label={doc?.title}>
            <div ref={viewerElRef} className="pdfViewer" />
          </div>
          {(loading || error) && (
            <div className="reader-loading">
              {error?.kind === 'missing' && doc ? (
                <ReaderState
                  art={missingArt}
                  title={t(doc.filePath ? 'reader.missing.title' : 'finished.elsewhere')}
                  path={doc.filePath}
                  body={doc.filePath ? t('reader.missing.desc') : t('reader.elsewhere.add', { title: doc.title })}
                  action={t('reader.missing.locate')}
                  arrow
                  onAction={async () => {
                    try {
                      const d = await window.folio.library.relocate(doc.id)
                      if (d) {
                        invalidate('docs')
                        openBook(d.id)
                      }
                    } catch (e) {
                      await dialog.info({ title: t('relocate.failedTitle'), message: ipcErrorMessage(e) })
                    }
                  }}
                  onBack={() => go({ name: 'library' })}
                />
              ) : error?.kind === 'notInLibrary' ? (
                <ReaderState
                  art={missingArt}
                  title={t('reader.error.notInLibrary')}
                  body={t('reader.notInLibrary.body')}
                  onBack={() => go({ name: 'library' })}
                />
              ) : error?.kind === 'openFailed' ? (
                <ReaderState
                  art={ribbonArt}
                  title={t('reader.error.title')}
                  body={t('reader.error.body')}
                  action={t('reader.error.retry')}
                  onAction={() => {
                    setError(null)
                    setAttempt((n) => n + 1)
                  }}
                  onBack={() => go({ name: 'library' })}
                />
              ) : (
                <div className="state" role="status">
                  <img className="mascot" src={openingArt} alt="" width={200} height={200} />
                  <p className="t-hand c-ember">{t('reader.opening')}</p>
                  {doc && (
                    <p className="t-caption c-secondary">
                      {(initialPage ?? doc.position?.page ?? 1) > 1
                        ? t('reader.openingResume', { title: doc.title, page: initialPage ?? doc.position?.page ?? 1 })
                        : doc.title}
                    </p>
                  )}
                  <div className="progress indeterminate" style={{ width: 240 }} aria-hidden>
                    <div />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="reader-bottom">
        <button className="icon-btn" aria-label={t('reader.bottom.prev')} title={t('reader.bottom.prev')} onClick={() => viewerRef.current?.previousPage()}>
          <ChevronLeft />
        </button>
        <div className="spacer" />
        <input
          type="range"
          className="reader-track"
          min={1}
          max={Math.max(1, numPages)}
          value={pageNum}
          aria-label={t('reader.bottom.progress')}
          aria-valuetext={t('reader.bottom.status', { page: pageNum, total: numPages || '…', pct })}
          style={{ '--pct': `${numPages > 1 ? ((pageNum - 1) / (numPages - 1)) * 100 : 0}%` } as React.CSSProperties}
          onChange={(e) => {
            setPageNum(Number(e.target.value))
            goToPage(Number(e.target.value))
          }}
        />
        <span className="t-caption c-secondary" style={{ whiteSpace: 'nowrap' }}>
          {t('reader.bottom.status', { page: pageNum, total: numPages || '…', pct })}
        </span>
        <div className="spacer" />
        <button className="icon-btn" aria-label={t('reader.bottom.next')} title={t('reader.bottom.next')} onClick={() => viewerRef.current?.nextPage()}>
          <ChevronRight />
        </button>
      </div>

      {pop?.kind === 'word' && docId && (
        <DictionaryPopover
          word={pop.word}
          sentence={pop.sentence}
          docId={docId}
          page={pop.page}
          anchor={pop.anchor}
          onClose={closePop}
          onWord={(w) => setPop({ ...pop, word: w, sentence: null })}
          onMark={() => void addMark(pop.selected, pop.page, pop.locator)}
          onNavigate={navigateTo}
        />
      )}
      {pop?.kind === 'phrase' && docId && (
        <PhrasePopover
          text={pop.text}
          page={pop.page}
          anchor={pop.anchor}
          onColor={(color) => void addMark(pop.text, pop.page, pop.locator, color)}
          onClose={closePop}
        />
      )}
      {openMark && pop && (
        <PhrasePopover
          text={openMark.text}
          page={openMark.page}
          anchor={pop.anchor}
          color={openMark.color}
          onColor={(color) => void recolorMark(openMark.id, color)}
          onRemove={() => void removeMark(openMark)}
          onClose={closePop}
        />
      )}
    </div>
  )
}

interface StateProps {
  art: string
  title: string
  body: string
  path?: string
  action?: string
  arrow?: boolean
  onAction?: () => void
  onBack: () => void
}

/** Cartão de estado do leitor (Figma › DK6 e DK7): arte, o que aconteceu e o próximo passo. */
function ReaderState({ art, title, body, path, action, arrow = false, onAction, onBack }: StateProps): React.ReactNode {
  const { t } = useI18n()
  return (
    <div className="card state-card" role="alert">
      <img className="mascot" src={art} alt="" width={200} height={200} />
      <h2 className="t-h2">{title}</h2>
      {path && <p className="t-caption path">{path}</p>}
      <p className="t-body">{body}</p>
      <div className="actions">
        {action && onAction && (
          <PrimaryButton arrow={arrow} onClick={onAction}>
            {action}
          </PrimaryButton>
        )}
        <button className="btn btn-text" onClick={onBack}>
          {t('reader.backToLibrary')}
        </button>
      </div>
    </div>
  )
}
