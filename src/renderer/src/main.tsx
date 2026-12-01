import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './i18n'
import './index.css'
import { loadSavedAppearance } from './lib/theme'

loadSavedAppearance() // tema, ilk karede doğru görünsün
import App from './App'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
