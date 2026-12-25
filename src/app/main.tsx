import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/base.css'

if (import.meta.env.DEV && !window.desk) await import('./dev/desk')
const { App } = await import('./App')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
