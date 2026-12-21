import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../../site/assets/style.css'
import '../../site/assets/showcase.css'
import './account.css'
import { App } from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
