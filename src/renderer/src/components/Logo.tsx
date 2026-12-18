import logoUrl from '../assets/pinha-book-logo.svg'

/** Logo do Pinha Book: pinhões em leque com um livro aberto (Figma › 06 · Marca). */
export function LogoMark({ width = 60 }: { width?: number }): React.ReactNode {
  return (
    <img
      src={logoUrl}
      width={width}
      height={Math.round(width * (1060 / 1580))}
      alt="Pinha Book"
      draggable={false}
      style={{ display: 'block' }}
    />
  )
}
