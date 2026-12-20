import { useColorScheme } from 'react-native'
import { colors, type Colors, type ColorScheme } from './tokens'

/** Cores do tema atual. Segue o modo claro/escuro do sistema. */
export function useTheme(): { scheme: ColorScheme; c: Colors } {
  const scheme: ColorScheme = useColorScheme() === 'dark' ? 'dark' : 'light'
  return { scheme, c: colors[scheme] }
}
