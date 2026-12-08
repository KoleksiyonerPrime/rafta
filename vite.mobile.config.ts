import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Android (Capacitor) için arayüz derlemesi: masaüstüyle aynı kod, çıktı mobile-www klasörüne
export default defineConfig({
  root: resolve(__dirname, 'src/renderer'),
  envDir: __dirname, // .env.production (Supabase adresi ve herkese açık anahtar) proje kökünde
  base: './',
  resolve: { alias: { '@': resolve(__dirname, 'src/renderer/src') } },
  plugins: [react(), tailwindcss()],
  build: { outDir: resolve(__dirname, 'mobile-www'), emptyOutDir: true, chunkSizeWarningLimit: 4000 }
})
