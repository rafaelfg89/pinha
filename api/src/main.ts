/*
  A entrada de produção. Copiada do Bardofolk, com as mesmas duas regras da
  hospedagem (Passenger/lsnode da Hostinger), que custaram deploys quebrados lá:

  1. **A entrada sempre escuta.** O `createServer` mora em `server.ts` para os
     testes montarem o servidor sem socket e sem o laço de jobs; esta entrada
     não tem guarda de "sou o módulo principal?", porque o Passenger carrega o
     arquivo de um jeito que nunca casa com o `argv`.

  2. **A entrada é síncrona no topo.** O lsnode faz `require(startupFile)`, e
     `require()` de módulo com `await` no topo é recusado. Por isso a subida
     vai dentro de uma função, por `.then()`. Nenhum módulo do grafo pode ter
     `await` no topo.
*/
import { createServer } from './server.ts'
import { closeConnection, db } from './db/client.ts'
import { startJobs } from './jobs/index.ts'
import { env } from './env.ts'

function start(): void {
  createServer()
    .then((app) => {
      const shutdown = async (signal: string) => {
        app.log.info({ signal }, 'encerrando')
        await app.close()
        await closeConnection()
        process.exit(0)
      }

      process.on('SIGINT', () => void shutdown('SIGINT'))
      process.on('SIGTERM', () => void shutdown('SIGTERM'))

      const stopJobs = startJobs(db, app.log)
      process.on('exit', stopJobs)

      return app.listen({ port: env.PORT, host: env.HOST })
    })
    .catch((e) => {
      console.error('falha ao subir', e)
      process.exit(1)
    })
}

start()
