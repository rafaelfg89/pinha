import { Platform } from 'react-native'
import { accountState, onAccountChange, resumeSessionQuietly } from './account'
import { cloudInBackground } from './cloud'

// A Pinha Cloud com o app fechado ou em segundo plano: o sistema chama esta tarefa de vez em quando
// (Android: WorkManager; iPhone: BGTaskScheduler) e ela faz a mesma volta de envio de cloud.ts, com
// as mesmas regras: conta, termos aceitos, assinatura com envio e Wi-Fi (ou dados móveis liberados).
//
// A tarefa precisa existir antes de qualquer tela: este arquivo é importado pela entrada do app
// (mobile/index.ts), que roda também quando o sistema abre o app só para a tarefa.

export const CLOUD_TASK = 'pinha-cloud-upload'

/** De quanto em quanto tempo pedir (em minutos). O sistema trata como mínimo e junta com outras. */
const INTERVAL_MINUTES = 60

/**
 * Quanto tempo a volta pode durar. Android: o WorkManager corta em 10 minutos. iPhone: o sistema dá
 * alguns minutos e avisa antes de cortar (`addExpirationListener`). A parte que está subindo quando
 * o tempo acaba é retomada de onde parou na próxima vez.
 */
const BUDGET_MS = Platform.OS === 'ios' ? 3 * 60_000 : 8 * 60_000

type TaskManagerModule = typeof import('expo-task-manager')
type BackgroundTaskModule = typeof import('expo-background-task')

/** Sem a parte nativa (Expo Go, web), não há tarefa: a nuvem segue só com o app aberto. */
function load(): { tasks: TaskManagerModule; background: BackgroundTaskModule } | null {
  try {
    /* eslint-disable @typescript-eslint/no-require-imports */
    return { tasks: require('expo-task-manager') as TaskManagerModule, background: require('expo-background-task') as BackgroundTaskModule }
    /* eslint-enable @typescript-eslint/no-require-imports */
  } catch {
    return null
  }
}

const native = Platform.OS === 'web' ? null : load()

if (native) {
  const { tasks, background } = native
  try {
    tasks.defineTask(CLOUD_TASK, async () => {
      let expired = false
      const expiry = Platform.OS === 'ios' ? background.addExpirationListener(() => (expired = true)) : null
      try {
        if (resumeSessionQuietly()) await cloudInBackground(BUDGET_MS, () => expired)
        return background.BackgroundTaskResult.Success
      } catch {
        return background.BackgroundTaskResult.Failed
      } finally {
        expiry?.remove()
      }
    })
  } catch {
    // Sem a tarefa, a nuvem continua com o app aberto.
  }
}

/** Só quem envia livros precisa da tarefa: sem assinatura (ou só para baixar), ela sai. */
function wanted(): boolean {
  const { account, termsAccepted } = accountState()
  return !!account && termsAccepted && account.cloud.mode === 'full'
}

let scheduling: Promise<void> = Promise.resolve()

async function schedule(on: boolean): Promise<void> {
  if (!native) return
  const { tasks, background } = native
  try {
    const registered = await tasks.isTaskRegisteredAsync(CLOUD_TASK)
    if (on && !registered) {
      if ((await background.getStatusAsync()) !== background.BackgroundTaskStatus.Available) return
      await background.registerTaskAsync(CLOUD_TASK, { minimumInterval: INTERVAL_MINUTES })
    } else if (!on && registered) {
      await background.unregisterTaskAsync(CLOUD_TASK)
    }
  } catch {
    // Tenta de novo na próxima mudança da conta ou na próxima abertura.
  }
}

/** Liga ou desliga a tarefa conforme a conta. Devolve como parar de acompanhar. */
export function initCloudBackground(): () => void {
  const apply = () => {
    const on = wanted()
    scheduling = scheduling.then(() => schedule(on))
  }
  apply()
  return onAccountChange(apply)
}
