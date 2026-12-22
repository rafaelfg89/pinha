import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv, type Plugin } from 'vite'

/**
 * Os cabeçalhos de segurança da área da conta, gerados junto com o build: o
 * endereço da API muda por ambiente (`VITE_API_URL`) e precisa estar na CSP.
 *
 * A Hostinger serve `/conta/` com LiteSpeed, que lê o `.htaccess` da pasta; ele
 * vence o da raiz do site (`site/build.mjs`) para tudo que está aqui dentro.
 * A CSP vai também numa `<meta>`, para valer mesmo se o servidor ignorar o
 * `.htaccess` (`frame-ancestors` só existe no cabeçalho).
 *
 * O que a página carrega, e nada mais: os próprios arquivos e os do site (mesma
 * origem), a API, o botão do Google (script, estilo e janela em
 * `accounts.google.com/gsi/`) e o QR Code do Pix, que vem em `data:`.
 */
const GOOGLE = 'https://accounts.google.com/gsi/'

function contentSecurityPolicy(apiUrl: string, options: { header: boolean }): string {
  const api = new URL(apiUrl).origin
  return [
    "default-src 'none'",
    `script-src 'self' ${GOOGLE}client`,
    // O botão do Google escreve `style="…"` no próprio HTML: sem 'unsafe-inline' ele não aparece.
    // Estilo em linha não roda código; scripts seguem só daqui e do Google.
    `style-src 'self' 'unsafe-inline' ${GOOGLE}style`,
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src 'self' ${api} ${GOOGLE}`,
    `frame-src ${GOOGLE}`,
    "manifest-src 'self'",
    "base-uri 'none'",
    "form-action 'self'",
    ...(options.header ? ["frame-ancestors 'none'"] : []),
  ].join('; ')
}

function securityHeaders(apiUrl: string, https: boolean): Plugin {
  const htaccess = `# Gerado por account/vite.config.ts. Não edite aqui.
# App de página única: endereço que não é arquivo volta ao index.
RewriteEngine On
RewriteBase /conta/
RewriteCond %{REQUEST_FILENAME} !-f
RewriteCond %{REQUEST_FILENAME} !-d
RewriteRule . /conta/index.html [L]
<IfModule mod_headers.c>
  Header always set Content-Security-Policy "${contentSecurityPolicy(apiUrl, { header: true })}"
  Header always set X-Content-Type-Options "nosniff"
  Header always set X-Frame-Options "DENY"
  Header always set Referrer-Policy "strict-origin-when-cross-origin"
  Header always set Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=()"
  Header always set Cross-Origin-Opener-Policy "same-origin-allow-popups"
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
  const apiUrl = loadEnv(mode, fileURLToPath(new URL('.', import.meta.url)), 'VITE_').VITE_API_URL ?? 'http://127.0.0.1:3341'
  return {
    // Publicada dentro do site, em /conta/ (ver site/config.mjs).
    base: '/conta/',
    server: { host: '127.0.0.1', port: 5175, strictPort: true },
    // HSTS só quando a API é HTTPS: é o sinal de que o site também é.
    plugins: [react(), securityHeaders(apiUrl, apiUrl.startsWith('https://'))],
  }
})
