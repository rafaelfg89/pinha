import { AtkinsonHyperlegible_400Regular } from '@expo-google-fonts/atkinson-hyperlegible/400Regular'
import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular'
import { Literata_400Regular } from '@expo-google-fonts/literata/400Regular'
import { Asset } from 'expo-asset'
import * as FS from 'expo-file-system/legacy'
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, type ComponentType, type RefAttributes } from 'react'
import { StyleSheet, View } from 'react-native'
import { WebView as RNWebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview'
import type { Highlight } from '@/data/highlights'
import type { BookFormat } from '@/lib/formats'
import type { ReaderFont, WebSettings } from './appearance'
import { MAX_MESSAGE_CHARS, parseReaderEvent } from './readerEvents'
import { allowReaderNavigation, BASE_URL } from './readerNavigation'

// Página de leitura (assets/reader/*.html, gerada por scripts/build-reader.mjs)
// dentro de uma WebView. O livro vai em pedaços base64; a página responde com
// eventos (posição, palavra tocada, erro).

export interface TocItem {
  id: string
  label: string
  depth: number
}

export type ReaderEvent =
  | { type: 'opened'; toc: TocItem[]; reflowable: boolean; pageCount?: number; title?: string | null; author?: string | null }
  | { type: 'relocate'; locator: string | null; progress: number; page: number | null; pageCount: number | null; chapter: string | null }
  | { type: 'word'; word: string; sentence: string | null; page: number | null; locator: string | null }
  | { type: 'selection'; text: string; page: number | null; locator: string }
  | { type: 'deselect' }
  /** Toque num trecho marcado; `word` é a palavra sob o dedo. */
  | { type: 'mark'; id: string; word: string | null; sentence: string | null }
  | { type: 'scale'; percent: number }
  | { type: 'tap' }
  | { type: 'text'; chunks: { page: number; locator: string; label: string | null; text: string }[] }
  | { type: 'textDone' }
  | { type: 'error'; message: string; fatal?: boolean }
  | { type: 'link'; href: string }

export interface ReaderHandle {
  next(): void
  prev(): void
  goStart(): void
  goToc(id: string): void
  zoom(dir: -1 | 0 | 1): void
  clearMark(): void
  clearSelection(): void
  /** Pede o texto do livro inteiro, em lotes ("text" … "textDone"), para o índice de busca. */
  extractText(): void
  /** Vai para um ponto salvo (página, "section:N", "txt:0.4" ou CFI). */
  goLocator(locator: string): void
}

const PAGES = {
  pdf: require('../../assets/reader/pdf.html'),
  book: require('../../assets/reader/book.html'),
}
// A tipagem da classe WebView com React 19 resolve as props para `never`; o componente é o mesmo.
interface WebViewHandle {
  injectJavaScript(script: string): void
  reload(): void
}
const WebView = RNWebView as unknown as ComponentType<WebViewProps & RefAttributes<WebViewHandle>>

const FONT_FILES: Record<Exclude<ReaderFont, 'original'>, { family: string; module: number }> = {
  literata: { family: 'Literata', module: Literata_400Regular },
  inter: { family: 'Inter', module: Inter_400Regular },
  atkinson: { family: 'Atkinson Hyperlegible', module: AtkinsonHyperlegible_400Regular },
}

// 3 × 256 KB: múltiplo de 3, então cada pedaço vira base64 sem "=" no meio.
const CHUNK = 786432

const NO_MENU: NonNullable<WebViewProps['menuItems']> = []
const SYSTEM_MENU: NonNullable<WebViewProps['suppressMenuItems']> = ['cut', 'copy', 'paste', 'replace', 'bold', 'italic', 'underline', 'select', 'selectAll', 'translate', 'lookup', 'share']

const htmlCache = new Map<string, string>()
async function loadPage(kind: keyof typeof PAGES): Promise<string> {
  const hit = htmlCache.get(kind)
  if (hit) return hit
  const [asset] = await Asset.loadAsync(PAGES[kind])
  const html = await FS.readAsStringAsync(asset.localUri ?? asset.uri)
  htmlCache.set(kind, html)
  return html
}

async function fontBase64(font: ReaderFont): Promise<{ family: string; b64: string } | null> {
  if (font === 'original') return null
  const f = FONT_FILES[font]
  const [asset] = await Asset.loadAsync(f.module)
  const b64 = await FS.readAsStringAsync(asset.localUri ?? asset.uri, { encoding: FS.EncodingType.Base64 })
  return { family: f.family, b64 }
}

/** O que a página precisa para pintar um trecho marcado. */
export type ReaderMark = Pick<Highlight, 'id' | 'page' | 'locator' | 'text' | 'color'>

interface Props {
  fileUri: string
  format: BookFormat
  locator: string | null
  settings: WebSettings
  marks: ReaderMark[]
  onEvent: (e: ReaderEvent) => void
}

export const ReaderWeb = forwardRef<ReaderHandle, Props>(function ReaderWeb({ fileUri, format, locator, settings, marks, onEvent }, ref) {
  const web = useRef<WebViewHandle>(null)
  const [html, setHtml] = useState<string | null>(null)
  const sentFonts = useRef(new Set<string>())
  const opened = useRef(false)
  const reportedOpen = useRef(false)
  const onEventRef = useRef(onEvent)
  const startRef = useRef({ locator, settings })
  const settingsRef = useRef(settings)
  const marksRef = useRef(marks)
  useEffect(() => {
    onEventRef.current = onEvent
    settingsRef.current = settings
    marksRef.current = marks
  })

  const kind = format === 'pdf' ? 'pdf' : 'book'
  useEffect(() => {
    let alive = true
    loadPage(kind)
      .then(h => alive && setHtml(h))
      .catch(e => onEventRef.current({ type: 'error', message: String(e), fatal: true }))
    return () => {
      alive = false
    }
  }, [kind])

  const send = useCallback((msg: object) => {
    web.current?.injectJavaScript(`window.__pinha && window.__pinha.receive(${JSON.stringify(msg)}); true;`)
  }, [])

  const sendFont = useCallback(
    async (font: ReaderFont) => {
      if (font === 'original' || sentFonts.current.has(font)) return
      sentFonts.current.add(font)
      const f = await fontBase64(font)
      if (f) send({ type: 'font', ...f })
    },
    [send],
  )

  // A página avisou que está pronta: manda fonte, livro e posição.
  const start = useCallback(async () => {
    try {
      const { locator: loc, settings: s } = startRef.current
      if (format !== 'pdf') await sendFont(s.font)
      const info = await FS.getInfoAsync(fileUri)
      const size = info.exists ? info.size : 0
      const chunks = Math.max(1, Math.ceil(size / CHUNK))
      send({ type: 'begin', name: `livro.${format}`, format, chunks })
      for (let i = 0; i < chunks; i++) {
        const b64 = await FS.readAsStringAsync(fileUri, { encoding: FS.EncodingType.Base64, position: i * CHUNK, length: CHUNK })
        send({ type: 'chunk', i, b64 })
      }
      send({ type: 'end', locator: loc, settings: settingsRef.current, marks: marksRef.current })
      opened.current = true
    } catch (e) {
      onEventRef.current({ type: 'error', message: String(e), fatal: true })
    }
  }, [fileUri, format, send, sendFont])

  // Mudança de aparência depois de aberto.
  useEffect(() => {
    if (!opened.current) return
    void (async () => {
      if (format !== 'pdf') {
        const had = sentFonts.current.has(settings.font)
        await sendFont(settings.font)
        if (!had) send({ type: 'fontsReady' })
      }
      send({ type: 'settings', settings })
    })()
  }, [settings, format, send, sendFont])

  useEffect(() => {
    if (opened.current) send({ type: 'marks', marks })
  }, [marks, send])

  useImperativeHandle(
    ref,
    () => ({
      next: () => send({ type: 'next' }),
      prev: () => send({ type: 'prev' }),
      goStart: () => send({ type: 'goStart' }),
      goToc: (id: string) => send({ type: 'goToc', id }),
      zoom: (dir: -1 | 0 | 1) => send({ type: 'zoom', dir }),
      clearMark: () => send({ type: 'clearMark' }),
      clearSelection: () => send({ type: 'clearSelection' }),
      extractText: () => send({ type: 'extractText' }),
      goLocator: (locator: string) => send({ type: 'goLocator', locator }),
    }),
    [send],
  )

  const reloadPage = useCallback(() => {
    opened.current = false
    reportedOpen.current = false
    sentFonts.current.clear()
    web.current?.reload()
  }, [])

  // A página roda o livro, que não é confiável: toda mensagem passa pela lista
  // fechada de readerEvents.ts, e "opened" vale uma vez por carga da página.
  const onMessage = useCallback(
    (e: WebViewMessageEvent) => {
      const raw = e.nativeEvent.data
      if (typeof raw !== 'string' || raw.length > MAX_MESSAGE_CHARS) return
      let msg: unknown
      try {
        msg = JSON.parse(raw)
      } catch {
        return
      }
      if (typeof msg === 'object' && msg !== null && (msg as { type?: unknown }).type === 'ready') {
        if (!opened.current) void start()
        return
      }
      const event = parseReaderEvent(msg)
      if (!event) return
      if (event.type === 'opened') {
        if (reportedOpen.current) return
        reportedOpen.current = true
      }
      onEventRef.current(event)
    },
    [start],
  )

  if (!html) return <View style={[styles.fill, { backgroundColor: 'transparent' }]} />
  return (
    <WebView
      ref={web}
      style={[styles.fill, { backgroundColor: 'transparent' }]}
      containerStyle={styles.fill}
      source={{ html, baseUrl: BASE_URL }}
      originWhitelist={['*']}
      onMessage={onMessage}
      javaScriptEnabled
      domStorageEnabled={false}
      setSupportMultipleWindows={false}
      allowsLinkPreview={false}
      textZoom={100}
      // a barra de marcação do app fica no lugar do menu de seleção do sistema
      menuItems={NO_MENU}
      suppressMenuItems={SYSTEM_MENU}
      overScrollMode="never"
      bounces={false}
      // links do livro não abrem dentro do leitor: chegam como evento 'link'
      onShouldStartLoadWithRequest={req => allowReaderNavigation(req.url, req.isTopFrame)}
      // o sistema matou a página (pouca memória): recarrega e reabre na última posição
      onContentProcessDidTerminate={reloadPage}
      onRenderProcessGone={reloadPage}
    />
  )
})

const styles = StyleSheet.create({
  fill: { flex: 1 },
})
