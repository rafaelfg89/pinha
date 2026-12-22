import { router, useLocalSearchParams } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { Bell, BellOff, BookOpen, Coffee, NotebookPen, Pause, Play, Square, X } from 'lucide-react-native'
import { useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Button } from '@/components/Button'
import { useDialog } from '@/components/Dialog'
import { IconButton } from '@/components/IconButton'
import { PageStepper, TimerRing } from '@/components/reading'
import { Card } from '@/components/ui'
import { useLive } from '@/data/live'
import { addNote, getPaperBook, readSecondsToday, setPaperStatus } from '@/data/paperBooks'
import { useI18n } from '@/i18n'
import { duration } from '@/lib/format'
import { applyLiveAction, discardSession, finishSession, pauseSession, refreshLiveSurface, resumeSession, setSessionSound, skipCurrentRest, stopSession, useActiveSession } from '@/reading/session'
import { clock } from '@/reading/timer'
import { READABLE_WIDTH, useWindowLayout } from '@/theme/layout'
import { minTouch, radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'
import { decideSessionLink } from '../../../modules/reading-live/src/surfaceModel'

// Figma "Leitura física e cronômetro" › F04 (leitura), F05 (descanso) e F06 (fim da sessão).
// O link do widget/notificação pode trazer ?action=pause|resume|stop e a chave da sessão (&k=).
export default function SessionScreen() {
  const { bookId, action, k } = useLocalSearchParams<{ bookId: string; action?: string; k?: string }>()
  const { t } = useI18n()
  const { c } = useTheme()
  const { gutter, height } = useWindowLayout()
  const { session, snap } = useActiveSession()
  const book = useLive('paper', () => getPaperBook(bookId), bookId)
  const today = useLive('stats', readSecondsToday)
  const [noteOpen, setNoteOpen] = useState(false)
  const handled = useRef(false)
  const dialog = useDialog()

  // Ação vinda da notificação (Pausar / Retomar / Encerrar). Só o link com a chave da sessão age
  // sozinho; um link de fora (qualquer site pode abrir pinhabook://) nunca para o cronômetro sem a
  // pessoa confirmar.
  useEffect(() => {
    if (handled.current || !session || !action) return
    handled.current = true
    const decision = decideSessionLink({ bookId, action, key: k }, session)
    if (decision?.kind === 'apply') void applyLiveAction(decision.action, t)
    else if (decision?.kind === 'confirm_stop') {
      void dialog
        .confirm({ title: t('session.stopTitle'), message: t('session.stopText'), confirm: t('session.stopConfirm'), cancel: t('session.keepReading') })
        .then(ok => (ok ? stopSession() : undefined))
    }
  }, [action, bookId, k, session, t, dialog])

  // Troca de fase com o app aberto: atualiza a tela de bloqueio e avisa o leitor de tela.
  const lastPhase = useRef<string | null>(null)
  useEffect(() => {
    if (!snap || !session || session.endedAt) return
    const key = `${snap.phase}-${snap.block}`
    if (lastPhase.current && lastPhase.current !== key) {
      void refreshLiveSurface(t)
      AccessibilityInfo.announceForAccessibility(snap.phase === 'rest' ? t('session.alert.rest_start') : snap.phase === 'done' ? t('session.alert.session_done') : t('session.alert.reading_start'))
      if (snap.phase === 'done') void stopSession()
    }
    lastPhase.current = key
  }, [snap, session, t])

  if (!session || session.bookId !== bookId || !book) {
    return (
      <SafeAreaView style={[styles.root, styles.center, { backgroundColor: c.paper }]}>
        <Text style={[type.title, { color: c.textPrimary }]}>{t('session.none')}</Text>
        <Button label={t('common.back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      </SafeAreaView>
    )
  }

  if (session.endedAt) return <SessionEnd />

  const s = snap!
  const pomodoro = session.plan.mode === 'pomodoro'
  const rest = pomodoro && s.phase === 'rest'
  const bg = rest ? c.forest : c.paper
  const fg = rest ? c.onForest : c.textPrimary
  const fg2 = rest ? c.onForest : c.textSecondary
  const ringSize = Math.min(300, Math.max(200, height * 0.34))
  const big = pomodoro ? clock(s.phaseRemaining ?? 0) : clock(s.readSeconds)
  const ringProgress = pomodoro ? 1 - (s.phaseRemaining ?? 0) / Math.max(1, s.phaseLength ?? 1) : (s.readSeconds % 3600) / 3600
  const phaseLabel = !pomodoro
    ? t('session.live.free')
    : rest
      ? t('session.live.rest', { min: session.plan.restMinutes })
      : t('session.live.reading', { block: s.block, blocks: s.blocks })
  const caption = s.paused ? t('session.paused') : !pomodoro ? t('session.live.readingNow') : rest ? t('session.live.untilReading') : t('session.live.untilRest')
  const close = () => (router.canGoBack() ? router.back() : router.replace('/'))

  // Figma AV1.
  const confirmStop = async () => {
    if (await dialog.confirm({ title: t('session.stopTitle'), message: t('session.stopText'), confirm: t('session.stopConfirm'), cancel: t('session.keepReading') })) await stopSession()
  }

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: bg }]}>
      {rest ? <StatusBar style="light" /> : null}
      <ScrollView contentContainerStyle={[styles.content, { paddingHorizontal: gutter }]}>
        <View style={styles.top}>
          <IconButton accessibilityLabel={t('session.minimize')} icon={<X size={24} color={fg} />} onPress={close} />
          <View style={styles.flex}>
            <Text style={[type.callout, { color: fg, fontFamily: 'Shantell-Bold' }]} numberOfLines={2}>
              {book.title}
            </Text>
            <Text style={[type.caption, { color: fg2 }]}>{rest ? t('session.restSub') : [book.author, t('paper.tag')].filter(Boolean).join(' · ')}</Text>
          </View>
          <IconButton
            accessibilityLabel={session.sound ? t('session.soundOn') : t('session.soundOff')}
            variant={rest ? 'plain' : 'tonal'}
            icon={session.sound ? <Bell size={22} color={fg} /> : <BellOff size={22} color={fg} />}
            onPress={() => void setSessionSound(!session.sound, t)}
          />
        </View>

        <View style={[styles.phase, { backgroundColor: rest ? c.sage : c.emberSoft }]}>
          {rest ? <Coffee size={16} color={c.forest} /> : <BookOpen size={16} color={c.emberText} />}
          <Text style={[type.callout, { color: rest ? c.forest : c.emberText, fontFamily: 'Shantell-Bold' }]}>{phaseLabel}</Text>
        </View>

        <View style={[styles.ring, { width: ringSize, height: ringSize }]} accessible accessibilityLabel={`${phaseLabel}. ${big} ${caption}`} accessibilityLiveRegion="polite">
          <TimerRing size={ringSize} progress={ringProgress} color={rest ? c.sage : c.ember} track={rest ? 'rgba(246,238,227,0.18)' : c.lineSoft} />
          <View style={styles.ringText}>
            <Text style={[type.display, styles.time, { color: fg }]}>{big}</Text>
            <Text style={[type.caption, { color: fg2 }]}>{caption}</Text>
          </View>
        </View>

        {pomodoro ? (
          <View style={styles.dots} accessibilityLabel={t('session.blocksA11y', { done: s.blocksDone, blocks: s.blocks })}>
            {Array.from({ length: s.blocks }, (_, i) => {
              const now = i === s.block - 1 && !rest
              const past = i < s.blocksDone
              return <View key={i} style={[styles.dot, now && styles.dotNow, { backgroundColor: now ? c.ember : past ? fg : rest ? 'rgba(246,238,227,0.3)' : c.lineSoft }]} />
            })}
          </View>
        ) : null}

        <Text style={[type.handSmall, styles.cheer, { color: rest ? c.sage : c.emberText }]}>
          {rest ? t('session.restHand') : today + s.readSeconds < 60 ? t('session.startHand') : t('session.todayHand', { time: duration(t, today + s.readSeconds) })}
        </Text>

        <View style={styles.controls}>
          <ControlButton label={t('session.note')} onPress={() => setNoteOpen(true)} labelColor={fg} border={rest ? c.onForest : c.lineStrong}>
            <NotebookPen size={22} color={fg} />
          </ControlButton>
          <ControlButton
            big
            label={s.paused ? t('session.resume') : t('session.pause')}
            onPress={() => void (s.paused ? resumeSession(t) : pauseSession(t))}
            labelColor={fg}
            fill={rest ? c.paper : c.ink}
          >
            {s.paused ? <Play size={30} color={rest ? c.textPrimary : c.onInk} /> : <Pause size={30} color={rest ? c.textPrimary : c.onInk} />}
          </ControlButton>
          <ControlButton label={t('session.stop')} onPress={() => void confirmStop()} labelColor={fg} border={rest ? c.onForest : c.lineStrong}>
            <Square size={22} color={fg} />
          </ControlButton>
        </View>

        {pomodoro && !rest ? (
          <Card style={styles.next}>
            <Coffee size={22} color={c.textPrimary} />
            <Text style={[type.callout, styles.flex, { color: c.textPrimary }]}>
              {s.block >= s.blocks ? t('session.nextDone') : t('session.nextRest', { min: session.plan.restMinutes })}
            </Text>
          </Card>
        ) : null}
        {rest ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => void skipCurrentRest(t)}
            style={({ pressed }) => [styles.skip, { backgroundColor: c.paper, opacity: pressed ? 0.85 : 1 }]}
          >
            <Play size={20} color={c.textPrimary} />
            <Text style={[styles.skipLabel, { color: c.textPrimary }]}>{t('session.backToReading')}</Text>
          </Pressable>
        ) : null}
      </ScrollView>
      {noteOpen ? <NoteModal onClose={() => setNoteOpen(false)} bookId={book.id} page={book.currentPage} /> : null}
    </SafeAreaView>
  )
}

function ControlButton({ label, onPress, children, big, labelColor, fill, border }: {
  label: string
  onPress: () => void
  children: React.ReactNode
  big?: boolean
  labelColor: string
  fill?: string
  border?: string
}) {
  const size = big ? 84 : 60
  return (
    <View style={styles.control}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        style={({ pressed }) => [
          { width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.85 : 1 },
          fill ? { backgroundColor: fill } : { borderWidth: 1.5, borderColor: border },
        ]}
      >
        {children}
      </Pressable>
      <Text style={[type.caption, { color: labelColor }]} importantForAccessibility="no">
        {label}
      </Text>
    </View>
  )
}

function NoteModal({ onClose, bookId, page }: { onClose: () => void; bookId: string; page: number | null }) {
  const { t } = useI18n()
  const { c } = useTheme()
  const [text, setText] = useState('')
  const [notePage, setNotePage] = useState<number | null>(page)
  const save = () => {
    if (addNote(bookId, text, notePage)) setText('')
    onClose()
  }
  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalWrap}>
        <Pressable style={styles.scrim} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.close')} />
        <View style={[styles.sheet, { backgroundColor: c.card }]}>
          <Text accessibilityRole="header" style={[type.title, { color: c.textPrimary }]}>
            {t('session.noteTitle')}
          </Text>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder={t('session.notePlaceholder')}
            placeholderTextColor={c.textSecondary}
            multiline
            autoFocus
            accessibilityLabel={t('session.noteTitle')}
            style={[type.body, styles.noteInput, { borderColor: c.lineStrong, color: c.textPrimary, backgroundColor: c.paper }]}
          />
          <View style={styles.notePageRow}>
            <Text style={[type.callout, { color: c.textPrimary }]}>{t('session.notePageLabel')}</Text>
            <TextInput
              value={notePage === null ? '' : String(notePage)}
              onChangeText={v => {
                const n = parseInt(v.replace(/\D/g, ''), 10)
                setNotePage(Number.isFinite(n) ? n : null)
              }}
              keyboardType="number-pad"
              accessibilityLabel={t('session.notePageLabel')}
              style={[type.body, styles.notePage, { borderColor: c.lineStrong, color: c.textPrimary }]}
            />
          </View>
          <Button label={t('session.noteSave')} onPress={save} disabled={!text.trim()} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

/** F06 · Fim da sessão: página onde parou e uma nota opcional. */
function SessionEnd() {
  const { t } = useI18n()
  const { c } = useTheme()
  const { gutter } = useWindowLayout()
  const { session, snap } = useActiveSession()
  const book = getPaperBook(session!.bookId)!
  const [page, setPage] = useState<number | null>(book.currentPage)
  const [note, setNote] = useState('')
  const dialog = useDialog()
  const s = snap!
  const startPage = session!.startPage
  const gained = page !== null ? page - (startPage ?? 0) : null

  const save = (finishedBook: boolean) => {
    const id = book.id
    if (note.trim()) addNote(id, note, page)
    finishSession(finishedBook && book.pageCount ? book.pageCount : page)
    if (finishedBook) setPaperStatus(id, 'done')
    router.replace({ pathname: '/paper/[id]', params: { id } })
  }
  // Figma AV2.
  const discard = async () => {
    const ok = await dialog.confirm({ kind: 'destructive', title: t('session.discardTitle'), message: t('session.discardText'), confirm: t('session.discard'), cancel: t('session.keepSession') })
    if (!ok) return
    await discardSession()
    router.replace({ pathname: '/paper/[id]', params: { id: book.id } })
  }

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: c.paper }]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <ScrollView contentContainerStyle={[styles.endContent, { paddingHorizontal: gutter }]} keyboardShouldPersistTaps="handled">
          <View style={styles.endTop}>
            <View style={styles.flex} />
            <IconButton accessibilityLabel={t('session.discard')} icon={<X size={24} color={c.textPrimary} />} onPress={() => void discard()} />
          </View>
          <Text style={[type.hand, { color: c.ember }]}>{t('session.endHand')}</Text>
          <Text accessibilityRole="header" style={[type.largeTitle, { color: c.textPrimary }]}>
            {t('session.endTitle', { time: duration(t, s.readSeconds), title: book.title })}
          </Text>
          <View style={styles.numbers}>
            {[
              [duration(t, s.readSeconds), t('session.endRead')],
              session!.plan.mode === 'pomodoro' ? [String(s.blocksDone), t('session.endBlocks', { count: s.blocksDone })] : null,
              gained !== null && gained > 0 ? [`+${gained}`, t('session.endPages')] : null,
            ]
              .filter((x): x is string[] => !!x)
              .map(([v, l]) => (
                <Card key={l} style={styles.number}>
                  <Text style={[type.title, { color: c.textPrimary }]}>{v}</Text>
                  <Text style={[type.caption, { color: c.textSecondary }]}>{l}</Text>
                </Card>
              ))}
          </View>
          <View style={styles.field}>
            <Text style={[type.callout, { color: c.textPrimary }]}>{t('session.pageQuestion')}</Text>
            <PageStepper
              value={page}
              onChange={setPage}
              max={book.pageCount}
              hint={gained !== null && gained > 0 ? t('session.pagesToday', { count: gained }) : book.pageCount ? t('session.pageOf', { total: book.pageCount }) : undefined}
            />
          </View>
          <View style={styles.field}>
            <Text style={[type.callout, { color: c.textPrimary }]}>{t('session.noteOptional')}</Text>
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder={t('session.notePlaceholder')}
              placeholderTextColor={c.textSecondary}
              multiline
              accessibilityLabel={t('session.noteOptional')}
              style={[type.body, styles.noteInput, { borderColor: c.lineStrong, color: c.textPrimary, backgroundColor: c.card }]}
            />
          </View>
          <Button label={t('session.save')} onPress={() => save(false)} />
          <Button variant="ghost" arrow={false} label={t('session.finishedBook')} onPress={() => save(true)} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 },
  flex: { flex: 1 },
  content: { alignItems: 'center', gap: 18, paddingBottom: 40, width: '100%', maxWidth: READABLE_WIDTH, alignSelf: 'center' },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'stretch' },
  phase: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: radius.full, paddingHorizontal: 14, paddingVertical: 6 },
  ring: { alignItems: 'center', justifyContent: 'center' },
  ringText: { position: 'absolute', alignItems: 'center' },
  time: { fontSize: 60, lineHeight: 66, fontVariant: ['tabular-nums'] },
  dots: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  dot: { width: 10, height: 10, borderRadius: 5 },
  dotNow: { width: 28 },
  cheer: { textAlign: 'center' },
  controls: { flexDirection: 'row', alignItems: 'flex-start', gap: 24 },
  control: { alignItems: 'center', gap: 6, minWidth: minTouch },
  next: { flexDirection: 'row', alignItems: 'center', gap: 12, alignSelf: 'stretch' },
  skip: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, alignSelf: 'stretch', minHeight: 56, borderRadius: radius.sm },
  skipLabel: { fontFamily: 'PinhaHand-Bold', fontSize: 19, lineHeight: 24 },
  modalWrap: { flex: 1, justifyContent: 'flex-end' },
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(22,21,19,0.35)' },
  sheet: { padding: 20, paddingBottom: 36, gap: 14, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, width: '100%', maxWidth: 640, alignSelf: 'center' },
  noteInput: { minHeight: 110, borderWidth: 1.5, borderRadius: radius.sm, padding: 14, textAlignVertical: 'top' },
  notePageRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  notePage: { width: 96, minHeight: minTouch, borderWidth: 1.5, borderRadius: radius.sm, paddingHorizontal: 12, textAlign: 'center' },
  endContent: { gap: 16, paddingBottom: 40, width: '100%', maxWidth: READABLE_WIDTH, alignSelf: 'center' },
  endTop: { flexDirection: 'row' },
  numbers: { flexDirection: 'row', gap: 8 },
  number: { flex: 1, padding: 12, gap: 2 },
  field: { gap: 8 },
})
