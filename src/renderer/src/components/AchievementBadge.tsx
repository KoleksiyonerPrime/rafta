import { Lock } from 'lucide-react'
import { TIER_STYLE, type AchievementTier } from '../lib/achievements'

/** Nadirlik renginde çerçeveli başarım rozeti; kilitliyse gri, gizliyse "?" */
export default function AchievementBadge({ icon, tier, earned, hidden = false, size = 'md' }: {
  icon: string
  tier: AchievementTier
  earned: boolean
  hidden?: boolean
  size?: 'sm' | 'md' | 'lg'
}) {
  const dim = size === 'lg' ? 'h-24 w-24 text-5xl rounded-3xl' : size === 'sm' ? 'h-11 w-11 text-xl rounded-xl' : 'h-14 w-14 text-2xl rounded-2xl'
  const style = TIER_STYLE[tier]
  if (!earned) {
    return (
      <div className={`${dim} relative grid shrink-0 place-items-center border border-line bg-panel-2 text-muted/60`}>
        {hidden ? <span className="font-semibold">?</span> : <span className="opacity-30 grayscale">{icon}</span>}
        {!hidden && <Lock size={size === 'sm' ? 10 : 12} className="absolute bottom-1 right-1 text-muted" />}
      </div>
    )
  }
  return (
    <div className={`${dim} relative grid shrink-0 place-items-center overflow-hidden bg-gradient-to-br ring-2 ${style.ring} ${style.bg} ${tier === 'legendary' ? 'achievement-shine' : ''}`}>
      <span className="drop-shadow-[0_2px_6px_rgba(0,0,0,0.5)]">{icon}</span>
    </div>
  )
}
