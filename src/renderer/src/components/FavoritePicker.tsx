import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Search } from 'lucide-react'
import Modal from './Modal'
import WorkCover from './WorkCover'
import { searchWorks } from '../lib/api'
import type { Work } from '../lib/types'

export default function FavoritePicker({ onPick, onClose }: { onPick: (w: Work) => void; onClose: () => void }) {
  const { t } = useTranslation()
  const [q, setQ] = useState('')
  const [results, setResults] = useState<Work[] | null>(null)

  useEffect(() => {
    if (q.trim().length < 2) return setResults(null)
    const timer = setTimeout(() => searchWorks(q.trim()).then(setResults).catch(() => setResults([])), 300)
    return () => clearTimeout(timer)
  }, [q])

  return (
    <Modal title={t('editProfile.pickFavorite')} onClose={onClose} wide>
      <div className="relative mb-4">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input autoFocus className="input bidi pl-9" placeholder={t('editProfile.searchCatalog')} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {results?.length === 0 && <p className="text-sm text-muted">{t('editProfile.noResults')}</p>}
      <div className="grid grid-cols-5 gap-3">
        {results?.map((w) => (
          <button key={w.id} onClick={() => onPick(w)} className="text-left transition hover:-translate-y-0.5">
            <WorkCover work={w} />
            <div className="bidi mt-1.5 line-clamp-2 text-xs font-medium">{w.title}</div>
            <div className="text-[11px] text-muted">{t(`type.${w.type}`)}{w.year ? ` · ${w.year}` : ''}</div>
          </button>
        ))}
      </div>
    </Modal>
  )
}
