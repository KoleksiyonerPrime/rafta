import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Sparkles } from 'lucide-react'
import WorkCover from './WorkCover'
import { useLibraryActions } from './LibraryActions'
import { similarWorks, type SimilarWork } from '../lib/recommend'

/** Eser penceresinin altında: bunu sevenler şunları da sevdi */
export default function SimilarWorks({ workId }: { workId: string }) {
  const { t } = useTranslation()
  const { openWork } = useLibraryActions()
  const [items, setItems] = useState<SimilarWork[]>([])

  useEffect(() => {
    let alive = true
    similarWorks(workId, 10).then((r) => { if (alive) setItems(r) }).catch(() => {})
    return () => { alive = false }
  }, [workId])

  if (items.length === 0) return null
  return (
    <div className="mt-6 border-t border-line pt-4">
      <h4 className="mb-3 flex items-center gap-1.5 text-sm font-semibold"><Sparkles size={14} className="text-accent" />{t('recommend.alsoLiked')}</h4>
      <div className="flex gap-3 overflow-x-auto pb-2">
        {items.map((w) => (
          <button key={w.id} onClick={() => openWork(w)} className="group w-24 shrink-0 text-left" title={w.title}>
            <div className="relative transition group-hover:-translate-y-0.5">
              <WorkCover work={w} small className="shadow-md shadow-black/40" />
              {w.in_library && <span className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-accent text-white"><Check size={12} /></span>}
            </div>
            <div className="bidi mt-1 truncate text-[11px] font-medium">{w.title}</div>
            <div className="truncate text-[10px] text-muted">{t('recommend.fans', { count: w.fans })}</div>
          </button>
        ))}
      </div>
    </div>
  )
}
