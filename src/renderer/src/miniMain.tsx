import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import MiniPanel from './pages/MiniPanel'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MiniPanel />
  </StrictMode>
)
