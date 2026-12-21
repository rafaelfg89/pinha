import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { env } from '../env.ts'
import * as schema from './schema.ts'

const connection = postgres(env.DATABASE_URL, {
  max: env.NODE_ENV === 'production' ? 20 : 5,
  idle_timeout: 20,
  connect_timeout: 10,
  // Datas vêm e voltam como Date; o driver não deve inventar fuso.
  transform: { undefined: null },
  // O `IF NOT EXISTS` das partições avisa a cada volta do laço; aviso não é erro.
  onnotice: () => {},
})

export const db = drizzle(connection, { schema, casing: 'snake_case' })

export type Database = typeof db
/**
 * Toda regra que precisa de atomicidade recebe `Transaction`, nunca `Database`:
 * o tipo impede chamar a regra fora de uma transação.
 */
export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0]

export async function closeConnection() {
  await connection.end({ timeout: 5 })
}
