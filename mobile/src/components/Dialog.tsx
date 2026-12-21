import { ArrowRight, Info, Timer, Trash2, type LucideIcon } from 'lucide-react-native'
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { AccessibilityInfo, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useI18n } from '@/i18n'
import { SHEET_MAX_WIDTH } from '@/theme/layout'
import { minTouch, radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

// Avisos da marca (Figma: "v2/Aviso · celular" e "v2/Folha de opções · celular",
// página "Avisos e diálogos"). Nada de Alert do sistema no app: confirmações,
// avisos e listas de opções sobem de baixo, perto do polegar, com o véu de tinta.
//
// Uso:
//   const dialog = useDialog()
//   if (await dialog.confirm({ title, message, confirm, cancel })) …
//   const choice = await dialog.options({ title, subtitle, options: [{ id, label, icon }] })

export type DialogKind = 'confirm' | 'destructive' | 'info'

export interface ConfirmOptions {
  title: string
  message?: string
  /** Rótulo da ação principal (diz o que acontece: "Encerrar e anotar a página"). */
  confirm: string
  /** Saída que diz o que acontece ("Continuar lendo"); padrão: "Agora não". */
  cancel?: string
  kind?: DialogKind
  icon?: LucideIcon
}

export interface InfoOptions {
  title: string
  message?: string
  /** Padrão: "Entendi". */
  ok?: string
  icon?: LucideIcon
}

export interface SheetOption {
  id: string
  label: string
  icon: LucideIcon
  destructive?: boolean
}

export interface OptionsSheet {
  title: string
  subtitle?: string
  options: SheetOption[]
}

type Request =
  | { type: 'confirm'; opts: ConfirmOptions; resolve: (v: boolean) => void }
  | { type: 'info'; opts: InfoOptions; resolve: () => void }
  | { type: 'options'; opts: OptionsSheet; resolve: (v: string | null) => void }

interface DialogApi {
  confirm: (o: ConfirmOptions) => Promise<boolean>
  info: (o: InfoOptions) => Promise<void>
  options: (o: OptionsSheet) => Promise<string | null>
}

const Ctx = createContext<DialogApi | null>(null)

export function useDialog(): DialogApi {
  const api = useContext(Ctx)
  if (!api) throw new Error('DialogProvider missing')
  return api
}

export function DialogProvider({ children }: { children: ReactNode }) {
  const [req, setReq] = useState<Request | null>(null)
  const queue = useRef<Request[]>([])

  const push = useCallback((r: Request) => {
    setReq(cur => {
      if (cur) {
        queue.current.push(r)
        return cur
      }
      return r
    })
  }, [])

  const close = useCallback((answer: unknown) => {
    setReq(cur => {
      if (cur?.type === 'confirm') cur.resolve(answer === true)
      else if (cur?.type === 'options') cur.resolve(typeof answer === 'string' ? answer : null)
      else if (cur?.type === 'info') cur.resolve()
      return queue.current.shift() ?? null
    })
  }, [])

  const api = useMemo<DialogApi>(
    () => ({
      confirm: opts => new Promise(resolve => push({ type: 'confirm', opts, resolve })),
      info: opts => new Promise(resolve => push({ type: 'info', opts, resolve })),
      options: opts => new Promise(resolve => push({ type: 'options', opts, resolve })),
    }),
    [push],
  )

  return (
    <Ctx.Provider value={api}>
      {children}
      <Modal visible={!!req} transparent animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={() => close(null)}>
        {req ? <DialogSheet req={req} onClose={close} /> : null}
      </Modal>
    </Ctx.Provider>
  )
}

function DialogSheet({ req, onClose }: { req: Request; onClose: (answer: unknown) => void }) {
  const { c } = useTheme()
  const { t } = useI18n()
  const insets = useSafeAreaInsets()
  const title = req.opts.title

  const announce = () => AccessibilityInfo.announceForAccessibility(title)

  let body: ReactNode
  if (req.type === 'options') {
    body = (
      <>
        <Text accessibilityRole="header" style={[type.headline, { color: c.textPrimary }]}>
          {req.opts.title}
        </Text>
        {req.opts.subtitle ? (
          <Text style={[type.caption, styles.subtitle, { color: c.textSecondary }]} numberOfLines={2}>
            {req.opts.subtitle}
          </Text>
        ) : null}
        <View style={[styles.list, { backgroundColor: c.lineSoft }]}>
          {req.opts.options.map(o => {
            const color = o.destructive ? c.danger : c.textPrimary
            const Icon = o.icon
            return (
              <Pressable
                key={o.id}
                accessibilityRole="button"
                onPress={() => onClose(o.id)}
                style={({ pressed }) => [styles.option, { backgroundColor: pressed ? c.paper2 : c.card }]}
              >
                <Icon size={22} color={color} strokeWidth={2} />
                <Text style={[type.body, styles.optionLabel, { color, fontFamily: 'Shantell-Bold' }]}>{o.label}</Text>
              </Pressable>
            )
          })}
        </View>
        <Pressable accessibilityRole="button" onPress={() => onClose(null)} style={styles.textButton}>
          <Text style={[type.body, { color: c.textSecondary }]}>{t('common.close')}</Text>
        </Pressable>
      </>
    )
  } else {
    const kind: DialogKind = req.type === 'info' ? 'info' : (req.opts.kind ?? 'confirm')
    const Icon = req.opts.icon ?? (kind === 'destructive' ? Trash2 : kind === 'info' ? Info : Timer)
    const badgeBg = kind === 'destructive' ? c.dangerSoft : kind === 'info' ? c.paper2 : c.emberSoft
    const badgeFg = kind === 'destructive' ? c.danger : kind === 'info' ? c.textPrimary : c.emberText
    const primary = req.type === 'info' ? (req.opts.ok ?? t('dialog.ok')) : req.opts.confirm
    const cancel = req.type === 'confirm' ? (req.opts.cancel ?? t('common.notNow')) : null
    body = (
      <>
        <View style={[styles.badge, { backgroundColor: badgeBg }]} importantForAccessibility="no-hide-descendants">
          <Icon size={24} color={badgeFg} strokeWidth={2} />
        </View>
        <Text accessibilityRole="header" style={[type.title, { color: c.textPrimary }]}>
          {title}
        </Text>
        {req.opts.message ? <Text style={[type.body, { color: c.textSecondary }]}>{req.opts.message}</Text> : null}
        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            onPress={() => onClose(true)}
            style={({ pressed }) => [styles.primary, { backgroundColor: kind === 'destructive' ? c.danger : c.ink, opacity: pressed ? 0.85 : 1 }]}
          >
            <Text style={[styles.primaryLabel, { color: kind === 'destructive' ? '#FFFCF6' : c.onInk }]}>{primary}</Text>
            {kind === 'confirm' ? <ArrowRight size={20} color={c.ember} strokeWidth={2.4} /> : null}
          </Pressable>
          {cancel ? (
            <Pressable accessibilityRole="button" onPress={() => onClose(false)} style={styles.textButton}>
              <Text style={[type.body, { color: c.textSecondary }]}>{cancel}</Text>
            </Pressable>
          ) : null}
        </View>
      </>
    )
  }

  return (
    <View style={styles.root} onLayout={announce}>
      <Pressable style={styles.veil} accessibilityRole="button" accessibilityLabel={t('common.close')} onPress={() => onClose(null)} />
      <View
        accessibilityViewIsModal
        style={[styles.sheet, { backgroundColor: c.card, paddingBottom: Math.max(insets.bottom, 16) + 18 }]}
      >
        <View style={[styles.grabber, { backgroundColor: c.lineSoft }]} />
        <ScrollView bounces={false} contentContainerStyle={styles.content}>
          {body}
        </ScrollView>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  veil: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(22,21,19,0.35)' },
  sheet: {
    width: '100%',
    maxWidth: SHEET_MAX_WIDTH,
    alignSelf: 'center',
    maxHeight: '88%',
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingTop: 10,
    shadowColor: '#161513',
    shadowOpacity: 0.16,
    shadowRadius: 32,
    shadowOffset: { width: 0, height: -8 },
    elevation: 16,
  },
  grabber: { width: 40, height: 5, borderRadius: 3, alignSelf: 'center', marginBottom: 6 },
  content: { paddingHorizontal: 24, paddingTop: 8, gap: 14 },
  badge: { width: 52, height: 52, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
  actions: { gap: 4, paddingTop: 6 },
  primary: { minHeight: 56, borderRadius: radius.sm, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 20 },
  primaryLabel: { fontFamily: 'PinhaHand-Bold', fontSize: 19, lineHeight: 24, textAlign: 'center' },
  textButton: { minHeight: minTouch, alignItems: 'center', justifyContent: 'center' },
  subtitle: { marginTop: -10 },
  list: { borderRadius: radius.md, overflow: 'hidden', gap: 1 },
  option: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16 },
  optionLabel: { flex: 1 },
})
