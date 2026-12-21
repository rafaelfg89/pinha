import { ArrowRight } from 'lucide-react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Seta em brasa depois do rótulo (padrão: sim). */
  arrow?: boolean
  wide?: boolean
  children: ReactNode
}

/**
 * Botão principal (Figma › v2/Botão, variante Principal): retângulo de tinta, rótulo manuscrito creme
 * e seta em brasa. Um por tela.
 */
export function PrimaryButton({ arrow = true, wide = false, className = '', children, ...rest }: Props): ReactNode {
  return (
    <button type="button" className={`btn btn-primary ${wide ? 'btn-wide' : ''} ${className}`} {...rest}>
      {children}
      {arrow && <ArrowRight className="arrow" strokeWidth={2} aria-hidden />}
    </button>
  )
}
