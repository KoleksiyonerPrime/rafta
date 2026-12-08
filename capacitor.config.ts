import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.rafta.app',
  appName: 'Rafta',
  webDir: 'mobile-www',
  android: {
    // Uygulama içi bağlantılar https://localhost üzerinden; YouTube gömmesi için kimlik
    appendUserAgent: 'Rafta-Android'
  },
  plugins: {
    // Durum çubuğu ve alt çubuk payları CSS değişkeni olarak gelir (--safe-area-inset-*)
    SystemBars: { insetsHandling: 'css', initialViewportFitValueHint: 'cover', style: 'DARK' }
  }
}

export default config
