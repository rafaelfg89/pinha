import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  // Publicada dentro do site, em /conta/ (ver site/config.mjs).
  base: '/conta/',
  server: { host: '127.0.0.1', port: 5175, strictPort: true },
  plugins: [react()],
})
