import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Ban, ChevronDown, Flag, Loader2, VolumeX } from 'lucide-react'
import Avatar from '../Avatar'
import { listBlocked, listMuted, muteUser, unblockUser, type ListedUser } from '../../lib/safety'
import { isAppAdmin } from '../../lib/library'
import { clearNowPlaying, setShareNowPlaying, shareNowPlaying } from '../../lib/music'

function Toggle({ on, onClick }: { on: boolean; onClick: () => void }) {
  return (
    <button role="switch" aria-checked={on} onClick={onClick}
      className={`relative h-6 w-11 shrink-0 rounded-full transition ${on ? 'bg-accent' : 'bg-line'}`}>
      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? 'left-[1.375rem]' : 'left-0.5'}`} />
    </button>
  )
}

/** Ayarlar: "şu an dinliyor" paylaşımı */
export function NowPlayingSection() {
  const { t } = useTranslation()
  const [on, setOn] = useState(shareNowPlaying)
  const toggle = () => {
    setShareNowPlaying(!on); setOn(!on)
    if (on) clearNowPlaying().catch(() => {})
  }
  return (
    <section className="card mb-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="font-semibold">{t('music.shareSetting')}</h2>
          <p className="mt-1 text-sm text-muted">{t('music.shareSettingHint')}</p>
        </div>
        <Toggle on={on} onClick={toggle} />
      </div>
    </section>
  )
}

/** Ayarlar: engellenenler ve sessize alınanlar */
export function PeopleSafetySection() {
  const { t } = useTranslation()
  const [open, setOpen] = useState<'blocked' | 'muted' | null>(null)
  const [blocked, setBlocked] = useState<ListedUser[] | null>(null)
  const [muted, setMuted] = useState<ListedUser[] | null>(null)
  const [admin, setAdmin] = useState(false)

  useEffect(() => {
    listBlocked().then(setBlocked).catch(() => setBlocked([]))
    listMuted().then(setMuted).catch(() => setMuted([]))
    isAppAdmin().then(setAdmin).catch(() => {})
  }, [])

  const list = (kind: 'blocked' | 'muted') => {
    const items = kind === 'blocked' ? blocked : muted
    if (items === null) return <Loader2 size={16} className="m-3 animate-spin text-muted" />
    if (!items.length) return <p className="px-3 py-3 text-sm text-muted">{kind === 'blocked' ? t('safety.noBlocked') : t('safety.noMuted')}</p>
    return items.map(({ user }) => (
      <div key={user.id} className="flex items-center gap-3 rounded-xl px-3 py-2 hover:bg-panel-2/60">
        <Avatar profile={user} size="sm" />
        <Link to={`/u/${user.username}`} className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium"><bdi>{user.display_name}</bdi></div>
          <div className="truncate text-xs text-muted">@{user.username}</div>
        </Link>
        <button className="btn btn-ghost px-3 py-1.5 text-xs" onClick={async () => {
          if (kind === 'blocked') { await unblockUser(user.id).catch(() => {}); setBlocked((b) => b?.filter((x) => x.user.id !== user.id) ?? null) }
          else { await muteUser(user.id, false).catch(() => {}); setMuted((m) => m?.filter((x) => x.user.id !== user.id) ?? null) }
        }}>{kind === 'blocked' ? t('safety.unblock') : t('safety.unmute')}</button>
      </div>
    ))
  }

  const row = (kind: 'blocked' | 'muted', icon: React.ReactNode, title: string, hint: string, count: number | undefined) => (
    <div className="border-t border-line/50 first:border-t-0">
      <button onClick={() => setOpen(open === kind ? null : kind)} className="flex w-full items-center gap-3 py-3 text-left">
        <span className="grid h-9 w-9 place-items-center rounded-full bg-panel-2 text-muted">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">{title}{count ? <span className="ml-2 text-xs text-muted">{count}</span> : null}</span>
          <span className="block text-xs text-muted">{hint}</span>
        </span>
        <ChevronDown size={16} className={`text-muted transition ${open === kind ? 'rotate-180' : ''}`} />
      </button>
      {open === kind && <div className="mb-3 flex flex-col">{list(kind)}</div>}
    </div>
  )

  return (
    <section className="card mb-6">
      <h2 className="mb-1 font-semibold">{t('safety.settingsTitle')}</h2>
      <p className="mb-2 text-sm text-muted">{t('safety.settingsHint')}</p>
      {row('blocked', <Ban size={16} />, t('safety.blockedList'), t('safety.blockedListHint'), blocked?.length)}
      {row('muted', <VolumeX size={16} />, t('safety.mutedList'), t('safety.mutedListHint'), muted?.length)}
      {admin && (
        <Link to="/admin/reports" className="mt-2 flex items-center gap-3 border-t border-line/50 pt-3 text-sm text-accent hover:underline">
          <span className="grid h-9 w-9 place-items-center rounded-full bg-accent/12"><Flag size={16} /></span>{t('safety.admin.title')}
        </Link>
      )}
    </section>
  )
}
