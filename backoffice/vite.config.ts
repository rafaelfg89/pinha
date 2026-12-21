import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  /*
    `host: true` escuta nas duas pilhas, como no Bardofolk: sem isto o Vite
    subia só em `[::1]` e `http://127.0.0.1:5174` não conectava.
    Porta 5174 porque a 5173 é do backoffice do Bardofolk.
  */
  server: { host: true, port: 5174, strictPort: true },
  plugins: [react()],
})
