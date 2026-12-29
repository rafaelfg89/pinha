/**
 * Manda os avisos assim que eles nascem, sem esperar o laço de hora em hora.
 *
 * Quem acorda o envio é o próprio aviso (`onNotify`), e não uma consulta de
 * tempos em tempos: o banco de produção dorme quando ninguém usa, e olhar a
 * fila a cada poucos segundos o manteria acordado o dia todo.
 *
 * O laço de hora em hora continua como rede: pega o que sobrou de um processo
 * que caiu entre gravar o aviso e mandar.
 */

import type { FastifyBaseLogger } from 'fastify'
import type { Database } from '../db/client.ts'
import { deliverPushes, nextPushDelay, onNotify } from '../modules/notifications.ts'

const HOUR_MS = 60 * 60_000
/** Piso entre duas voltas: linha travada por outra instância não vira laço apertado. */
const MIN_GAP_MS = 5_000

type Timing = {
  /** Ao subir, para retomar o que ficou pendente. */
  startMs: number
  /** O aviso é gravado dentro da transação de quem o causou: espera ela fechar. */
  settleMs: number
  /** Segunda olhada, para a transação que demorou mais que isso. */
  recheckMs: number
}
const TIMING: Timing = { startMs: 5_000, settleMs: 1_000, recheckMs: 15_000 }

export function startPushLoop(db: Database, log: FastifyBaseLogger, timing: Timing = TIMING): () => void {
  let timer: NodeJS.Timeout | null = null
  let nextAt = Infinity
  let recheckAt = 0
  let running = false
  let stopped = false
  let failures = 0

  /** Vale sempre o horário mais cedo pedido. */
  function schedule(delayMs: number): void {
    const at = Date.now() + delayMs
    if (stopped || at >= nextAt) return
    if (timer) clearTimeout(timer)
    nextAt = at
    timer = setTimeout(() => void run(), delayMs)
  }

  async function run(): Promise<void> {
    timer = null
    nextAt = Infinity
    // Já tem uma volta em andamento: volta logo depois, em vez de mandar em paralelo.
    if (running) return schedule(timing.settleMs)
    running = true
    try {
      const sent = await deliverPushes(db)
      if (sent > 0) log.info({ sent }, 'avisos enviados')
      const wait = await nextPushDelay(db)
      if (wait !== null) schedule(Math.min(Math.max(wait, MIN_GAP_MS), HOUR_MS))
      failures = 0
    } catch (e) {
      log.error({ err: e }, 'envio de avisos falhou')
      schedule(Math.min(60_000 * 2 ** failures++, HOUR_MS))
    } finally {
      running = false
    }
    if (recheckAt > Date.now()) schedule(recheckAt - Date.now())
  }

  const unsubscribe = onNotify(() => {
    recheckAt = Date.now() + timing.recheckMs
    schedule(timing.settleMs)
  })
  schedule(timing.startMs)

  return () => {
    stopped = true
    unsubscribe()
    if (timer) clearTimeout(timer)
  }
}
