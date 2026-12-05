import { useSyncExternalStore } from 'react'

/**
 * Topluluk kapakları için kişisel tercihler (bu bilgisayarda):
 *  - hepsini gizle (sadece resmi kaynakların kapakları)
 *  - bildirdiğin kapaklar senin için hemen gizlenir
 */
const SHOW_KEY = 'showCommunityCovers'
const HIDDEN_KEY = 'hiddenCovers'
const bus = new EventTarget()

function read(): { show: boolean; hidden: Set<string> } {
  try {
    return {
      show: localStorage.getItem(SHOW_KEY) !== '0',
      hidden: new Set(JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '[]') as string[])
    }
  } catch {
    return { show: true, hidden: new Set() }
  }
}
let state = read()
const notify = () => { state = read(); bus.dispatchEvent(new Event('change')) }

export function setShowCommunityCovers(on: boolean): void {
  try { localStorage.setItem(SHOW_KEY, on ? '1' : '0') } catch { /* yok say */ }
  notify()
}

export function hideCover(url: string): void {
  try { localStorage.setItem(HIDDEN_KEY, JSON.stringify([...state.hidden, url].slice(-500))) } catch { /* yok say */ }
  notify()
}

export function useCoverPrefs() {
  return useSyncExternalStore(
    (cb) => { bus.addEventListener('change', cb); return () => bus.removeEventListener('change', cb) },
    () => state
  )
}

/** Bu kapak gösterilsin mi? (resmi kapaklar her zaman) */
export function coverVisible(prefs: ReturnType<typeof read>, url: string | null | undefined, coverBy: string | null | undefined): boolean {
  if (!url) return false
  if (!coverBy) return true
  return prefs.show && !prefs.hidden.has(url)
}
