import { useCameraPermissions } from 'expo-camera'
import { ScanBarcode } from 'lucide-react-native'
import { useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, ActivityIndicator, Image, Keyboard, Linking, Pressable, StyleSheet, Text, View } from 'react-native'
import { BarcodeScanner } from '@/components/BarcodeScanner'
import { BookCover } from '@/components/BookCover'
import { useDialog } from '@/components/Dialog'
import { SearchField } from '@/components/SearchField'
import { useI18n } from '@/i18n'
import { coverUrl, LookupError, MIN_QUERY, searchBooks, type BookMatch } from '@/lib/bookLookup'
import { minTouch, radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

const DEBOUNCE = 600
const MAX_RESULTS = 5

type State = { kind: 'idle' } | { kind: 'loading' } | { kind: 'results'; items: BookMatch[] } | { kind: 'empty' } | { kind: 'error'; code: 'offline' | 'busy' }

/**
 * Busca do cadastro de livro de papel: título, autor, ISBN digitado ou código
 * de barras. É só um atalho — os campos abaixo continuam livres o tempo todo.
 */
export function BookSearch({ onPick }: { onPick: (m: BookMatch) => void }) {
  const { t, locale } = useI18n()
  const { c } = useTheme()
  const dialog = useDialog()
  const [query, setQuery] = useState('')
  const [state, setState] = useState<State>({ kind: 'idle' })
  const [scanning, setScanning] = useState(false)
  const [, requestCamera] = useCameraPermissions()
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const request = useRef<AbortController | null>(null)

  const cancel = () => {
    if (timer.current) clearTimeout(timer.current)
    request.current?.abort()
  }
  useEffect(() => cancel, [])

  const run = async (text: string) => {
    cancel()
    const ctl = new AbortController()
    request.current = ctl
    setState({ kind: 'loading' })
    try {
      const items = (await searchBooks(text, locale, ctl.signal)).slice(0, MAX_RESULTS)
      if (ctl.signal.aborted) return
      setState(items.length ? { kind: 'results', items } : { kind: 'empty' })
      AccessibilityInfo.announceForAccessibility(items.length ? t('lookup.found', { count: items.length }) : t('lookup.empty'))
    } catch (e) {
      const code = e instanceof LookupError ? e.code : 'offline'
      if (code !== 'aborted' && !ctl.signal.aborted) setState({ kind: 'error', code })
    }
  }

  const change = (text: string) => {
    cancel()
    setQuery(text)
    if (text.trim().length < MIN_QUERY) {
      setState({ kind: 'idle' })
      return
    }
    setState({ kind: 'loading' })
    timer.current = setTimeout(() => void run(text), DEBOUNCE)
  }

  const pick = (m: BookMatch) => {
    cancel()
    Keyboard.dismiss()
    setQuery('')
    setState({ kind: 'idle' })
    AccessibilityInfo.announceForAccessibility(t('lookup.filled'))
    onPick(m)
  }

  const scan = async () => {
    if ((await requestCamera()).granted) {
      setScanning(true)
      return
    }
    if (await dialog.confirm({ title: t('cover.deniedTitle'), message: t('scan.denied'), confirm: t('cover.openSettings'), icon: ScanBarcode })) await Linking.openSettings()
  }

  const onIsbn = async (isbn: string) => {
    setScanning(false)
    setQuery(isbn)
    await run(isbn)
  }

  return (
    <View style={styles.root}>
      {scanning ? <BarcodeScanner onIsbn={isbn => void onIsbn(isbn)} onClose={() => setScanning(false)} /> : null}
      <View style={styles.row}>
        <SearchField value={query} onChangeText={change} placeholder={t('lookup.placeholder')} style={styles.field} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('lookup.scan')}
          onPress={() => void scan()}
          style={({ pressed }) => [styles.scan, { backgroundColor: c.ink, opacity: pressed ? 0.85 : 1 }]}
        >
          <ScanBarcode size={24} color={c.onInk} />
        </Pressable>
      </View>

      {state.kind === 'loading' ? (
        <View style={styles.status}>
          <ActivityIndicator color={c.emberText} />
          <Text style={[type.callout, { color: c.textSecondary }]}>{t('lookup.loading')}</Text>
        </View>
      ) : null}

      {state.kind === 'empty' ? <Text style={[type.callout, { color: c.textSecondary }]}>{t('lookup.empty')}</Text> : null}

      {state.kind === 'error' ? (
        <View style={styles.error}>
          <Text style={[type.callout, styles.flex, { color: c.textSecondary }]}>{t(`lookup.error.${state.code}`)}</Text>
          <Pressable accessibilityRole="button" onPress={() => void run(query)} style={styles.retry}>
            <Text style={[type.callout, styles.bold, { color: c.emberText }]}>{t('lookup.retry')}</Text>
          </Pressable>
        </View>
      ) : null}

      {state.kind === 'results' ? (
        <View style={[styles.list, { backgroundColor: c.lineSoft, borderColor: c.lineSoft }]}>
          {state.items.map(m => (
            <Pressable
              key={m.id}
              accessibilityRole="button"
              accessibilityLabel={[m.title, m.author, m.publisher].filter(Boolean).join(', ')}
              accessibilityHint={t('lookup.pickHint')}
              onPress={() => pick(m)}
              style={({ pressed }) => [styles.item, { backgroundColor: pressed ? c.paper2 : c.card }]}
            >
              <Thumb match={m} />
              <View style={styles.flex}>
                <Text style={[type.body, styles.bold, { color: c.textPrimary }]} numberOfLines={2}>
                  {m.title}
                </Text>
                {m.author ? (
                  <Text style={[type.callout, { color: c.textSecondary }]} numberOfLines={1}>
                    {m.author}
                  </Text>
                ) : null}
                <Text style={[type.caption, { color: c.textSecondary }]} numberOfLines={1}>
                  {[m.publisher, m.genre ? t(`genre.${m.genre}`) : null].filter(Boolean).join(' · ')}
                </Text>
              </View>
            </Pressable>
          ))}
        </View>
      ) : null}

    </View>
  )
}

/** Miniatura do resultado; se a imagem falhar, fica a capa de papel. */
function Thumb({ match }: { match: BookMatch }) {
  const { c } = useTheme()
  const [failed, setFailed] = useState(false)
  if (!match.coverId || failed) return <BookCover title={match.title} author={null} seed={match.id} width={44} />
  return <Image source={{ uri: coverUrl(match.coverId, 'M') }} onError={() => setFailed(true)} style={[styles.thumb, { backgroundColor: c.lineSoft }]} resizeMode="cover" accessible={false} />
}

const styles = StyleSheet.create({
  root: { gap: 10 },
  flex: { flex: 1 },
  bold: { fontFamily: 'Shantell-Bold' },
  row: { flexDirection: 'row', gap: 8 },
  field: { flex: 1 },
  scan: { width: 52, minHeight: 52, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  status: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 32 },
  error: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  retry: { minHeight: minTouch, justifyContent: 'center', paddingHorizontal: 8 },
  list: { borderRadius: radius.md, borderWidth: 1, overflow: 'hidden', gap: 1 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, minHeight: 84 },
  thumb: { width: 44, height: 62, borderRadius: 2 },
})
