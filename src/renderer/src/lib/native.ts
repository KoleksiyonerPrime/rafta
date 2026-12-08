import { App } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { isNative } from './platform'
import { popBack } from './backStack'

/** Dış bağlantıyı aç: Android'de uygulama içi tarayıcı sekmesi, masaüstünde varsayılan tarayıcı */
export async function openExternal(url: string): Promise<void> {
  if (!/^https:\/\//.test(url)) return
  if (isNative) await Browser.open({ url })
  else if (window.desktop) await window.desktop.openExternal(url)
  else window.open(url, '_blank', 'noopener')
}

/**
 * rafta:// dönüş linkleri (Google girişi, e-posta doğrulama, şifre sıfırlama).
 * Uygulama linkle açıldıysa ilk link de iletilir.
 */
export function onNativeAuthUrl(cb: (url: string) => void): () => void {
  if (!isNative) return () => {}
  const accept = (url?: string) => {
    if (!url || !url.startsWith('rafta://')) return
    Browser.close().catch(() => {})
    cb(url)
  }
  App.getLaunchUrl().then((r) => accept(r?.url)).catch(() => {})
  const sub = App.addListener('appUrlOpen', (e) => accept(e.url))
  return () => { sub.then((h) => h.remove()).catch(() => {}) }
}

/**
 * Android açılış ayarları:
 *  - Geri tuşu: açık pencereyi kapat → önceki sayfa → ana sayfadaysa uygulamayı arka plana al
 *  - Yeni sekmede açılan bağlantılar uygulama içi tarayıcı sekmesinde açılır
 */
export function setupNative(): void {
  if (!isNative) return
  document.documentElement.classList.add('native')
  document.addEventListener('click', (e) => {
    const a = (e.target as Element | null)?.closest?.('a[target="_blank"]') as HTMLAnchorElement | null
    if (a && /^https:\/\//.test(a.href)) { e.preventDefault(); openExternal(a.href).catch(() => {}) }
  }, true)
  App.addListener('backButton', ({ canGoBack }) => {
    if (popBack()) return
    const route = location.hash.replace(/^#/, '') || '/feed'
    if (canGoBack && route !== '/feed') history.back()
    else App.minimizeApp().catch(() => {})
  }).catch(() => {})
}

/** Uygulama öne gelince (güncelleme denetimi vb.) */
export function onResume(cb: () => void): () => void {
  if (!isNative) return () => {}
  const sub = App.addListener('resume', cb)
  return () => { sub.then((h) => h.remove()).catch(() => {}) }
}

export async function nativeVersion(): Promise<string | null> {
  if (!isNative) return null
  try { return (await App.getInfo()).version } catch { return null }
}
