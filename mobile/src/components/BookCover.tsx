import { Image, StyleSheet, Text, View } from 'react-native'
import type { CoverColor } from '@/data/paperBooks'
import { paperShadow } from '@/theme/tokens'

// Capa gerada (Figma: v2/Capa). Papéis da paleta v2, título manuscrito que
// diminui até a maior palavra caber, autor em caixa alta e a lombada à esquerda.
// Cores fixas por livro: o mesmo livro tem sempre a mesma capa.
const COVERS = [
  { bg: '#161513', title: '#E25A10', author: '#E25A10' }, // ink + ember
  { bg: '#9AAE8E', title: '#161513', author: '#2B3A2A' }, // sage
  { bg: '#F4B3B6', title: '#161513', author: '#4A2E2F' }, // blush
  { bg: '#FFFCF6', title: '#161513', author: '#5C564E' }, // cream
  { bg: '#E25A10', title: '#161513', author: '#3A1A06' }, // ember
  { bg: '#223D31', title: '#F6EEE3', author: '#C9D2C5' }, // forest
] as const

/** Capa escolhida para o livro de papel (cor da paleta, no lugar do sorteio pelo id). */
const BY_COLOR: Record<CoverColor, (typeof COVERS)[number] | { bg: string; title: string; author: string }> = {
  ink: COVERS[0],
  sage: COVERS[1],
  blush: COVERS[2],
  butter: { bg: '#F3C969', title: '#161513', author: '#4A3A10' },
  ember: COVERS[4],
  forest: COVERS[5],
}

/** Hash FNV-1a: espalha bem os ids (UUID) entre as seis capas. */
export function coverStyle(seed: string) {
  let h = 0x811c9dc5
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 0x01000193) >>> 0
  return COVERS[h % COVERS.length]
}

export function BookCover({ title, author, seed, width = 104, color, imageUri }: {
  title: string
  author: string | null
  seed: string
  width?: number
  color?: CoverColor
  /** Foto da capa (livro de papel). Mantém a lombada por cima, como nas capas geradas. */
  imageUri?: string | null
}) {
  const height = Math.round(width * 1.42)
  const scale = width / 104
  if (imageUri) {
    return (
      <View accessible={false} importantForAccessibility="no-hide-descendants" style={[styles.cover, paperShadow, { width, height }]}>
        <Image source={{ uri: imageUri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
        <View style={[styles.spine, { width: 5 * scale }]} />
      </View>
    )
  }
  const look = color ? BY_COLOR[color] : coverStyle(seed)
  // Palavra longa ("Frankenstein") não pode quebrar no meio: a fonte diminui até
  // a maior palavra caber na largura útil (~0,72 em por letra na letra manuscrita).
  const inner = width - 22 * scale
  const longest = Math.max(...title.split(/\s+/).map(w => w.length), 1)
  const titleSize = Math.min(15 * scale, inner / (longest * 0.72))
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[styles.cover, paperShadow, { width, height, backgroundColor: look.bg, padding: 11 * scale, paddingLeft: 14 * scale }]}
    >
      <View style={[styles.spine, { width: 5 * scale }]} />
      <Text numberOfLines={4} style={[styles.title, { color: look.title, fontSize: titleSize, lineHeight: titleSize * 1.25 }]}>
        {title}
      </Text>
      {author ? (
        <Text numberOfLines={2} style={[styles.author, { color: look.author, fontSize: 7.5 * scale, lineHeight: 11 * scale }]}>
          {author.toUpperCase()}
        </Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  cover: { borderRadius: 2, justifyContent: 'space-between', overflow: 'hidden' },
  spine: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.16)' },
  title: { fontFamily: 'PinhaHand-Bold' },
  author: { fontFamily: 'Shantell-Medium', letterSpacing: 0.8 },
})
