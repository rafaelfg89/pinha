import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Fontes da UI v2, empacotadas no app (funciona offline). Licenças OFL em build/licenses.
// "full" traz todos os eixos: Fraunces (SOFT, WONK, opsz) e Shantell Sans (INFM, BNCE, SPAC).
import '@fontsource-variable/fraunces/full.css'
import '@fontsource-variable/shantell-sans/full.css'
import '@fontsource-variable/literata'
import '@fontsource-variable/literata/wght-italic.css'
import './styles/tokens.css'
import './styles/app.css'
import App from './App'
import { I18nProvider } from './i18n'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </StrictMode>
)
