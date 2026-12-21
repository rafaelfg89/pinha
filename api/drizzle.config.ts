import { defineConfig } from 'drizzle-kit'
import { cleanDatabaseUrl } from './src/db/url.ts'

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './src/db/migrations',
  dialect: 'postgresql',
  dbCredentials: {
    url: cleanDatabaseUrl(process.env.DATABASE_URL ?? 'postgres://pinha:pinha@localhost:5434/pinha'),
  },
  casing: 'snake_case',
})
