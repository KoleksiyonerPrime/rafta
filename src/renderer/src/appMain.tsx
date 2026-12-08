import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { setupNative } from './lib/native'
import App from './App'
import ErrorBoundary from './components/ErrorBoundary'

setupNative() // Android: geri tuşu, dış bağlantılar

// Bırakma alanı dışına sürüklenen dosya pencereyi o dosyaya götürmesin
for (const ev of ['dragover', 'drop'] as const) {
  window.addEventListener(ev, (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault() })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
)
