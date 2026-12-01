import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLibraryActions } from '../components/LibraryActions'
import SearchPanel from '../components/SearchPanel'
import WorkCover from '../components/WorkCover'
import { onLibraryChanged } from '../lib/events'
import { recentWorks } from '../lib/library'
import type { Work } from '../lib/types'

export default function DiscoverPage() {
  const { t } = useTranslation()
  const { openWork, openManual, myEntries } = useLibraryActions()
  const [recent, setRecent] = useState<Work[]>([])

  useEffect(() => {
    const load = () => recentWorks(24).then(setRecent).catch(() => {})
    load()
    return onLibraryChanged(load)
  }, [])

  return (
    <div className="mx-auto max-w-6xl p-8">
      <h1 className="mb-6 text-3xl font-semibold tracking-tight">{t('discover.title')}</h1>
      <div className="card mb-10 flex h-[46vh] flex-col overflow-hidden p-0">
        <SearchPanel myEntries={myEntries} onPick={openWork} onManual={openManual} autoFocus={false} />
      </div>
      {recent.length > 0 && (
        <>
          <h2 className="mb-4 font-semibold">{t('discover.recent')}</h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-x-4 gap-y-5">
            {recent.map((w) => (
              <button key={w.id} onClick={() => openWork(w)} className="group text-left">
                <div className="transition group-hover:-translate-y-1"><WorkCover work={w} className="shadow-lg shadow-black/40" /></div>
                <div className="bidi mt-1.5 truncate text-xs font-medium">{w.title}</div>
                <div className="truncate text-[11px] text-muted">{t(`type.${w.type}`)}{w.year ? ` · ${w.year}` : ''}</div>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
