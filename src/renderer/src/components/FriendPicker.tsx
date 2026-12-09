import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Search } from 'lucide-react'
import Avatar from './Avatar'
import { getMutualFriends } from '../lib/api'
import type { Profile } from '../lib/types'

export type Friend = Pick<Profile, 'id' | 'username' | 'display_name' | 'avatar_url'>

/** Karşılıklı takipleştiğin kişilerden seçim (çoklu ya da tek) */
export default function FriendPicker({ selected, onChange, exclude = [], max, single = false }: {
  selected: string[]
  onChange: (ids: string[], picked?: Friend) => void
  exclude?: string[]
  max?: number
  single?: boolean
}) {
  const { t } = useTranslation()
  const [friends, setFriends] = useState<Friend[] | null>(null)
  const [q, setQ] = useState('')

  useEffect(() => { getMutualFriends().then(setFriends).catch(() => setFriends([])) }, [])

  const list = useMemo(() => {
    const s = q.trim().toLocaleLowerCase()
    return (friends ?? []).filter((f) => !exclude.includes(f.id)
      && (!s || f.username.toLocaleLowerCase().includes(s) || (f.display_name ?? '').toLocaleLowerCase().includes(s)))
  }, [friends, q, exclude])

  function toggle(f: Friend) {
    if (single) return onChange(selected[0] === f.id ? [] : [f.id], f)
    if (selected.includes(f.id)) return onChange(selected.filter((x) => x !== f.id))
    if (max && selected.length >= max) return
    onChange([...selected, f.id])
  }

  if (friends === null) return <div className="h-24 animate-pulse rounded-xl bg-panel-2" />
  if (friends.length === 0) return <p className="rounded-xl bg-panel-2/60 p-3 text-sm text-muted">{t('friends.none')}</p>

  return (
    <div>
      {friends.length > 6 && (
        <label className="mb-2 flex items-center gap-2 rounded-xl border border-line bg-panel-2/60 px-3 py-1.5">
          <Search size={14} className="text-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('friends.search')} className="flex-1 bg-transparent text-sm outline-none" />
        </label>
      )}
      <div className="flex max-h-56 flex-col gap-0.5 overflow-y-auto">
        {list.map((f) => {
          const on = selected.includes(f.id)
          return (
            <button key={f.id} type="button" onClick={() => toggle(f)}
              className={`flex items-center gap-2.5 rounded-xl px-2 py-1.5 text-left text-sm transition ${on ? 'bg-accent/12' : 'hover:bg-panel-2'}`}>
              <Avatar profile={f} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="bidi block truncate font-medium">{f.display_name ?? f.username}</span>
                <span className="block truncate text-xs text-muted">@{f.username}</span>
              </span>
              <span className={`grid h-5 w-5 place-items-center rounded-full border ${on ? 'border-accent bg-accent text-white' : 'border-line'}`}>{on && <Check size={12} />}</span>
            </button>
          )
        })}
        {list.length === 0 && <p className="p-2 text-sm text-muted">{t('friends.noMatch')}</p>}
      </div>
      {max && !single && <p className="mt-1.5 text-xs text-muted">{t('friends.count', { n: selected.length, max })}</p>}
    </div>
  )
}
