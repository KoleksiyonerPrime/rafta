import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Sparkles, Users } from 'lucide-react'
import { useLibraryActions } from '../components/LibraryActions'
import SearchPanel from '../components/SearchPanel'
import WorkCover from '../components/WorkCover'
import Avatar from '../components/Avatar'
import { onLibraryChanged } from '../lib/events'
import { recentWorks } from '../lib/library'
import { friendsNow, recommendForMe, type FriendNow, type Recommendation } from '../lib/recommend'
import { WORK_TYPES, type Work, type WorkType } from '../lib/types'

export default function DiscoverPage() {
  const { t } = useTranslation()
  const { openWork, openManual, myEntries } = useLibraryActions()
  const [recent, setRecent] = useState<Work[]>([])
  const [recs, setRecs] = useState<Recommendation[]>([])
  const [kind, setKind] = useState<WorkType | null>(null)
  const [friends, setFriends] = useState<FriendNow[]>([])

  useEffect(() => {
    const load = () => {
      recentWorks(24).then(setRecent).catch(() => {})
      friendsNow(16).then(setFriends).catch(() => {})
    }
    load()
    return onLibraryChanged(load)
  }, [])

  useEffect(() => {
    const load = () => recommendForMe(kind ?? undefined, 18).then(setRecs).catch(() => {})
    load()
    return onLibraryChanged(load)
  }, [kind])

  return (
    <div className="mx-auto max-w-6xl p-8">
      <h1 className="mb-6 text-3xl font-semibold tracking-tight">{t('discover.title')}</h1>
      <div className="card mb-10 flex h-[46vh] flex-col overflow-hidden p-0">
        <SearchPanel myEntries={myEntries} onPick={openWork} onManual={openManual} autoFocus={false} />
      </div>

      {friends.length > 0 && (
        <section className="mb-10">
          <h2 className="mb-4 flex items-center gap-2 font-semibold"><Users size={16} className="text-accent-2" />{t('recommend.friendsNow')}</h2>
          <div className="flex gap-4 overflow-x-auto pb-2">
            {friends.map((f) => (
              <div key={`${f.user.id}-${f.work.id}`} className="w-32 shrink-0">
                <button onClick={() => openWork(f.work)} className="group relative block w-full text-left">
                  <div className="transition group-hover:-translate-y-1"><WorkCover work={f.work} className="shadow-lg shadow-black/40" /></div>
                </button>
                <Link to={`/u/${f.user.username}`} className="mt-2 flex items-center gap-1.5 hover:underline">
                  <Avatar profile={f.user} size="sm" className="!h-6 !w-6 !text-[10px]" />
                  <span className="truncate text-xs text-muted">{f.user.display_name ?? f.user.username}</span>
                </Link>
                <div className="bidi mt-1 truncate text-xs font-medium">{f.work.title}</div>
                <div className="truncate text-[11px] text-muted">
                  {t(`recommend.doing.${f.work.type}`)}
                  {f.progress ? ` · ${t(f.work.type === 'book' ? 'recommend.page' : f.work.type === 'game' ? 'recommend.hour' : 'recommend.episode', { n: f.progress })}` : ''}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="mb-10">
        <div className="mb-4 flex items-center justify-between gap-4">
          <h2 className="flex items-center gap-2 font-semibold"><Sparkles size={16} className="text-accent" />{t('recommend.forYou')}</h2>
          <div className="flex gap-1 rounded-xl bg-panel p-1 text-xs">
            {[null, ...WORK_TYPES].map((k) => (
              <button key={k ?? 'all'} onClick={() => setKind(k)}
                className={`rounded-lg px-3 py-1.5 transition ${kind === k ? 'bg-panel-2 text-text' : 'text-muted hover:text-text'}`}>
                {k ? t(`type.${k}`) : t('recommend.all')}
              </button>
            ))}
          </div>
        </div>
        {recs.length === 0 ? (
          <p className="card py-8 text-center text-sm text-muted">{t('recommend.empty')}</p>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-x-4 gap-y-5">
            {recs.map((w) => (
              <button key={w.id} onClick={() => openWork(w)} className="group text-left">
                <div className="transition group-hover:-translate-y-1"><WorkCover work={w} className="shadow-lg shadow-black/40" /></div>
                <div className="bidi mt-1.5 truncate text-xs font-medium">{w.title}</div>
                <div className="truncate text-[11px] text-muted">
                  {w.reason === 'similar' ? t('recommend.becauseSimilar', { count: w.fans }) : t('recommend.popular', { count: w.fans })}
                </div>
              </button>
            ))}
          </div>
        )}
        {recs.length > 0 && recs.every((r) => r.reason === 'popular') && (
          <p className="mt-3 text-xs text-muted">{t('recommend.rateMore')}</p>
        )}
      </section>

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
