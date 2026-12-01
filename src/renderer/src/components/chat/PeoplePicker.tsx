import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Search } from 'lucide-react'
import Avatar from '../Avatar'
import { useAuth } from '../../lib/auth'
import { searchUsers, type MiniProfile } from '../../lib/feed'

/** Kişi arama listesi; tekli (onPick) veya çoklu seçim (selected/onToggle) */
export default function PeoplePicker({ onPick, selected, onToggle, exclude = [] }: {
  onPick?: (p: MiniProfile) => void
  selected?: MiniProfile[]
  onToggle?: (p: MiniProfile) => void
  exclude?: string[]
}) {
  const { t } = useTranslation()
  const { profile } = useAuth()
  const [q, setQ] = useState('')
  const [results, setResults] = useState<MiniProfile[]>([])

  useEffect(() => {
    const term = q.trim().replace(/^@/, '')
    if (!term) { setResults([]); return }
    const timer = setTimeout(() => searchUsers(term).then(setResults).catch(() => setResults([])), 200)
    return () => clearTimeout(timer)
  }, [q])

  const visible = results.filter((p) => p.id !== profile?.id && !exclude.includes(p.id))
  return (
    <div>
      <div className="relative mb-2">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input autoFocus className="input pl-9" placeholder={t('chat.searchPeople')} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {selected && selected.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {selected.map((p) => (
            <button key={p.id} onClick={() => onToggle?.(p)} className="flex items-center gap-1.5 rounded-full bg-accent/15 py-0.5 pl-0.5 pr-2.5 text-xs">
              <Avatar profile={p} size="sm" className="!h-5 !w-5 !text-[9px]" /><bdi>{p.display_name}</bdi> ×
            </button>
          ))}
        </div>
      )}
      <div className="max-h-72 overflow-y-auto">
        {visible.map((p) => {
          const on = selected?.some((s) => s.id === p.id)
          return (
            <button key={p.id} onClick={() => (onToggle ? onToggle(p) : onPick?.(p))}
              className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-panel-2">
              <Avatar profile={p} size="sm" className="!h-9 !w-9" />
              <div className="min-w-0 flex-1 text-sm">
                <div className="truncate font-medium"><bdi>{p.display_name}</bdi></div>
                <div className="truncate text-xs text-muted">@{p.username}</div>
              </div>
              {onToggle && (
                <span className={`grid h-5 w-5 place-items-center rounded-full border ${on ? 'border-accent bg-accent text-white' : 'border-line'}`}>{on && <Check size={12} />}</span>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}
