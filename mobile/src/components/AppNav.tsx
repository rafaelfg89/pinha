import { BlurView } from 'expo-blur'
import type { BottomTabBarProps } from 'expo-router/js-tabs'
import { Bookmark, ChartColumn, House, LibraryBig, Settings, type LucideIcon } from 'lucide-react-native'
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useWindowLayout } from '@/theme/layout'
import { radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

/** Ícone (Lucide, traço 2) de cada aba — Figma "v2 · Ícones". */
export const TAB_ICONS: Record<string, LucideIcon> = {
  index: House,
  library: LibraryBig,
  saved: Bookmark,
  stats: ChartColumn,
  settings: Settings,
}

/** Espaço que as telas deixam embaixo para o conteúdo rolar por trás da barra flutuante. */
export const FLOATING_BAR_SPACE = 110

/**
 * Navegação v2 (Figma: v2/Barra flutuante e v2/Trilho flutuante).
 * - Celular: barra arredondada flutuando sobre o conteúdo, 12 acima da área
 *   segura e 14 das laterais. O conteúdo rola por trás dela.
 * - Janela ≥ 600 ou baixa: trilho vertical flutuante à esquerda.
 * - iOS: vidro só na barra (BlurView + papel a ~62% + borda clara + sombra).
 *   Android: cartão sólido com elevação.
 * - Item ativo: pílula ink com ícone e rótulo creme; `selected` para o leitor de
 *   tela (a cor nunca é a única pista: o ativo também ganha forma e peso).
 * Um único navegador para todos os tamanhos: dobrar/girar não remonta as telas.
 */
export function AppNav({ state, descriptors, emitter, navigateToTab }: BottomTabBarProps) {
  const { c, scheme } = useTheme()
  const insets = useSafeAreaInsets()
  const { rail } = useWindowLayout()
  const glass = Platform.OS === 'ios'

  const items = state.routes.map((route, index) => {
    const { options } = descriptors[route.key]
    const label = typeof options.tabBarLabel === 'string' ? options.tabBarLabel : (options.title ?? route.name)
    const focused = state.index === index
    const Icon = TAB_ICONS[route.name] ?? House
    const onPress = () => {
      const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true })
      if (!focused && !event.defaultPrevented) navigateToTab(route.key)
    }
    const fg = focused ? c.onInk : c.textPrimary
    return (
      <Pressable
        key={route.key}
        accessibilityRole="tab"
        accessibilityState={{ selected: focused }}
        accessibilityLabel={label}
        onPress={onPress}
        onLongPress={() => emitter.emit({ type: 'tabLongPress', target: route.key })}
        style={[rail ? styles.railItem : styles.barItem, focused && { backgroundColor: c.ink }]}
      >
        <Icon size={22} color={fg} strokeWidth={2} />
        <Text numberOfLines={1} style={[type.caption, styles.label, { color: fg, fontFamily: focused ? 'Shantell-Bold' : 'Shantell-Regular' }]}>
          {label}
        </Text>
      </Pressable>
    )
  })

  const shellStyle = [
    rail ? styles.railShell : styles.barShell,
    { borderColor: glass ? (scheme === 'dark' ? 'rgba(246,238,227,0.18)' : 'rgba(255,255,255,0.7)') : c.lineSoft },
    !glass && { backgroundColor: c.card },
  ]
  const content = (
    <>
      {glass ? (
        <>
          <BlurView intensity={40} tint={scheme === 'dark' ? 'dark' : 'light'} style={StyleSheet.absoluteFill} />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: c.paper, opacity: 0.62 }]} />
        </>
      ) : null}
      {items}
    </>
  )

  if (rail) {
    // Trilho: ocupa uma coluna à esquerda (as telas começam depois dele).
    return (
      <View style={[styles.railHost, { paddingLeft: insets.left + 14, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12 }]}>
        <View accessibilityRole="tablist" style={[shellStyle, styles.shadow]}>
          {content}
        </View>
      </View>
    )
  }
  // Barra: flutua sobre o conteúdo (posição absoluta), sem ocupar altura na tela.
  return (
    <View pointerEvents="box-none" style={[styles.barHost, { bottom: insets.bottom + 12, left: insets.left + 14, right: insets.right + 14 }]}>
      <View accessibilityRole="tablist" style={[shellStyle, styles.shadow]}>
        {content}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  barHost: { position: 'absolute', alignItems: 'center' },
  barShell: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    maxWidth: 520,
    padding: 6,
    gap: 2,
    borderRadius: radius.full,
    borderWidth: 1,
    overflow: 'hidden',
  },
  barItem: { flex: 1, minHeight: 56, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', gap: 2, paddingHorizontal: 2 },
  railHost: { justifyContent: 'center' },
  railShell: { width: 84, paddingVertical: 8, paddingHorizontal: 6, gap: 4, borderRadius: 42, borderWidth: 1, alignItems: 'center', overflow: 'hidden' },
  railItem: { width: 72, minHeight: 60, borderRadius: 36, alignItems: 'center', justifyContent: 'center', gap: 2 },
  label: { fontSize: 11, lineHeight: 14 },
  shadow: {
    shadowColor: '#161513',
    shadowOpacity: 0.14,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
})
