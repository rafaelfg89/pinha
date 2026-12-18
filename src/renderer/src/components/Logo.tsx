import iconUrl from '../assets/pinha-icon.svg'

/** Ícone da Pinha: araucária no sol (Figma › 06 · Marca › V5). */
export function LogoMark({ size = 40 }: { size?: number }): React.ReactNode {
  return <img src={iconUrl} width={size} height={size} alt="Pinha" draggable={false} style={{ display: 'block' }} />
}
