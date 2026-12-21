import { useState } from 'react'
import { Card, Loading, Problem, Row } from '../components/Pieces.tsx'
import { listDevices, messageOf, removeDevice, signOut, signOutEverywhere, type Device } from '../lib/api.ts'
import { deviceName, relativeDay } from '../lib/format.ts'
import { useLoad } from '../lib/useLoad.ts'

export function DevicesScreen({ onLeave }: { onLeave: () => void }) {
  const { data, error, reload } = useLoad(listDevices, ['devices'])
  const [failure, setFailure] = useState<string | null>(null)
  if (error) return <Problem message={error} onRetry={reload} />
  if (!data) return <Loading />

  const leave = (device: Device) => {
    setFailure(null)
    const run = device.current ? signOut().then(onLeave) : removeDevice(device.id).then(reload)
    run.catch((e: unknown) => setFailure(messageOf(e)))
  }

  return (
    <>
      <h1>Aparelhos</h1>
      <Card title="Onde sua conta está aberta">
        {data.map((d) => (
          <Row
            key={d.id}
            title={d.current ? 'Este navegador' : deviceName(d.platform)}
            detail={`Usado ${relativeDay(d.lastUsedAt)}${d.appVersion ? ` · versão ${d.appVersion}` : ''}`}
            action={<button className="link" onClick={() => leave(d)}>Sair</button>}
          />
        ))}
      </Card>
      {failure && <p className="error" role="alert">{failure}</p>}
      <section className="aside">
        <div>
          <h2>Perdeu um aparelho?</h2>
          <p>Saia de todos de uma vez, inclusive deste.</p>
        </div>
        <button className="button button--line" onClick={() => signOutEverywhere().then(onLeave, (e: unknown) => setFailure(messageOf(e)))}>
          Sair de todos
        </button>
      </section>
    </>
  )
}
