import { getDb } from './db'
import type { SyncDb } from './syncEngine'

/** O banco do app no formato que o motor de sincronização espera. */
export const syncDb: SyncDb = {
  all: <T>(sql: string, ...params: (string | number | null)[]) => getDb().getAllSync<T>(sql, ...params),
  run: (sql, ...params) => void getDb().runSync(sql, ...params),
  transaction: <T>(fn: () => T): T => {
    let result!: T
    getDb().withTransactionSync(() => {
      result = fn()
    })
    return result
  },
}
