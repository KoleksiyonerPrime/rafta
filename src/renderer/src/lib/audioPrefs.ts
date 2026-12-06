import { useSyncExternalStore } from 'react'

/** Arama ses ayarları (bu bilgisayarda saklanır) */
export interface AudioPrefs {
  /** boş = varsayılan aygıt */
  inputId: string
  outputId: string
  noiseSuppression: boolean
  echoCancellation: boolean
  autoGain: boolean
  /** Giriş hassasiyeti 0-100 (0 = kapalı, mikrofon hep açık) */
  gate: number
  /** Bas-konuş */
  ptt: boolean
  /** KeyboardEvent.code */
  pttKey: string
  /** Biri konuşunca müziği kıs */
  duck: boolean
  /** Kısılınca müziğin kalan düzeyi (%) */
  duckLevel: number
  /** Kişi başı ses düzeyi 0-100 */
  peerVolume: Record<string, number>
  /** Yalnızca benim için susturulanlar */
  peerMuted: Record<string, boolean>
}

const DEFAULTS: AudioPrefs = {
  inputId: '', outputId: '', noiseSuppression: true, echoCancellation: true, autoGain: true,
  gate: 0, ptt: false, pttKey: 'KeyV', duck: true, duckLevel: 35, peerVolume: {}, peerMuted: {}
}
const KEY = 'audioPrefs'

function load(): AudioPrefs {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (s && typeof s === 'object') return { ...DEFAULTS, ...s, peerVolume: { ...(s.peerVolume ?? {}) }, peerMuted: { ...(s.peerMuted ?? {}) } }
  } catch { /* yok say */ }
  return { ...DEFAULTS }
}

let prefs = load()
const listeners = new Set<() => void>()

export function getAudioPrefs(): AudioPrefs { return prefs }

export function setAudioPrefs(patch: Partial<AudioPrefs>): void {
  prefs = { ...prefs, ...patch }
  try { localStorage.setItem(KEY, JSON.stringify(prefs)) } catch { /* yok say */ }
  for (const l of listeners) l()
}

export function setPeerVolume(id: string, v: number): void {
  setAudioPrefs({ peerVolume: { ...prefs.peerVolume, [id]: Math.max(0, Math.min(100, Math.round(v))) } })
}
export function setPeerMuted(id: string, m: boolean): void {
  const next = { ...prefs.peerMuted }
  if (m) next[id] = true; else delete next[id]
  setAudioPrefs({ peerMuted: next })
}

export function useAudioPrefs(): AudioPrefs {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb) } }, () => prefs)
}

export function micConstraints(p: AudioPrefs): MediaTrackConstraints {
  return {
    deviceId: p.inputId ? { exact: p.inputId } : undefined,
    noiseSuppression: p.noiseSuppression,
    echoCancellation: p.echoCancellation,
    autoGainControl: p.autoGain
  }
}

/** Tuş kodunu okunur hale getir: KeyV → V, Digit1 → 1, Backquote → ` */
export function keyLabel(code: string): string {
  if (code.startsWith('Key')) return code.slice(3)
  if (code.startsWith('Digit')) return code.slice(5)
  if (code.startsWith('Numpad')) return `Num ${code.slice(6)}`
  const map: Record<string, string> = {
    Backquote: '`', Space: 'Space', CapsLock: 'Caps Lock', ShiftLeft: 'Shift', ShiftRight: 'Shift (R)', ControlLeft: 'Ctrl', ControlRight: 'Ctrl (R)',
    AltRight: 'AltGr', Tab: 'Tab', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'",
    Comma: ',', Period: '.', Slash: '/', Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'Page Up', PageDown: 'Page Down'
  }
  return map[code] ?? code
}

/** Ham RMS'ten 0-100 düzey (desibel ölçekli) */
export function rmsToLevel(rms: number): number {
  if (rms <= 0) return 0
  const db = 20 * Math.log10(rms / 128)
  return Math.max(0, Math.min(100, ((db + 60) / 60) * 100))
}

/** Bir çözümleyicinin anlık düzeyi (0-100) */
export function analyserLevel(an: AnalyserNode | null | undefined, buf: Uint8Array<ArrayBuffer>): number {
  if (!an) return 0
  an.getByteTimeDomainData(buf)
  let sum = 0
  for (const v of buf) { const d = v - 128; sum += d * d }
  return rmsToLevel(Math.sqrt(sum / buf.length))
}

/** Konuşuyor sayılma eşiği (0-100 ölçeğinde) */
export const SPEAKING_LEVEL = 45
