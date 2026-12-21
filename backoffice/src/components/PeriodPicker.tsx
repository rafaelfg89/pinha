import type { Days } from '../lib/metrics.ts'

/** Os períodos, numa linha acima dos gráficos. Valem para a tela inteira. */
export function PeriodPicker(props: { value: Days; onChange: (d: Days) => void }) {
  return (
    <div className="segmented" role="group" aria-label="Período">
      {([7, 30, 90] as const).map((d) => (
        <button key={d} type="button" aria-pressed={props.value === d} onClick={() => props.onChange(d)}>
          {d} dias
        </button>
      ))}
    </div>
  )
}

export function Status(props: { loading: boolean; error: string | null }) {
  if (props.error) return <p className="error" role="alert">{props.error}</p>
  if (props.loading) return <p className="note" aria-live="polite">Carregando…</p>
  return null
}
