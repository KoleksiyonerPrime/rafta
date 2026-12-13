// Hareketli duvar kağıtları ve süs animasyonları için işlemci tasarrufu.
// - Pencere odakta, görünür ve kullanıcı son 1 dakikada etkileşimdeyse "etkin" sayılır;
//   değilse tüm süs animasyonları durur (<html class="motion-idle">).
// - Duvar kağıdı animasyonları tarayıcının 60 kare/sn akışı yerine burada 30 kare/sn
//   adımlarla ilerletilir: yavaş hareketlerde fark edilmez, çizim işi yarıya iner.
// - Ayarlardan tamamen kapatılabilir (duvar kağıdı durağan görünür).
import { useEffect, useRef, useSyncExternalStore } from 'react'

const FPS = 30
const IDLE_MS = 60_000
const PREF_KEY = 'rafta.wallpaperMotion'

const containers = new Set<HTMLElement>()
const listeners = new Set<() => void>()
let enabled = readPref()
let active = true
let lastInput = 0
let clock = 0
let last = 0
let ticker: number | undefined
let idleCheck: number | undefined
let started = false

function readPref(): boolean {
  try { return localStorage.getItem(PREF_KEY) !== 'off' } catch { return true }
}

const animationsOf = (el: HTMLElement) => (typeof el.getAnimations === 'function' ? el.getAnimations({ subtree: true }) : [])

function step() {
  const now = performance.now()
  clock += Math.min(now - last, 100) // uzun aradan sonra sıçramasın
  last = now
  for (const el of containers) {
    for (const a of animationsOf(el)) {
      if (a.playState !== 'paused') a.pause()
      a.currentTime = clock
    }
  }
}

function pauseAll() {
  for (const el of containers) for (const a of animationsOf(el)) if (a.playState !== 'paused') a.pause()
}

function sync() {
  const run = enabled && active && containers.size > 0
  if (run && ticker === undefined) {
    last = performance.now()
    step()
    ticker = window.setInterval(step, 1000 / FPS)
  } else if (!run) {
    if (ticker !== undefined) { clearInterval(ticker); ticker = undefined }
    pauseAll()
  }
}

function computeActive() {
  const next = document.visibilityState === 'visible' && document.hasFocus() && performance.now() - lastInput < IDLE_MS
  if (next === active) return
  active = next
  document.documentElement.classList.toggle('motion-idle', !active)
  if (active && idleCheck === undefined) idleCheck = window.setInterval(computeActive, 5000)
  if (!active && idleCheck !== undefined) { clearInterval(idleCheck); idleCheck = undefined }
  sync()
}

function onInput() {
  lastInput = performance.now()
  if (!active) computeActive()
}

/** Ana pencerede bir kez başlatılır */
export function startMotionWatch() {
  if (started) return
  started = true
  lastInput = performance.now()
  const opts = { passive: true, capture: true } as const
  for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart'] as const) window.addEventListener(ev, onInput, opts)
  window.addEventListener('focus', computeActive)
  window.addEventListener('blur', () => setTimeout(computeActive, 0)) // odak bir iframe'e geçtiyse pencere hâlâ odaktadır
  document.addEventListener('visibilitychange', computeActive)
  idleCheck = window.setInterval(computeActive, 5000)
  computeActive()
}

export function wallpaperMotionEnabled() { return enabled }

export function setWallpaperMotion(on: boolean) {
  enabled = on
  try { localStorage.setItem(PREF_KEY, on ? 'on' : 'off') } catch { /* gizli pencere vb. */ }
  sync()
  listeners.forEach((l) => l())
}

export function useWallpaperMotion(): boolean {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb) }, () => enabled)
}

/** Duvar kağıdı kapsayıcısının animasyonlarını bu denetleyiciye bağlar */
export function useMotionContainer<T extends HTMLElement>(key?: unknown) {
  const ref = useRef<T>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    containers.add(el)
    sync()
    if (ticker === undefined) pauseAll()
    return () => { containers.delete(el); sync() }
  }, [key])
  return ref
}
