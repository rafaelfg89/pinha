import type { ReactNode } from 'react'
import { UserRound } from 'lucide-react'

/** Retrato da pessoa: a inicial do nome em papel sálvia. O nome sempre aparece ao lado, em texto. */
export function Avatar({ name, size }: { name?: string | null; size: number }): ReactNode {
  const initial = [...(name?.trim() ?? '')][0]?.toUpperCase()
  return (
    <span className="avatar" aria-hidden style={{ width: size, height: size, fontSize: size * 0.46 }}>
      {initial ?? <UserRound size={size * 0.5} />}
    </span>
  )
}
