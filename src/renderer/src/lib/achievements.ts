import { supabase } from './supabase'

export type AchievementCategory = 'milestone' | 'culture' | 'secret' | 'social'
export type AchievementTier = 'bronze' | 'silver' | 'gold' | 'legendary'

export interface Achievement {
  id: string
  category: AchievementCategory
  tier: AchievementTier
  hidden: boolean
  icon: string
  target: number
  earned_at: string | null
  /** gizli ve kazanılmamışsa null */
  progress: number | null
  rarity: number
}

export interface EarnedAchievement {
  id: string
  tier: AchievementTier
  icon: string
  category: AchievementCategory
  hidden: boolean
  earned_at: string
  rarity: number
}

export async function getAchievements(userId: string): Promise<Achievement[]> {
  const { data, error } = await supabase.rpc('achievements_for', { target_user: userId })
  if (error) throw error
  return (data ?? []) as Achievement[]
}

// Yeni kazanılan başarımlar için olay yolu (kutlama penceresi dinler)
const bus = new EventTarget()
export function onAchievementsEarned(cb: (list: EarnedAchievement[]) => void): () => void {
  const l = (e: Event) => cb((e as CustomEvent).detail)
  bus.addEventListener('earned', l)
  return () => bus.removeEventListener('earned', l)
}

let timer: ReturnType<typeof setTimeout> | undefined
let running = false

/** Sunucuda başarımları kontrol et (art arda çağrılar 1,5 saniyede birleşir) */
export function checkAchievements(): void {
  clearTimeout(timer)
  timer = setTimeout(async () => {
    if (running) return checkAchievements()
    running = true
    try {
      const { data } = await supabase.rpc('check_achievements')
      const list = (data ?? []) as EarnedAchievement[]
      if (list.length) bus.dispatchEvent(new CustomEvent('earned', { detail: list }))
    } catch { /* sessizce geç */ } finally {
      running = false
    }
  }, 1500)
}

export const TIER_STYLE: Record<AchievementTier, { ring: string; bg: string; text: string }> = {
  bronze:    { ring: 'ring-[#c8834a]', bg: 'from-[#c8834a]/35 to-[#5a2e12]/40', text: 'text-[#e0a16d]' },
  silver:    { ring: 'ring-[#c9d1dc]', bg: 'from-[#c9d1dc]/30 to-[#4b5563]/40', text: 'text-[#d8dee8]' },
  gold:      { ring: 'ring-[#f5c542]', bg: 'from-[#f5c542]/35 to-[#7a5a05]/45', text: 'text-[#f7d469]' },
  legendary: { ring: 'ring-[#c084fc]', bg: 'from-[#a855f7]/45 via-[#ec4899]/30 to-[#22c3a6]/35', text: 'text-[#d8b4fe]' }
}

/** 4.2 -> "4,2" (Türkçe) */
export function formatPct(n: number, lang: string): string {
  return n.toLocaleString(lang, { maximumFractionDigits: 1 })
}
