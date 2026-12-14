import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { supabase } from './supabase'
import { onLibraryChanged } from './events'
import type { LibraryItem } from './types'

/**
 * Discord durumu: o an okuduğun/izlediğin eser Discord profilinde görünür.
 * Varsayılan kapalı; ayar bu bilgisayarda saklanır.
 */
const KEY = 'discordPresence'
const bus = new EventTarget()
const sessionStart = Date.now()

export function isDiscordEnabled(): boolean {
  try { return localStorage.getItem(KEY) === '1' } catch { return false }
}

export function setDiscordEnabled(on: boolean): void {
  try { localStorage.setItem(KEY, on ? '1' : '0') } catch { /* yok say */ }
  bus.dispatchEvent(new Event('change'))
}

export async function discordAvailable(): Promise<boolean> {
  return (await window.desktop?.discordAvailable?.()) ?? false
}

async function currentItem(userId: string): Promise<LibraryItem | null> {
  const { data, error } = await supabase
    .from('library_entries')
    .select('*, work:works(*)')
    .eq('user_id', userId)
    .eq('status', 'in_progress')
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return data as LibraryItem | null
}

/** Uygulama kabuğunda bir kez çalışır: ayar ve kütüphane değiştikçe durumu günceller */
export function useDiscordPresence(userId: string | undefined): void {
  const { t, i18n } = useTranslation()

  useEffect(() => {
    const desktop = window.desktop
    if (!userId || !desktop?.setDiscordPresence) return
    let alive = true

    async function sync() {
      if (!isDiscordEnabled()) { desktop!.discordOff?.(); return }
      try {
        const item = await currentItem(userId!)
        if (!alive) return
        if (!item) { await desktop!.setDiscordPresence!(null); return }
        const w = item.work
        const total = w.type === 'book' ? w.page_count : w.type === 'series' ? w.episode_count : null
        const progress = item.progress
          ? w.type === 'game' ? t('discord.hour', { n: item.progress })
            : t(w.type === 'book' ? 'discord.page' : 'discord.episode', { n: item.progress, total: total ?? '?' })
          : null
        await desktop!.setDiscordPresence!({
          details: t(`discord.doing.${w.type}`, { title: w.title }),
          state: [w.creators[0], progress].filter(Boolean).join(' · ') || undefined,
          largeImage: w.cover_url ?? undefined,
          largeText: w.title,
          smallText: 'Rafta',
          startedAt: sessionStart
        })
      } catch { /* çevrimdışı vb. */ }
    }

    sync()
    const offLib = onLibraryChanged(sync)
    bus.addEventListener('change', sync)
    return () => {
      alive = false
      offLib()
      bus.removeEventListener('change', sync)
    }
  }, [userId, t, i18n.language])
}
