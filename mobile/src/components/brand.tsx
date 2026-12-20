import { Image, View, type ImageStyle, type StyleProp, type ViewStyle } from 'react-native'
import { LOGO, MASCOT, PAPER_ICONS, type MascotPose, type PaperIconName } from '@/brand/assets'

// As artes são decorativas: o texto ao lado já diz tudo, então ficam fora do
// leitor de tela (accessible={false} + importantForAccessibility="no").
const hidden = { accessible: false, importantForAccessibility: 'no' as const, accessibilityElementsHidden: true }

/** Ícone de papel: navegação e identidade de recurso. Ações pequenas usam ícones de traço. */
export function PaperIcon({ name, size = 26, style }: { name: PaperIconName; size?: number; style?: StyleProp<ImageStyle> }) {
  return <Image source={PAPER_ICONS[name]} style={[{ width: size, height: size }, style]} resizeMode="contain" {...hidden} />
}

/** Serelepe numa pose. Proporção quadrada, recorte com o morrinho de papel. */
export function Mascot({ pose, size = 200, style }: { pose: MascotPose; size?: number; style?: StyleProp<ImageStyle> }) {
  return <Image source={MASCOT[pose]} style={[{ width: size, height: size }, style]} resizeMode="contain" {...hidden} />
}

export function Logo({ size = 48, style }: { size?: number; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={style} {...hidden}>
      <Image source={LOGO} style={{ width: size, height: size * 0.96 }} resizeMode="contain" />
    </View>
  )
}
