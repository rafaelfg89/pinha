import { useColorScheme } from 'react-native'
import { settings, useSetting } from '@/data/settings'
import { colors, type Colors, type ColorScheme } from './tokens'

/** Cores do tema atual: o escolhido em Ajustes, ou o do sistema (padrão, como no desktop). */
export function useTheme(): { scheme: ColorScheme; c: Colors } {
  const system = useColorScheme()
  const pref = useSetting(settings.theme)
  const scheme: ColorScheme = pref === 'system' ? (system === 'dark' ? 'dark' : 'light') : pref
  return { scheme, c: colors[scheme] }
}
