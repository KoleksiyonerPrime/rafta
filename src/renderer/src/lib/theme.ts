import { supabase } from './supabase'

export type ThemeId = 'night' | 'library' | 'paper' | 'forest' | 'ocean' | 'rose'
export type Scale = 'sm' | 'md' | 'lg'

/** Önizleme renkleri (asıl değerler index.css içinde) */
export const THEMES: { id: ThemeId; bg: string; panel: string; accent: string; accent2: string; text: string; light?: boolean }[] = [
  { id: 'night',   bg: '#0b0d12', panel: '#191d26', accent: '#7c6cff', accent2: '#22c3a6', text: '#e8eaf0' },
  { id: 'library', bg: '#14100b', panel: '#261e16', accent: '#d4943b', accent2: '#8fb36b', text: '#f2e7d5' },
  { id: 'paper',   bg: '#f3eee4', panel: '#fffdf8', accent: '#a3354a', accent2: '#2e7d6b', text: '#2a2219', light: true },
  { id: 'forest',  bg: '#0b120e', panel: '#16241b', accent: '#4fbf7a', accent2: '#d6c25a', text: '#e4efe6' },
  { id: 'ocean',   bg: '#08111a', panel: '#132232', accent: '#3aa0ff', accent2: '#2fd3c6', text: '#e3eef8' },
  { id: 'rose',    bg: '#140b10', panel: '#261620', accent: '#f0609e', accent2: '#f5a65b', text: '#f6e6ee' }
]

/** Temayı ve yazı boyutunu hemen uygular; açılışta yanıp sönmesin diye yerelde de saklar */
export function applyAppearance(theme: ThemeId, scale: Scale): void {
  const root = document.documentElement
  root.dataset.theme = theme
  root.dataset.scale = scale
  try { localStorage.setItem('appearance', JSON.stringify({ theme, scale })) } catch { /* yok say */ }
}

export function loadSavedAppearance(): void {
  try {
    const saved = JSON.parse(localStorage.getItem('appearance') ?? 'null') as { theme: ThemeId; scale: Scale } | null
    if (saved) applyAppearance(saved.theme, saved.scale)
  } catch { /* yok say */ }
}

export async function saveAppearance(userId: string, theme: ThemeId, scale: Scale): Promise<void> {
  applyAppearance(theme, scale)
  const { error } = await supabase.from('profiles').update({ ui_theme: theme, ui_scale: scale }).eq('id', userId)
  if (error) throw error
}
