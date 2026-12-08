import { Capacitor } from '@capacitor/core'

/** Android uygulaması mı (Capacitor)? Masaüstünde (Electron) ve tarayıcıda false */
export const isNative = Capacitor.isNativePlatform()
export const platform: 'android' | 'desktop' | 'web' =
  Capacitor.getPlatform() === 'android' ? 'android' : typeof window !== 'undefined' && window.desktop ? 'desktop' : 'web'

/** Sesli arama (WebRTC) şimdilik yalnızca masaüstünde */
export const callsSupported = !isNative
