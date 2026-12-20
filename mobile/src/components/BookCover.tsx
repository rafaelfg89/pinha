import { StyleSheet, Text, View } from 'react-native'
import { paperShadow } from '@/theme/tokens'

// Capa gerada enquanto o leitor ainda não renderiza a primeira página do livro.
// Cores fixas por livro (mesma paleta do desktop), texto creme sobre fundo escuro.
const PALETTE = ['#2D4F49', '#9E5848', '#24456E', '#2B2826', '#A57421', '#7A2F33', '#2F6E8C', '#5B6B3A', '#4A2335', '#5A4A7A']

export function coverColor(seed: string): string {
  let h = 0
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0
  return PALETTE[h % PALETTE.length]
}

export function BookCover({ title, author, seed, width = 104 }: { title: string; author: string | null; seed: string; width?: number }) {
  const height = Math.round(width * 1.45)
  const scale = width / 104
  // Palavra longa ("Frankenstein") não pode quebrar no meio: reduz a fonte até
  // a maior palavra caber na largura útil da capa (~0,56 em por letra na Fraunces).
  const inner = width - 20 * scale
  const longest = Math.max(...title.split(/\s+/).map(w => w.length), 1)
  const titleSize = Math.min(14 * scale, inner / (longest * 0.56))
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[styles.cover, paperShadow, { width, height, backgroundColor: coverColor(seed), padding: 10 * scale }]}
    >
      <View style={[styles.spine, { width: 5 * scale }]} />
      <Text numberOfLines={4} style={[styles.title, { fontSize: titleSize, lineHeight: titleSize * 1.22 }]}>
        {title}
      </Text>
      {author ? (
        <Text numberOfLines={1} style={[styles.author, { fontSize: 7 * scale }]}>
          {author.toUpperCase()}
        </Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  cover: { borderRadius: 6, justifyContent: 'space-between', overflow: 'hidden' },
  spine: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.18)' },
  title: { fontFamily: 'Fraunces-SemiBold', color: '#F6EBDD' },
  author: { fontFamily: 'Inter-Medium', color: 'rgba(246,235,221,0.75)', letterSpacing: 0.6 },
})
