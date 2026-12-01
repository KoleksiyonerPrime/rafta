import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Coins } from 'lucide-react'
import { onPointsEarned } from '../lib/points'

/** İnceleme puanı kazanılınca sağ altta kısa kutlama */
export default function PointsToast() {
  const { t } = useTranslation()
  const [amount, setAmount] = useState<number | null>(null)
  useEffect(() => onPointsEarned((n) => setAmount(n)), [])
  useEffect(() => {
    if (amount === null) return
    const timer = setTimeout(() => setAmount(null), 5000)
    return () => clearTimeout(timer)
  }, [amount])
  if (amount === null) return null
  return (
    <div className="achievement-pop fixed left-1/2 top-6 z-[60] flex items-center gap-3 rounded-2xl border border-amber-400/50 bg-panel px-5 py-3 shadow-2xl">
      <span className="grid h-10 w-10 place-items-center rounded-full bg-amber-400/20 text-amber-300"><Coins size={20} /></span>
      <div>
        <div className="font-semibold text-amber-200">{t('points.earned', { count: amount })}</div>
        <div className="text-xs text-muted">{t('points.earnedHint')}</div>
      </div>
    </div>
  )
}
