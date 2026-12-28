import { Image, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { ART } from '@/brand/assets'
import { useTheme } from '@/theme/useTheme'

/**
 * Ilustração na largura do bloco, com proporção fixa.
 * A moldura é uma View de propósito: imagem do pacote traz a altura original do
 * arquivo, que vence o aspectRatio quando o estilo só dá a largura.
 */
export function ArtImage({ art, ratio, style }: { art: keyof typeof ART; ratio: number; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme()
  return (
    <View style={[styles.frame, { aspectRatio: ratio, backgroundColor: c.paper2 }, style]}>
      <Image source={ART[art]} accessible={false} style={styles.image} resizeMode="cover" />
    </View>
  )
}

const styles = StyleSheet.create({
  // Em janelas largas a arte não toma a tela inteira.
  frame: { width: '100%', maxWidth: 520, alignSelf: 'center', overflow: 'hidden', borderRadius: 20 },
  image: { width: '100%', height: '100%' },
})
