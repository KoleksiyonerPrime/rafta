import { useState } from 'react'
import { BookOpen, Clapperboard, Tv } from 'lucide-react'
import type { WorkType } from '../lib/types'
import { coverVisible, useCoverPrefs } from '../lib/coverPrefs'

const icons = { book: BookOpen, movie: Clapperboard, series: Tv }

/** Kapak resmi; yoksa (veya yüklenemezse) türüne göre ikonlu, başlıklı bir yer tutucu */
export default function WorkCover({ work, className = '', small = false }: {
  work: { type: WorkType; title: string; cover_url?: string | null; cover_by?: string | null }
  className?: string
  small?: boolean
}) {
  const [broken, setBroken] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const prefs = useCoverPrefs()
  if (coverVisible(prefs, work.cover_url, work.cover_by) && !broken) {
    return (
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
  const Icon = icons[work.type]
  return (
    <div className={`flex aspect-[2/3] w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-panel-2 to-line text-center ${small ? 'rounded-md p-1' : 'rounded-xl p-3'} ${className}`}>
      <Icon size={small ? 14 : 22} className="text-muted" />
      {!small && <span className="bidi line-clamp-3 text-xs font-medium">{work.title}</span>}
    </div>
  )
}
