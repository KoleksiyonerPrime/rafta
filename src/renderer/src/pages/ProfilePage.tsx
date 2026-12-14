import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Ban, CalendarDays, Lock, MessageCircle, Pencil, Sparkles, Star, Trophy } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { follow, getFavorites, getGoals, getProfileByUsername, getStats, unfollow } from '../lib/api'
import { WORK_TYPES, type Favorite, type LibraryItem, type Profile, type ProfileStats, type YearlyGoal } from '../lib/types'
import Avatar from '../components/Avatar'
import WorkCover from '../components/WorkCover'
import EditProfileModal from '../components/EditProfileModal'
import FollowRequests from '../components/FollowRequests'
import LibraryBrowser from '../components/LibraryBrowser'
import StatusList from '../components/StatusList'
import { ListChips } from '../components/ListNav'
import { useLibraryActions } from '../components/LibraryActions'
import { getLibrary } from '../lib/library'
import { listDef, type ListKey } from '../lib/lists'
import PostList from '../components/PostList'
import UserWritings from '../components/writing/UserWritings'
import StatsPanel from '../components/StatsPanel'
import AchievementsPanel from '../components/AchievementsPanel'
import { useWallpaperOverride } from '../components/WallpaperContext'
import { languageName } from '../lib/languages'
import { startDirect } from '../lib/chat'
import YearReviewStory from '../components/YearReview'
import { seasonalReviewYear } from '../lib/yearReview'
import UserMenu from '../components/safety/UserMenu'
import NowPlayingCard from '../components/music/NowPlayingCard'
import { unblockUser } from '../lib/safety'
import ShareLinkButton from '../components/ShareLinkButton'
import { webProfileUrl } from '../lib/share'

export default function ProfilePage() {
  const { t, i18n } = useTranslation()
  const { username } = useParams()
  const navigate = useNavigate()
  const { profile: me, refreshProfile } = useAuth()
  const isMe = !username || username.toLowerCase() === me?.username.toLowerCase()

  const [profile, setProfile] = useState<Profile | null | undefined>(undefined)
  const [stats, setStats] = useState<ProfileStats | null>(null)
  const [favorites, setFavorites] = useState<Favorite[]>([])
  const [goals, setGoals] = useState<YearlyGoal[]>([])
  const [editing, setEditing] = useState(false)
  const [followBusy, setFollowBusy] = useState(false)
  const [tab, setTab] = useState<'library' | 'games' | 'stats' | 'posts' | 'quotes' | 'writings'>('library')
  const year = new Date().getFullYear()
  const reviewYear = seasonalReviewYear() ?? year
  const [reviewOpen, setReviewOpen] = useState(false)

  const load = useCallback(async () => {
    const p = isMe ? me : await getProfileByUsername(username!)
    setProfile(p)
    if (!p) return
    const s = await getStats(p.id)
    setStats(s)
    if (s.can_view) {
      const [f, g] = await Promise.all([getFavorites(p.id), getGoals(p.id, year)])
      setFavorites(f); setGoals(g)
    } else {
      setFavorites([]); setGoals([])
    }
  }, [isMe, me, username, year])

  useEffect(() => { load().catch(() => setProfile(null)) }, [load])
  useWallpaperOverride(profile ? profile.profile_wallpaper ?? null : undefined)

  async function toggleFollow() {
    if (!profile || !stats) return
    setFollowBusy(true)
    try {
      if (stats.follow_status) await unfollow(profile.id)
      else await follow(profile.id)
      await load()
    } finally {
      setFollowBusy(false)
    }
  }

  if (profile === undefined) return <div className="p-10 text-muted">{t('common.loading')}</div>
  if (profile === null) return <div className="p-10 text-xl">{t('profile.notFound')}</div>

  const joined = new Date(profile.created_at).toLocaleDateString(i18n.language, { month: 'long', year: 'numeric' })

  return (
    <div className="mx-auto max-w-5xl pb-16">
      {/* Kapak */}
      <div className={`relative h-56 overflow-hidden ${profile.profile_wallpaper && !profile.cover_url ? '' : 'bg-gradient-to-r from-accent/40 via-panel-2 to-accent-2/30'}`}>
        {profile.cover_url && <img src={profile.cover_url} className="h-full w-full object-cover" />}
        <div className="absolute inset-0 bg-gradient-to-t from-bg/80 to-transparent" />
      </div>

      {/* Başlık */}
      <div className="relative -mt-16 flex items-end gap-5 px-8">
        <Avatar profile={profile} size="lg" className="ring-4 ring-bg" />
        <div className="min-w-0 flex-1 pb-2">
          <h1 className="bidi flex items-center gap-2 truncate text-2xl font-semibold">
            {profile.display_name}
            {profile.is_private && <Lock size={16} className="text-muted" />}
          </h1>
          <div className="text-sm text-muted">@{profile.username}</div>
        </div>
        <div className="flex gap-2 pb-2">
          {isMe ? (
            <>
              <ShareLinkButton url={webProfileUrl(profile.username)} />
              <button className="btn btn-ghost" onClick={() => setEditing(true)}><Pencil size={15} />{t('profile.edit')}</button>
            </>
          ) : (
            <>
              {stats && !stats.i_blocked && !stats.blocked_me && (
                <>
                  <button className="btn btn-ghost" onClick={() => startDirect(profile.id).then((id) => navigate(`/chat/${id}`))}><MessageCircle size={15} />{t('profile.message')}</button>
                  <FollowButton status={stats?.follow_status ?? null} busy={followBusy} onClick={toggleFollow} />
                </>
              )}
              {stats && <UserMenu userId={profile.id} name={profile.display_name || profile.username} blocked={!!stats.i_blocked} muted={!!stats.muted} onChange={load} />}
            </>
          )}
        </div>
      </div>

      <div className="mt-4 px-8">
        {profile.bio && <p className="bidi mb-3 max-w-2xl whitespace-pre-line text-sm">{profile.bio}</p>}
        <div className="flex items-center gap-5 text-sm text-muted">
          <span><b className="text-text">{stats?.followers ?? 0}</b> {t('profile.followers')}</span>
          <span><b className="text-text">{stats?.following ?? 0}</b> {t('profile.followingCount')}</span>
          <span className="flex items-center gap-1.5"><CalendarDays size={14} />{t('profile.joined', { date: joined })}</span>
        </div>
      </div>

      <div className="mt-8 grid grid-cols-3 gap-5 px-8">
        {isMe && <div className="col-span-3"><FollowRequests onChange={load} /></div>}

        {stats && !isMe && stats.can_view && <div className="col-span-3 empty:hidden"><NowPlayingCard userId={profile.id} /></div>}
        {stats && stats.i_blocked ? (
          <div className="card col-span-3 flex flex-col items-center gap-2 py-12 text-center">
            <Ban className="text-muted" />
            <h2 className="font-semibold">{t('safety.youBlocked')}</h2>
            <p className="text-sm text-muted">{t('safety.youBlockedBody')}</p>
            <button className="btn btn-ghost mt-2" onClick={() => unblockUser(profile.id).then(load)}>{t('safety.unblock')}</button>
          </div>
        ) : stats && stats.blocked_me ? (
          <div className="card col-span-3 flex flex-col items-center gap-2 py-12 text-center">
            <Ban className="text-muted" />
            <h2 className="font-semibold">{t('safety.unavailable')}</h2>
            <p className="text-sm text-muted">{t('safety.unavailableBody')}</p>
          </div>
        ) : stats && !stats.can_view ? (
          <div className="card col-span-3 flex flex-col items-center gap-2 py-12 text-center">
            <Lock className="text-muted" />
            <h2 className="font-semibold">{t('profile.private')}</h2>
            <p className="text-sm text-muted">{t('profile.privateBody')}</p>
          </div>
        ) : stats && (
          <>
            {/* Favoriler vitrini */}
            <section className="card col-span-3">
              <h2 className="mb-4 flex items-center gap-2 font-semibold"><Star size={16} className="text-amber-400" />{t('profile.favorites')}</h2>
              <div className="grid max-w-[44rem] grid-cols-4 gap-5">
                {[1, 2, 3, 4].map((pos) => {
                  const fav = favorites.find((f) => f.position === pos)
                  return fav ? (
                    <div key={pos}>
                      <WorkCover work={fav.work} className="shadow-lg shadow-black/40" />
                      <div className="bidi mt-2 truncate text-sm font-medium">{fav.work.title}</div>
                      <div className="bidi truncate text-xs text-muted">{fav.work.creators[0]}{fav.work.year ? ` · ${fav.work.year}` : ''}</div>
                    </div>
                  ) : (
                    <button key={pos} disabled={!isMe} onClick={() => setEditing(true)}
                      className="grid aspect-[2/3] place-items-center rounded-xl border border-dashed border-line text-xs text-muted enabled:hover:border-accent enabled:hover:text-accent">
                      {isMe ? t('profile.addFavorite') : t('profile.emptyFavorite')}
                    </button>
                  )
                })}
              </div>
            </section>

            {/* Bu yıl */}
            <section className="card col-span-2">
              <div className="mb-4 flex items-center justify-between gap-3">
                <h2 className="font-semibold">{t('profile.thisYear', { year: stats.year })}</h2>
                <button className="flex items-center gap-1.5 rounded-full bg-gradient-to-r from-accent to-accent-2 px-3 py-1 text-xs font-semibold text-white shadow-md shadow-accent/30 transition hover:brightness-110"
                  onClick={() => setReviewOpen(true)}>
                  <Sparkles size={13} />{t('wrapped.button', { year: reviewYear })}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {WORK_TYPES.map((wt) => {
                  const done = stats.year_completed?.[wt] ?? 0
                  const goal = goals.find((g) => g.work_type === wt)
                  const pct = goal ? Math.min(100, Math.round((done / goal.target) * 100)) : 0
                  return (
                    <div key={wt} className="rounded-xl bg-panel-2 p-4">
                      <div className="text-3xl font-semibold tabular-nums">{done}</div>
                      <div className="text-xs text-muted">{t(`typePlural.${wt}`)} {t('profile.completed')}</div>
                      {goal && (
                        <div className="mt-3">
                          <div className="h-1.5 overflow-hidden rounded-full bg-line">
                            <div className="h-full rounded-full bg-gradient-to-r from-accent to-accent-2" style={{ width: `${pct}%` }} />
                          </div>
                          <div className="mt-1 text-[11px] text-muted">
                            {t('profile.goalProgress', { done, target: goal.target, unit: t(`typePlural.${wt}`) })} · %{pct}
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
              {goals.length === 0 && isMe && <p className="mt-3 text-xs text-muted">{t('profile.noGoals')}</p>}
            </section>

            {/* Genel istatistik */}
            <section className="card flex flex-col gap-3 text-sm">
              <Stat label={t('profile.totalCompleted')} value={stats.total_completed ?? 0} />
              <Stat label={t('profile.inProgress')} value={stats.in_progress ?? 0} />
              <Stat label={t('profile.planned')} value={stats.planned ?? 0} />
              <Stat label={t('profile.avgRating')} value={stats.avg_rating != null ? `${Number(stats.avg_rating).toLocaleString(i18n.language)} / 10` : '-'} />
              {!!stats.top_languages?.length && (
                <div>
                  <div className="mb-1.5 text-muted">{t('profile.topLanguages')}</div>
                  <div className="flex flex-wrap gap-1.5">
                    {stats.top_languages.map((l) => (
                      <span key={l} className="rounded-full bg-panel-2 px-2.5 py-0.5 text-xs">{languageName(l, i18n.language)}</span>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* Başarımlar */}
            <AchievementsPanel userId={profile.id} />

            {/* Kütüphane / Paylaşımlar */}
            <section className="col-span-3 mt-2">
              <div className="mb-5 flex gap-6 overflow-x-auto border-b border-line [scrollbar-width:none]">
                {(['library', 'games', 'stats', 'writings', 'posts', 'quotes'] as const).map((x) => (
                  <button key={x} onClick={() => setTab(x)}
                    className={`-mb-px shrink-0 whitespace-nowrap border-b-2 pb-2.5 text-sm font-medium transition ${tab === x ? 'border-accent text-text' : 'border-transparent text-muted hover:text-text'}`}>
                    {x === 'library' ? t('profile.library') : x === 'games' ? t('profile.gamesTab') : x === 'stats' ? t('stats.tab') : x === 'writings' ? t('writing.profileTab') : x === 'posts' ? t('feed.posts') : t('quotes.tab')}
                  </button>
                ))}
              </div>
              {tab === 'library' ? (
                <ProfileLibrary key={profile.id} userId={profile.id} ownerName={profile.display_name ?? profile.username} isMe={isMe} />
              ) : tab === 'games' ? (
                <ProfileLibrary key={`g-${profile.id}`} userId={profile.id} ownerName={profile.display_name ?? profile.username} isMe={isMe} only="play" />
              ) : tab === 'stats' ? (
                <StatsPanel key={`s-${profile.id}`} userId={profile.id} />
              ) : tab === 'writings' ? (
                <UserWritings key={`w-${profile.id}`} userId={profile.id} isMe={isMe} />
              ) : tab === 'posts' ? (
                <div className="max-w-2xl">
                  <PostList key={profile.id} mode="user" target={profile.id} empty={<div className="card text-sm text-muted">{t('feed.userEmpty')}</div>} />
                </div>
              ) : (
                <div className="max-w-2xl">
                  <PostList key={`q-${profile.id}`} mode="quotes" target={profile.id} empty={<div className="card text-sm text-muted">{t('quotes.userEmpty')}</div>} />
                </div>
              )}
            </section>


          </>
        )}
      </div>

      {reviewOpen && (
        <YearReviewStory userId={profile.id} name={profile.display_name ?? profile.username} username={profile.username}
          year={reviewYear} onClose={() => setReviewOpen(false)} />
      )}
      {editing && me && (
        <EditProfileModal
          profile={me}
          favorites={favorites}
          goals={goals}
          year={year}
          onClose={() => setEditing(false)}
          onSaved={async () => { await refreshProfile() }}
        />
      )}
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-muted">{label}</span>
      <span className="font-semibold tabular-nums">{value}</span>
    </div>
  )
}

function FollowButton({ status, busy, onClick }: { status: ProfileStats['follow_status']; busy: boolean; onClick: () => void }) {
  const { t } = useTranslation()
  const [hover, setHover] = useState(false)
  const label = !status ? t('profile.follow')
    : status === 'pending' ? (hover ? t('profile.cancelRequest') : t('profile.requested'))
    : hover ? t('profile.unfollow') : t('profile.following')
  return (
    <button
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onClick={onClick}
      disabled={busy}
      className={`btn min-w-32 ${!status ? 'btn-primary' : hover ? 'border border-red-500/40 bg-red-500/10 text-red-300' : 'btn-ghost'}`}
    >
      {label}
    </button>
  )
}

/** Profilde kütüphane: Tümü ya da Okuduğu / Okuyacağı… sekmeleri */
function ProfileLibrary({ userId, ownerName, isMe, only }: { userId: string; ownerName: string; isMe: boolean; only?: 'play' }) {
  const { t } = useTranslation()
  const { myEntries } = useLibraryActions()
  // Oyunlar sekmesi: "Tümü" yok, bitirdikleri açık gelir
  const [list, setList] = useState<ListKey | null>(only === 'play' ? 'played' : null)
  const [items, setItems] = useState<LibraryItem[] | null>(null)
  useEffect(() => {
    if (isMe) return
    getLibrary(userId).then(setItems).catch(() => setItems([]))
  }, [isMe, userId])
  const def = listDef(list ?? undefined)
  const source = isMe ? [...myEntries.values()] : items
  return (
    <>
      <ListChips active={list} items={source} who={isMe ? 'mine' : 'other'} onPick={setList} allLabel={only ? undefined : t('lists.allLibrary')} only={only} />
      {def ? (
        <StatusList key={def.key} def={def} userId={userId} editable={isMe} ownerName={ownerName} mode="profile" items={isMe ? undefined : items} />
      ) : (
        <LibraryBrowser userId={userId} ownerName={ownerName} editable={isMe} layout="embedded" statusChips={false} />
      )}
    </>
  )
}
