import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { minTouch, radius, type } from '@/theme/tokens'
import { useWindowLayout } from '@/theme/layout'
import { useTheme } from '@/theme/useTheme'

// Aviso curto no rodapé, igual ao toast do desktop (app-context.tsx): 6 s por
// padrão, com uma ação opcional ("Ver em Salvos", "Desfazer"). Fica por cima de
// tudo, inclusive das folhas do leitor, e é anunciado pelo leitor de tela.

export interface ToastOptions {
  message: string
  action?: { label: string; onPress: () => void }
  duration?: number
}

const DEFAULT_DURATION = 6000
const ToastContext = createContext<(t: ToastOptions) => void>(() => {})

export function useToast() {
  return useContext(ToastContext)
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<(ToastOptions & { id: number }) | null>(null)
  const seq = useRef(0)
  const show = useCallback((t: ToastOptions) => {
    seq.current++
    setToast({ ...t, id: seq.current })
    AccessibilityInfo.announceForAccessibility(t.message)
  }, [])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(cur => (cur?.id === toast.id ? null : cur)), toast.duration ?? DEFAULT_DURATION)
    return () => clearTimeout(timer)
  }, [toast])

  const value = useMemo(() => show, [show])
  return (
    <ToastContext.Provider value={value}>
      {children}
      {toast ? <ToastView toast={toast} onDone={() => setToast(null)} /> : null}
    </ToastContext.Provider>
  )
}

function ToastView({ toast, onDone }: { toast: ToastOptions; onDone: () => void }) {
  const { c } = useTheme()
  const insets = useSafeAreaInsets()
  const { widthClass } = useWindowLayout()
  const wide = widthClass !== 'compact'
  return (
    <View pointerEvents="box-none" style={[styles.host, { bottom: insets.bottom + 88, alignItems: wide ? 'center' : 'stretch' }]}>
      <View accessibilityLiveRegion="polite" style={[styles.toast, wide && styles.wide, { backgroundColor: c.ink }]}>
        <Text style={[type.callout, styles.text, { color: c.onInk }]}>{toast.message}</Text>
        {toast.action ? (
          <Pressable
            accessibilityRole="button"
            hitSlop={6}
            onPress={() => {
              toast.action?.onPress()
              onDone()
            }}
            style={styles.action}
          >
            <Text style={[type.headline, { color: c.ember }]}>{toast.action.label}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  host: { position: 'absolute', left: 12, right: 12 },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: radius.md,
    paddingLeft: 16,
    paddingRight: 8,
    minHeight: minTouch,
    paddingVertical: 6,
  },
  wide: { minWidth: 344, maxWidth: 560 },
  text: { flex: 1 },
  action: { minHeight: minTouch, justifyContent: 'center', paddingHorizontal: 8 },
})
