import { supabase } from './supabase'

export type ThemeId = 'night' | 'library' | 'paper' | 'forest' | 'ocean' | 'rose' | 'midnight' | 'lavender' | 'sunset' | 'nord' | 'mocha' | 'mint'
export type Scale = 'sm' | 'md' | 'lg'

/** Önizleme renkleri (asıl değerler index.css içinde) */
export const THEMES: { id: ThemeId; bg: string; panel: string; accent: string; accent2: string; text: string; light?: boolean }[] = [
  { id: 'night',   bg: '#151311', panel: '#25211e', accent: '#9b87f5', accent2: '#e8a96a', text: '#f2ede6' },
  { id: 'library', bg: '#14100b', panel: '#261e16', accent: '#d4943b', accent2: '#8fb36b', text: '#f2e7d5' },
  { id: 'paper',   bg: '#f3eee4', panel: '#fffdf8', accent: '#a3354a', accent2: '#2e7d6b', text: '#2a2219', light: true },
  { id: 'forest',  bg: '#0b120e', panel: '#16241b', accent: '#4fbf7a', accent2: '#d6c25a', text: '#e4efe6' },
  { id: 'ocean',   bg: '#08111a', panel: '#132232', accent: '#3aa0ff', accent2: '#2fd3c6', text: '#e3eef8' },
  { id: 'rose',    bg: '#140b10', panel: '#261620', accent: '#f0609e', accent2: '#f5a65b', text: '#f6e6ee' },
  { id: 'midnight', bg: '#000000', panel: '#141417', accent: '#a78bfa', accent2: '#34d399', text: '#f2f2f5' },
  { id: 'lavender', bg: '#110e1a', panel: '#221c33', accent: '#b18cff', accent2: '#ff9ecd', text: '#ede8fa' },
  { id: 'sunset',   bg: '#160d0a', panel: '#2c1a13', accent: '#ff7a45', accent2: '#ffc145', text: '#fbe9dd' },
  { id: 'nord',     bg: '#242933', panel: '#3b4252', accent: '#88c0d0', accent2: '#a3be8c', text: '#eceff4' },
  { id: 'mocha',    bg: '#15110f', panel: '#29221e', accent: '#c8936b', accent2: '#9bbf9b', text: '#efe4da' },
  { id: 'mint',     bg: '#eef5f1', panel: '#fbfefc', accent: '#0f8a62', accent2: '#6b5bd6', text: '#17271f', light: true }
]

/** Sisteme uy: işletim sistemi koyu moddaysa `dark`, açıktaysa `light` teması */
export interface AutoTheme { dark: ThemeId; light: ThemeId }

const darkQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null
export const systemIsDark = (): boolean => darkQuery?.matches ?? true

export function resolveTheme(theme: ThemeId, auto: AutoTheme | null): ThemeId {
  return auto ? (systemIsDark() ? auto.dark : auto.light) : theme
}

// Son istenen ayar: sistem modu değişince yeniden uygulamak için
let current: { theme: ThemeId; scale: Scale; auto: AutoTheme | null } | null = null
darkQuery?.addEventListener('change', () => {
  if (current?.auto) applyAppearance(current.theme, current.scale, current.auto)
})

/** Temayı ve yazı boyutunu hemen uygular; açılışta yanıp sönmesin diye yerelde de saklar */
export function applyAppearance(theme: ThemeId, scale: Scale, auto: AutoTheme | null = null): void {
  current = { theme, scale, auto }
  const root = document.documentElement
  const shown = resolveTheme(theme, auto)
  root.dataset.theme = shown
  root.dataset.scale = scale
  try { localStorage.setItem('appearance', JSON.stringify({ theme: shown, scale, auto })) } catch { /* yok say */ }
}

export function loadSavedAppearance(): void {
  try {
    const saved = JSON.parse(localStorage.getItem('appearance') ?? 'null') as { theme: ThemeId; scale: Scale; auto?: AutoTheme | null } | null
    if (saved) applyAppearance(saved.theme, saved.scale, saved.auto ?? null)
  } catch { /* yok say */ }
}

/** Profildeki ayarlardan otomatik tema (kapalıysa null) */
export function autoOf(p: { ui_theme_auto?: boolean | null; ui_theme_dark?: ThemeId | null; ui_theme_light?: ThemeId | null }): AutoTheme | null {
  return p.ui_theme_auto ? { dark: p.ui_theme_dark ?? 'night', light: p.ui_theme_light ?? 'paper' } : null
}

export async function saveAppearance(userId: string, theme: ThemeId, scale: Scale): Promise<void> {
  // Elle bir tema seçmek "sisteme uy"u kapatır
  applyAppearance(theme, scale)
  const { error } = await supabase.from('profiles').update({ ui_theme: theme, ui_scale: scale, ui_theme_auto: false }).eq('id', userId)
  if (error) throw error
}

export async function saveScale(userId: string, theme: ThemeId, scale: Scale, auto: AutoTheme | null): Promise<void> {
  applyAppearance(theme, scale, auto)
  const { error } = await supabase.from('profiles').update({ ui_scale: scale }).eq('id', userId)
  if (error) throw error
}

export async function saveAutoTheme(userId: string, theme: ThemeId, scale: Scale, auto: AutoTheme | null): Promise<void> {
  applyAppearance(theme, scale, auto)
  const patch: Record<string, unknown> = { ui_theme_auto: !!auto }
  if (auto) { patch.ui_theme_dark = auto.dark; patch.ui_theme_light = auto.light }
  const { error } = await supabase.from('profiles').update(patch).eq('id', userId)
  if (error) throw error
}
