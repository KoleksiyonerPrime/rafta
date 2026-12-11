import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Check, UserPlus } from 'lucide-react'
import Avatar from './Avatar'
import { follow } from '../lib/api'
import { emitFeedChanged } from '../lib/events'
import { suggestUsers, type Suggestion } from '../lib/feed'

export default function WhoToFollow({ bare = false }: { bare?: boolean } = {}) {
  const { t } = useTranslation()
  const [items, setItems] = useState<Suggestion[] | null>(null)
  const [followed, setFollowed] = useState<Set<string>>(new Set())

  useEffect(() => { suggestUsers(bare ? 6 : 5).then(setItems).catch(() => setItems([])) }, [])

  async function doFollow(id: string) {
    setFollowed((s) => new Set(s).add(id))
    await follow(id).catch(() => setFollowed((s) => { const n = new Set(s); n.delete(id); return n }))
    emitFeedChanged()
  }

  const reason = (s: Suggestion) => {
    if (s.shared > 0) {
      const titles = s.shared_titles.slice(0, 2).join(', ')
      return s.shared > 2 ? t('suggest.sharedMore', { titles, count: s.shared - 2 }) : t('suggest.shared', { titles })
    }
    return t('suggest.followers', { count: s.followers })
  }

  return (
    <div className={bare ? '' : 'card'}>
      {!bare && <h3 className="mb-3 font-semibold">{t('suggest.title')}</h3>}
      {items === null ? (
        <div className="flex flex-col gap-3">{[0, 1, 2].map((i) => <div key={i} className="h-10 animate-pulse rounded-lg bg-panel-2" />)}</div>
      ) : items.length === 0 ? (
        <p className="text-sm text-muted">{t(bare ? 'welcome.noPeople' : 'suggest.none')}</p>
      ) : (
        <div className="flex flex-col gap-3.5">
          {items.map((s) => (
            <div key={s.profile.id} className="flex items-center gap-3">
              <Link to={`/u/${s.profile.username}`}><Avatar profile={s.profile} size="sm" className="!h-10 !w-10" /></Link>
              <div className="min-w-0 flex-1">
                <Link to={`/u/${s.profile.username}`} className="block truncate text-sm font-medium hover:underline"><bdi>{s.profile.display_name}</bdi></Link>
                <div className="truncate text-xs text-muted" title={reason(s)}>{reason(s)}</div>
              </div>
              <button onClick={() => doFollow(s.profile.id)} disabled={followed.has(s.profile.id)}
                className={`grid h-8 w-8 shrink-0 place-items-center rounded-full transition ${followed.has(s.profile.id) ? 'bg-accent-2/20 text-accent-2' : 'bg-accent text-white hover:brightness-110'}`}
                title={t('profile.follow')}>
                {followed.has(s.profile.id) ? <Check size={15} /> : <UserPlus size={15} />}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
