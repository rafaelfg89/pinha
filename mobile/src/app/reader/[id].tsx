import * as Clipboard from 'expo-clipboard'
import { router, useLocalSearchParams } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { ChevronLeft, ChevronRight, List, Minus, Plus, RotateCcw, Type as TypeIcon } from 'lucide-react-native'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AccessibilityInfo, Linking, Pressable, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Button } from '@/components/Button'
import { useDialog } from '@/components/Dialog'
import { IconButton } from '@/components/IconButton'
import { StateView } from '@/components/StateView'
import { useToast } from '@/components/Toast'
import { useCloudDownload } from '@/components/useCloudDownload'
import { ProgressBar } from '@/components/ui'
import { useCloud } from '@/data/cloud'
import { addHighlight, bookHighlights, removeHighlight, setHighlightColor, type Highlight, type HighlightColor } from '@/data/highlights'
import { fileExists, fillAuthor, getBook, getPosition, markOpened, removeBook, savePosition } from '@/data/library'
import { useLive } from '@/data/live'
import { readingStreak } from '@/data/stats'
import { onSync } from '@/data/sync'
import { track } from '@/data/telemetry'
import { progressBucket } from '@/data/telemetryEvents'
import { useI18n } from '@/i18n'
import { streakToast } from '@/lib/streak'
import { AppearanceSheet } from '@/reader/AppearanceSheet'
import { READER_COLORS, useAppearance, webSettings } from '@/reader/appearance'
import { DictionarySheet, type WordHit } from '@/reader/DictionarySheet'
import { MarkBar } from '@/reader/MarkBar'
import { ReaderWeb, type ReaderEvent, type ReaderHandle, type TocItem } from '@/reader/ReaderWeb'
import { useSidePanelInset } from '@/reader/Sheet'
import { addText, isIndexed, markIndexed, resetText } from '@/data/textIndex'
import { TocSheet } from '@/reader/TocSheet'
import { useReadingSession } from '@/reader/useReadingSession'
import { minTouch, paperShadow, radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

const SAVE_DELAY = 800
const RESUME_TOAST_MS = 9000

interface Loc {
  locator: string | null
  progress: number
  page: number | null
  pageCount: number | null
  chapter: string | null
}

type Focus =
  | { kind: 'selection'; text: string; page: number | null; locator: string }
  | { kind: 'mark'; id: string; word: string | null; sentence: string | null }

// Leitor (Figma M07 EPUB, M12 PDF, M13 quadrinhos, A02 escuro). O livro é
// desenhado numa WebView; o app cuida da barra, do progresso, da posição,
// do tempo de leitura e das folhas (dicionário, aparência, sumário).
export default function ReaderScreen() {
  // `at`: abrir num ponto exato (resultado de "Seus livros" no dicionário), como o desktop
  const { id, at } = useLocalSearchParams<{ id: string; at?: string }>()
  const { t } = useI18n()
  const { c, scheme } = useTheme()
  const toast = useToast()
  const book = useMemo(() => (id ? getBook(id) : null), [id])
  const cloudFiles = useCloud().files
  const download = useCloudDownload()
  const startPos = useMemo(() => (id ? getPosition(id) : null), [id])
  const appearance = useAppearance()
  const settings = useMemo(() => webSettings(appearance, scheme), [appearance, scheme])
  const rc = READER_COLORS[settings.theme]

  const [exists, setExists] = useState<boolean | null>(book ? null : false)
  const [status, setStatus] = useState<'opening' | 'ready' | 'error'>('opening')
  const [loc, setLoc] = useState<Loc | null>(null)
  const [toc, setToc] = useState<TocItem[]>([])
  const [reflowable, setReflowable] = useState(book?.format !== 'pdf')
  const [zoom, setZoom] = useState<number | null>(null)
  const [sheet, setSheet] = useState<'appearance' | 'toc' | null>(null)
  const [word, setWord] = useState<WordHit | null>(null)
  const [resumeToast, setResumeToast] = useState(false)
  // Trecho em foco: o que está selecionado agora ou uma marca tocada.
  const [focus, setFocus] = useState<Focus | null>(null)
  const highlights = useLive('highlights', () => (book ? bookHighlights(book.id) : []), book?.id)
  // Só o que a página pinta: assim ela não repinta por outra mudança.
  const marks = useMemo(() => highlights.map(({ id: markId, page, locator, text, color }) => ({ id: markId, page, locator, text, color })), [highlights])
  const mark = focus?.kind === 'mark' ? highlights.find(h => h.id === focus.id) : undefined

  const reader = useRef<ReaderHandle>(null)
  const panelInset = useSidePanelInset(sheet !== null || word !== null)
  const session = useReadingSession(exists && book ? book.id : null)
  const lastPage = useRef<number | null>(null)
  const pending = useRef<{
    timer: ReturnType<typeof setTimeout>
    loc: Loc
  } | null>(null)

  useEffect(() => {
    if (!book) return
    let alive = true
    void fileExists(book).then(ok => {
      if (!alive) return
      setExists(ok)
      if (!ok) return
      markOpened(book.id)
      track('book_opened', { format: book.format, source: 'library', resumed: !!book.positionUpdatedAt, progress_bucket: progressBucket(book.progress) })
    })
    return () => {
      alive = false
    }
  }, [book])

  const flushSave = useCallback(() => {
    const p = pending.current
    if (!p || !book) return
    clearTimeout(p.timer)
    pending.current = null
    savePosition(book.id, p.loc)
  }, [book])
  useEffect(() => flushSave, [flushSave])

  // O livro ficou aberto aqui e a leitura seguiu em outro aparelho: oferece ir para lá, sem puxar a página.
  useEffect(
    () =>
      onSync(changed => {
        if (!book || !changed.has('position') || lastPage.current === null || pending.current) return
        const pos = getPosition(book.id)
        if (!pos?.page || !pos.locator || pos.page === lastPage.current) return
        const { page, locator } = pos
        toast({
          message: t('reader.elsewhere', { page }),
          duration: 12_000,
          action: { label: t('reader.elsewhere.go'), onPress: () => reader.current?.goLocator(locator) },
        })
      }),
    [book, t, toast],
  )

  // Quando a leitura de hoje entra na sequência, um aviso curto celebra o dia.
  const streak = useLive('stats', () => readingStreak())
  const dayCounted = useRef(streak.todayDone)
  useEffect(() => {
    if (streak.todayDone && !dayCounted.current) {
      const text = streakToast(streak)
      if (text) toast({ message: t(text.key, { count: text.count }) })
    }
    dayCounted.current = streak.todayDone
  }, [streak, t, toast])

  // "Retomado na pág. 11"; ainda na primeira página, a porcentagem diz mais.
  const resumedText = useCallback(
    (p: { page: number | null; progress: number }) =>
      p.page && p.page > 1 ? t('reader.resumed', { page: p.page }) : t('reader.resumedPercent', { percent: Math.round(p.progress * 100) }),
    [t],
  )

  const dialog = useDialog()
  // Um link dentro do livro. O livro não é confiável: mostra para onde vai e só abre se a pessoa quiser.
  const openLink = useCallback(
    async (href: string) => {
      const host = new URL(href).hostname
      const open = await dialog.confirm({
        title: t('reader.link.title'),
        message: t('reader.link.text', { host }),
        confirm: t('reader.link.open'),
        cancel: t('reader.link.stay'),
      })
      if (open) await Linking.openURL(href).catch(() => undefined)
    },
    [dialog, t],
  )

  const onEvent = useCallback(
    (e: ReaderEvent) => {
      switch (e.type) {
        case 'opened':
          setToc(e.toc)
          setReflowable(e.reflowable)
          setStatus('ready')
          if (book && !book.author && e.author) fillAuthor(book.id, e.author)
          // Índice de texto para "Em outros contextos": só na primeira vez que o livro abre.
          if (book && !isIndexed(book.id)) {
            resetText(book.id)
            reader.current?.extractText()
          }
          if (!at && startPos && (startPos.progress > 0.005 || (startPos.page ?? 1) > 1)) {
            setResumeToast(true)
            AccessibilityInfo.announceForAccessibility(resumedText(startPos))
          }
          break
        case 'relocate': {
          const next: Loc = {
            locator: e.locator,
            progress: e.progress,
            page: e.page,
            pageCount: e.pageCount,
            chapter: e.chapter,
          }
          setLoc(next)
          setStatus(s => (s === 'opening' ? 'ready' : s))
          if (lastPage.current !== null && e.page !== null && e.page !== lastPage.current) session.pageTurned(e.page)
          lastPage.current = e.page
          if (pending.current) clearTimeout(pending.current.timer)
          pending.current = {
            loc: next,
            timer: setTimeout(flushSave, SAVE_DELAY),
          }
          break
        }
        case 'word':
          session.activity()
          setResumeToast(false)
          setFocus(null)
          setWord({ word: e.word, sentence: e.sentence, page: e.page, locator: e.locator })
          break
        case 'selection':
          session.activity()
          setResumeToast(false)
          setFocus({ kind: 'selection', text: e.text, page: e.page, locator: e.locator })
          break
        case 'deselect':
          setFocus(f => (f?.kind === 'selection' ? null : f))
          break
        case 'mark':
          session.activity()
          setResumeToast(false)
          setFocus({ kind: 'mark', id: e.id, word: e.word, sentence: e.sentence })
          break
        case 'scale':
          setZoom(e.percent)
          break
        case 'text':
          if (book) addText(book.id, e.chunks)
          break
        case 'textDone':
          if (book) markIndexed(book.id)
          break
        case 'tap':
          session.activity()
          setFocus(null)
          break
        case 'error':
          if (e.fatal) setStatus('error')
          else console.warn('[leitor]', e.message)
          break
        case 'link':
          void openLink(e.href)
          break
      }
    },
    [startPos, session, flushSave, book, resumedText, at, openLink],
  )

  useEffect(() => {
    if (!resumeToast) return
    const timer = setTimeout(() => setResumeToast(false), RESUME_TOAST_MS)
    return () => clearTimeout(timer)
  }, [resumeToast])

  const closeFocus = () => {
    if (focus?.kind === 'selection') reader.current?.clearSelection()
    setFocus(null)
  }
  const pickColor = (color: HighlightColor) => {
    if (mark) setHighlightColor(mark.id, color)
    else if (book && focus?.kind === 'selection') addHighlight({ bookId: book.id, page: focus.page, locator: focus.locator, text: focus.text, color })
    closeFocus()
  }
  const copyFocus = async () => {
    const text = mark?.text ?? (focus?.kind === 'selection' ? focus.text : null)
    closeFocus()
    if (!text) return
    await Clipboard.setStringAsync(text)
    toast({ message: t('mark.copied') })
  }
  const removeMark = ({ id: markId, bookId, page, locator, text, color }: Highlight) => {
    removeHighlight(markId)
    setFocus(null)
    toast({ message: t('mark.removed'), action: { label: t('mark.undo'), onPress: () => void addHighlight({ bookId, page, locator, text, color }) } })
  }
  const lookupInMark = () => {
    if (focus?.kind !== 'mark' || !focus.word || !mark) return
    setFocus(null)
    setWord({ word: focus.word, sentence: focus.sentence, page: mark.page, locator: mark.locator })
  }

  const turn = (dir: 1 | -1) => {
    session.activity()
    setResumeToast(false)
    closeFocus()
    if (dir > 0) reader.current?.next()
    else reader.current?.prev()
  }

  const percent = Math.round((loc?.progress ?? startPos?.progress ?? 0) * 100)
  const pageLabel = loc?.page ? (loc.pageCount ? t('reader.page', { page: loc.page, total: loc.pageCount }) : t('reader.pageShort', { page: loc.page })) : null
  const progressText = [pageLabel, t('reader.percent', { percent })].filter(Boolean).join(' · ')

  // ---------- Livro sumiu do aparelho (M24), ou só existe em outro ----------
  const elsewhere = book?.fileUri === ''
  // Com a Pinha Cloud, o livro de outro aparelho baixa daqui mesmo.
  const inCloud = !!book && !!cloudFiles[book.fingerprint]
  if (!book || exists === false) {
    return (
      <SafeAreaView style={[styles.root, { backgroundColor: c.paper }]}>
        <BackBar title={book?.title} />
        <View style={styles.center}>
          <StateView
            art="readerMissingBook"
            title={t(elsewhere ? 'finished.elsewhere' : 'reader.notFound.title')}
            text={t(elsewhere ? 'reader.elsewhere.add' : 'reader.notFound.text', { title: book?.title ?? '' })}
          >
            {book && elsewhere && inCloud ? (
              <Button
                label={t('library.downloadOpen')}
                onPress={() =>
                  void download(book).then(ok => {
                    if (ok) router.replace({ pathname: '/reader/[id]', params: { id: book.id } })
                  })
                }
              />
            ) : null}
            {book && !elsewhere ? (
              <Button
                label={t('reader.notFound.remove')}
                variant="destructive"
                onPress={() => {
                  removeBook(book.id)
                  router.back()
                }}
              />
            ) : null}
            <Button label={t('reader.backToLibrary')} variant="secondary" onPress={() => router.back()} />
          </StateView>
        </View>
      </SafeAreaView>
    )
  }

  const subtitle = loc?.chapter ?? book.author ?? null

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: rc.bg }]}>
      <StatusBar style={rc.dark ? 'light' : 'dark'} />
      {/* Em janela larga o painel (dicionário, aparência, sumário) fica ao lado: o livro encolhe. */}
      <View style={[styles.root, { marginRight: panelInset }]}>
        {/* Barra superior */}
        <View style={[styles.bar, { borderBottomColor: rc.line }]}>
          <IconButton accessibilityLabel={t('common.back')} icon={<ChevronLeft size={24} color={rc.fg} />} onPress={() => router.back()} />
          <View style={styles.titleBox}>
            <Text accessibilityRole="header" numberOfLines={1} style={[type.headline, { color: rc.fg }]}>
              {book.title}
            </Text>
            {subtitle ? (
              <Text numberOfLines={1} style={[type.caption, { color: rc.muted }]}>
                {subtitle}
              </Text>
            ) : null}
          </View>
          {toc.length > 0 ? (
            <IconButton accessibilityLabel={t('reader.contents')} icon={<List size={22} color={rc.fg} />} onPress={() => setSheet('toc')} />
          ) : null}
          <IconButton accessibilityLabel={t('reader.appearance')} icon={<TypeIcon size={22} color={rc.fg} />} onPress={() => setSheet('appearance')} />
        </View>

        {/* Livro */}
        <View style={styles.content}>
          {exists ? (
            <ReaderWeb
              ref={reader}
              fileUri={book.fileUri}
              format={book.format}
              locator={at === 'start' ? null : (at ?? startPos?.locator ?? null)}
              settings={settings}
              marks={marks}
              onEvent={onEvent}
            />
          ) : null}

          {book.format === 'pdf' && status === 'ready' ? (
            <View style={styles.zoomWrap} pointerEvents="box-none">
              <View style={[styles.zoom, paperShadow, { backgroundColor: c.card }]}>
                <IconButton
                  accessibilityLabel={t('reader.zoomOut')}
                  icon={<Minus size={18} color={c.textPrimary} />}
                  onPress={() => reader.current?.zoom(-1)}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={zoom ? `${t('reader.zoomValue', { percent: zoom })}. ${t('reader.zoomFit')}` : t('reader.zoomFit')}
                  onPress={() => reader.current?.zoom(0)}
                  style={styles.zoomValue}
                >
                  <Text style={[type.callout, { color: c.textPrimary }]}>{zoom ? `${zoom}%` : '—'}</Text>
                </Pressable>
                <IconButton accessibilityLabel={t('reader.zoomIn')} icon={<Plus size={18} color={c.textPrimary} />} onPress={() => reader.current?.zoom(1)} />
              </View>
            </View>
          ) : null}

          {status !== 'ready' ? (
            <View style={[styles.overlay, { backgroundColor: c.paper }]}>
              {status === 'error' ? (
                <StateView art="personRibbon" title={t('reader.error.title')} text={t('reader.error.text')}>
                  <Button label={t('reader.backToLibrary')} variant="secondary" onPress={() => router.back()} />
                </StateView>
              ) : (
                <StateView art="personOpeningBook" title={t('reader.opening', { title: book.title })} />
              )}
            </View>
          ) : null}

          {mark || focus?.kind === 'selection' ? (
            <MarkBar
              selected={mark?.color}
              word={focus?.kind === 'mark' ? focus.word : null}
              onColor={pickColor}
              onLookup={lookupInMark}
              onCopy={() => void copyFocus()}
              onRemove={mark ? () => removeMark(mark) : undefined}
              onClose={closeFocus}
            />
          ) : null}

          {resumeToast && status === 'ready' ? (
            // Centralizado e com no máximo 560 de largura em telas grandes (como os outros avisos).
            <View style={styles.toastWrap} pointerEvents="box-none">
              <View style={[styles.toast, { backgroundColor: c.ink }]} accessibilityLiveRegion="polite">
                <Text style={[type.callout, styles.toastText, { color: c.onInk }]}>{startPos ? resumedText(startPos) : null}</Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setResumeToast(false)
                    reader.current?.goStart()
                  }}
                  style={[styles.toastBtn, { borderColor: c.onInk }]}
                >
                  <RotateCcw size={16} color={c.onInk} />
                  <Text style={[type.callout, { color: c.onInk }]}>{t('reader.backToStart')}</Text>
                </Pressable>
              </View>
            </View>
          ) : null}
        </View>

        {/* Rodapé: página anterior · progresso · próxima */}
        <View style={[styles.footer, { borderTopColor: rc.line }]}>
          <IconButton
            background={rc.button}
            accessibilityLabel={t('reader.prevPage')}
            icon={<ChevronLeft size={22} color={rc.fg} />}
            onPress={() => turn(-1)}
          />
          <View style={styles.progress}>
            <ProgressBar value={percent / 100} label={t('reader.progressLabel')} trackColor={rc.track} />
            <Text style={[type.caption, styles.progressText, { color: rc.muted }]} numberOfLines={1}>
              {progressText}
            </Text>
          </View>
          <IconButton
            background={rc.button}
            accessibilityLabel={t('reader.nextPage')}
            icon={<ChevronRight size={22} color={rc.fg} />}
            onPress={() => turn(1)}
          />
        </View>
      </View>

      <AppearanceSheet visible={sheet === 'appearance'} reflowable={reflowable} onClose={() => setSheet(null)} />
      <TocSheet
        visible={sheet === 'toc'}
        items={toc}
        current={loc?.chapter ?? null}
        onPick={item => {
          setSheet(null)
          reader.current?.goToc(item.id)
        }}
        onClose={() => setSheet(null)}
      />
      <DictionarySheet
        hit={word}
        bookId={book.id}
        onClose={() => {
          setWord(null)
          reader.current?.clearMark()
        }}
        onNavigate={(target, locator) => {
          if (target === book.id) reader.current?.goLocator(locator)
          else
            router.push({
              pathname: '/reader/[id]',
              params: { id: target, at: locator },
            })
        }}
      />
    </SafeAreaView>
  )
}

function BackBar({ title }: { title?: string }) {
  const { t } = useI18n()
  const { c } = useTheme()
  return (
    <View style={styles.bar}>
      <IconButton accessibilityLabel={t('common.back')} icon={<ChevronLeft size={24} color={c.textPrimary} />} onPress={() => router.back()} />
      {title ? (
        <Text numberOfLines={1} style={[type.headline, styles.titleBox, { color: c.textPrimary }]}>
          {title}
        </Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', paddingHorizontal: 16 },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 4,
    minHeight: 56,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  titleBox: { flex: 1, paddingHorizontal: 4 },
  content: { flex: 1 },
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  zoomWrap: {
    position: 'absolute',
    top: 10,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  zoom: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.full,
    paddingHorizontal: 2,
  },
  zoomValue: {
    minWidth: 56,
    minHeight: minTouch,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toastWrap: { position: 'absolute', left: 12, right: 12, bottom: 12, alignItems: 'center' },
  toast: {
    width: '100%',
    maxWidth: 560,
    borderRadius: radius.md,
    paddingVertical: 10,
    paddingLeft: 16,
    paddingRight: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  toastText: { flex: 1 },
  toastBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: radius.full,
    paddingHorizontal: 14,
    minHeight: 40,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  progress: { flex: 1, gap: 4 },
  progressText: { textAlign: 'center' },
})
