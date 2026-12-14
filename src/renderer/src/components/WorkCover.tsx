import { useState, type ReactElement } from 'react'
import { useTranslation } from 'react-i18next'
import { BookOpen, Clapperboard, Gamepad2, Tv } from 'lucide-react'
import type { WorkType } from '../lib/types'
import { coverVisible, useCoverPrefs } from '../lib/coverPrefs'
import { FAMILY_BADGE, platformFamily, platformLabel } from '../lib/games'

const icons = { book: BookOpen, movie: Clapperboard, series: Tv, game: Gamepad2 }

/** Kapak resmi; yoksa (veya yüklenemezse) türüne göre ikonlu, başlıklı bir yer tutucu.
 *  platform verilirse (oyunlarda oynadığım platform) sol altta küçük bir rozet çıkar. */
export default function WorkCover({ work, className = '', small = false, platform }: {
  work: { type: WorkType; title: string; cover_url?: string | null; cover_by?: string | null }
  className?: string
  small?: boolean
  platform?: string | null
}) {
  const [broken, setBroken] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const prefs = useCoverPrefs()
  const badge = platform && work.type === 'game' && !small ? <PlatformBadge code={platform} className="absolute bottom-1.5 left-1.5" /> : null
  const wrap = (el: ReactElement) => (badge ? <div className="relative">{el}{badge}</div> : el)
  if (coverVisible(prefs, work.cover_url, work.cover_by) && !broken) {
    return wrap(
      <img
        src={work.cover_url!}
        alt={work.title}
        loading="lazy"
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => setBroken(true)}
        className={`img-fade ${loaded ? 'is-loaded' : ''} aspect-[2/3] w-full rounded-xl bg-panel-2 object-cover ${small ? 'rounded-md' : ''} ${className}`}
      />
    )
  }
  // Bilinmeyen tür (ileride eklenecek türler) uygulamayı düşürmesin
  const Icon = icons[work.type] ?? BookOpen
  return wrap(
    <div className={`flex aspect-[2/3] w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-panel-2 to-line text-center ${small ? 'rounded-md p-1' : 'rounded-xl p-3'} ${className}`}>
      <Icon size={small ? 14 : 22} className="text-muted" />
      {!small && <span className="bidi line-clamp-3 text-xs font-medium">{work.title}</span>}
    </div>
  )
}

/** Oyun platformu rozeti (PS5, Switch, PC...) */
export function PlatformBadge({ code, className = '' }: { code: string; className?: string }) {
  const { t } = useTranslation()
  return (
    <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold leading-none shadow-sm shadow-black/40 ${FAMILY_BADGE[platformFamily(code)]} ${className}`}>
      {platformLabel(code, t)}
    </span>
  )
}
