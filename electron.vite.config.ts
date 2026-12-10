import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    resolve: { alias: { '@': resolve(__dirname, 'src/renderer/src') } },
    plugins: [react(), tailwindcss()],
    // Küçültülmüş paket: daha hızlı açılış ve sayfa geçişi
    build: { minify: 'esbuild', target: 'chrome120', cssMinify: true }
  }
})
