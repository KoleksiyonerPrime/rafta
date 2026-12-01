import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Share2, X } from 'lucide-react'
import AchievementBadge from './AchievementBadge'
import { TIER_STYLE, checkAchievements, formatPct, onAchievementsEarned, type EarnedAchievement } from '../lib/achievements'
import { createPost } from '../lib/feed'
import { onFeedChanged, onLibraryChanged } from '../lib/events'

const COLORS = ['#7c6cff', '#22c3a6', '#f5c542', '#f43f5e', '#38bdf8', '#c084fc']

/** Yeni başarım kazanılınca ekranın üstünde kutlama kartı + paylaşım düğmesi */
export default function AchievementCelebration() {
  const { t, i18n } = useTranslation()
  const [queue, setQueue] = useState<EarnedAchievement[]>([])
  const [shared, setShared] = useState(false)
  const current = queue[0]

  useEffect(() => onAchievementsEarned((list) => setQueue((q) => [...q, ...list])), [])

  // Ne zaman kontrol edilsin: açılışta, kütüphane/akış değişince ve pencereye dönünce
  useEffect(() => {
    checkAchievements()
    const offs = [onLibraryChanged(checkAchievements), onFeedChanged(checkAchievements)]
    window.addEventListener('focus', checkAchievements)
    return () => { offs.forEach((o) => o()); window.removeEventListener('focus', checkAchievements) }
  }, [])

  // Her kart 7 saniye sonra kendiliğinden kapanır
  useEffect(() => {
    if (!current) return
    setShared(false)
    const timer = setTimeout(() => setQueue((q) => q.slice(1)), 7000)
    return () => clearTimeout(timer)
  }, [current])

  if (!current) return null
  const style = TIER_STYLE[current.tier]

  return (
    <div key={current.id} className="achievement-pop fixed left-1/2 top-6 z-[60] w-[420px] max-w-[90vw]">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-0 overflow-visible">
        {Array.from({ length: 22 }).map((_, i) => (
          <span key={i} className="confetti" style={{ left: `${(i * 37) % 100}%`, background: COLORS[i % COLORS.length], animationDelay: `${(i % 6) * 0.08}s` }} />
        ))}
      </div>
      <div className={`relative flex items-center gap-4 overflow-hidden rounded-2xl border border-line bg-panel p-4 shadow-2xl ring-1 ${style.ring}`}>
        <div className={`absolute inset-0 bg-gradient-to-r opacity-30 ${style.bg}`} />
        <AchievementBadge icon={current.icon} tier={current.tier} earned size="md" />
        <div className="relative min-w-0 flex-1">
          <div className={`text-[11px] font-semibold uppercase tracking-wider ${style.text}`}>{t('achievements.unlocked')} · {t(`achievements.tiers.${current.tier}`)}</div>
          <div className="truncate text-lg font-semibold">{t(`achievements.items.${current.id}.name`)}</div>
          <div className="line-clamp-2 text-xs text-muted">{t(`achievements.items.${current.id}.desc`)}</div>
          <div className="mt-0.5 text-[11px] text-muted/80">{t('achievements.rarity', { pct: formatPct(current.rarity, i18n.language) })}</div>
        </div>
        <div className="relative flex flex-col items-end gap-2">
          <button onClick={() => setQueue((q) => q.slice(1))} className="text-muted hover:text-text"><X size={16} /></button>
          <button disabled={shared} onClick={() => createPost({ achievement_id: current.id }).then(() => setShared(true)).catch(() => {})}
            className="btn btn-primary px-2.5 py-1 text-xs">
            <Share2 size={12} />{shared ? t('achievements.shared') : t('achievements.share')}
          </button>
        </div>
      </div>
    </div>
  )
}
