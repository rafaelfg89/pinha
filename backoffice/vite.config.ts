import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv, type Plugin } from 'vite'

/**
 * Os cabeçalhos de segurança do backoffice, gerados junto com o build: o
 * endereço da API muda por ambiente (`VITE_API_URL`) e precisa estar na CSP.
 *
 * Publicado como site estático na Hostinger (`.hostinger/site.example.json`),
 * que lê o `.htaccess`. A CSP vai também numa `<meta>`, para valer mesmo se o
 * servidor ignorar o `.htaccess` (`frame-ancestors` só existe no cabeçalho).
 * O token do administrador fica no `sessionStorage`: esta é a segunda barreira
 * contra um script que não seja nosso.
 *
 * O que a página carrega, e nada mais: os próprios arquivos, a API e o botão do
 * Google (script, estilo e janela em `accounts.google.com/gsi/`).
 */
const GOOGLE = 'https://accounts.google.com/gsi/'

function contentSecurityPolicy(apiUrl: string, options: { header: boolean }): string {
  return [
    "default-src 'none'",
    `script-src 'self' ${GOOGLE}client`,
    // O botão do Google escreve `style="…"` no próprio HTML: sem 'unsafe-inline' ele não aparece.
    // Estilo em linha não roda código; scripts seguem só daqui e do Google.
    `style-src 'self' 'unsafe-inline' ${GOOGLE}style`,
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src 'self' ${new URL(apiUrl).origin} ${GOOGLE}`,
    `frame-src ${GOOGLE}`,
    "base-uri 'none'",
    "form-action 'self'",
    ...(options.header ? ["frame-ancestors 'none'"] : []),
  ].join('; ')
}

function securityHeaders(apiUrl: string): Plugin {
  const https = apiUrl.startsWith('https://')
  const htaccess = `# Gerado por backoffice/vite.config.ts. Não edite aqui.
# App de página única: endereço que não é arquivo volta ao index.
RewriteEngine On
RewriteCond %{REQUEST_FILENAME} !-f
RewriteCond %{REQUEST_FILENAME} !-d
RewriteRule . /index.html [L]
<IfModule mod_headers.c>
  Header always set Content-Security-Policy "${contentSecurityPolicy(apiUrl, { header: true })}"
  Header always set X-Content-Type-Options "nosniff"
  Header always set X-Frame-Options "DENY"
  Header always set Referrer-Policy "no-referrer"
  Header always set Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=()"
  Header always set Cross-Origin-Opener-Policy "same-origin-allow-popups"
  Header always set X-Robots-Tag "noindex, nofollow"
${https ? '  Header always set Strict-Transport-Security "max-age=31536000"\n' : ''}</IfModule>
`
  return {
    name: 'pinha-security-headers',
    apply: 'build',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: contentSecurityPolicy(apiUrl, { header: false }) }, injectTo: 'head-prepend' },
    ],
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: '.htaccess', source: htaccess })
    },
  }
}

export default defineConfig(({ mode }) => {
  const apiUrl = loadEnv(mode, fileURLToPath(new URL('.', import.meta.url)), 'VITE_').VITE_API_URL ?? 'http://localhost:3340'
  // Build de produção sem a API em https publicaria uma CSP e um painel falando com localhost:
  // o token do Google e o de administrador iriam para o que estivesse escutando ali.
  if (mode === 'production' && !apiUrl.startsWith('https://')) {
    throw new Error('VITE_API_URL precisa ser o endereço https da API para o build do backoffice')
  }
  return {
    /*
      Só na própria máquina (127.0.0.1): `host: true` abria o painel para a
      rede inteira. Sem `host`, o Vite subia só em `[::1]` e
      `http://127.0.0.1:5174` não conectava; com o endereço escrito, conecta.
      Porta 5174 porque a 5173 é do backoffice do Bardofolk.
    */
    server: { host: '127.0.0.1', port: 5174, strictPort: true },
    plugins: [react(), securityHeaders(apiUrl)],
  }
})
