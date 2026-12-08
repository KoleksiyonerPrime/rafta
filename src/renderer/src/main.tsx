import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/fraunces/full.css'
import '@fontsource-variable/fraunces/full-italic.css'
import '@fontsource-variable/literata/opsz.css'
import '@fontsource-variable/literata/opsz-italic.css'
import './i18n'
import './index.css'
import { loadSavedAppearance } from './lib/theme'
import { setupNative } from './lib/native'

loadSavedAppearance() // tema, ilk karede doğru görünsün
setupNative() // Android: geri tuşu, dış bağlantılar
import App from './App'
import ErrorBoundary from './components/ErrorBoundary'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
)
