import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { BookOpen, Coins, Compass, House, LogOut, MessageCircle, Search, Settings, Store, UserRound, UsersRound } from 'lucide-react'
import { APP_NAME } from '../config'
import { useAuth } from '../lib/auth'
import { updateProfile } from '../lib/api'
import Avatar from './Avatar'
import NotificationBell from './NotificationBell'
import AchievementCelebration from './AchievementCelebration'
import UpdateBanner from './UpdateBanner'
import PointsToast from './PointsToast'
import WallpaperArt from './WallpaperArt'
import { WallpaperOverrideContext } from './WallpaperContext'
import { usePoints } from '../lib/points'
import { ChatProvider, useChat } from './chat/ChatProvider'
import { LibraryActionsProvider, useLibraryActions } from './LibraryActions'
import { useDiscordPresence } from '../lib/discord'

const items = [
  { to: '/feed', key: 'nav.feed', icon: House },
  { to: '/library', key: 'nav.library', icon: BookOpen },
  { to: '/discover', key: 'nav.discover', icon: Compass },
  { to: '/clubs', key: 'nav.clubs', icon: UsersRound },
  { to: '/chat', key: 'nav.chat', icon: MessageCircle },
  { to: '/profile', key: 'nav.profile', icon: UserRound },
  { to: '/shop', key: 'nav.shop', icon: Store }
]

export default function Layout() {
  return (
    <LibraryActionsProvider>
      <ChatProvider>
        <Shell />
      </ChatProvider>
    </LibraryActionsProvider>
  )
}

function Shell() {
  const { openSearch } = useLibraryActions()
  const { unreadTotal, requestCount } = useChat()
  const chatBadge = unreadTotal + requestCount
  const points = usePoints()
  // Profil sayfası sahibinin duvar kağıdını gösterir; yoksa kendi uygulama duvar kağıdın
  const [override, setOverride] = useState<string | null | undefined>(undefined)
  const { t, i18n } = useTranslation()
  const { profile, signOut } = useAuth()
  useDiscordPresence(profile?.id)

  const wallpaper = override !== undefined ? override : profile?.app_wallpaper ?? null
  useEffect(() => {
    document.documentElement.classList.toggle('has-wallpaper', !!wallpaper)
  }, [wallpaper])

  function setLang(lng: 'tr' | 'en') {
    i18n.changeLanguage(lng)
    // Dil tercihi hesaba da kaydedilir, başka bilgisayarda da aynı dil açılır
    if (profile && profile.locale !== lng) updateProfile(profile.id, { locale: lng }).catch(() => {})
  }

  return (
    <div className="flex h-full">
      <aside className="flex w-60 shrink-0 flex-col border-r border-line bg-panel p-4">
        <div className="mb-8 px-2 text-lg font-bold tracking-tight">
          <span className="bg-gradient-to-r from-accent to-accent-2 bg-clip-text text-transparent">{APP_NAME}</span>
        </div>
        <button onClick={openSearch}
          className="mb-4 flex items-center gap-2 rounded-xl border border-line bg-panel-2 px-3 py-2 text-sm text-muted transition hover:text-text">
          <Search size={16} />
          <span className="flex-1 text-left">{t('search.shortcut')}</span>
          <kbd className="rounded bg-line px-1.5 text-[10px]">Ctrl K</kbd>
        </button>
        <nav className="flex flex-col gap-1">
          {items.map(({ to, key, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition ${
                  isActive ? 'bg-panel-2 text-text' : 'text-muted hover:bg-panel-2/60 hover:text-text'
                }`
              }
            >
              <Icon size={18} />
              <span className="flex-1">{t(key)}</span>
              {to === '/chat' && chatBadge > 0 && (
                <span className="grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1.5 text-[10px] font-semibold text-white">{chatBadge > 99 ? '99+' : chatBadge}</span>
              )}
            </NavLink>
          ))}
          <NotificationBell />
        </nav>

        <div className="mt-auto flex flex-col gap-3">
          {points && (
            <Link to="/shop" className="flex items-center gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-sm text-amber-200 transition hover:bg-amber-400/20">
              <Coins size={16} /><span className="font-semibold tabular-nums">{points.balance.toLocaleString(i18n.language)}</span>
              <span className="text-xs opacity-80">{t('points.short')}</span>
            </Link>
          )}
          {profile && (
            <div className="flex items-center gap-2.5 rounded-xl p-2">
              <Avatar profile={profile} size="sm" />
              <div className="min-w-0 flex-1 text-sm">
                <div className="truncate font-medium">{profile.display_name}</div>
                <div className="truncate text-xs text-muted">@{profile.username}</div>
              </div>
              <Link to="/settings" title={t('nav.settings')} className="rounded-lg p-1.5 text-muted hover:bg-panel-2 hover:text-text">
                <Settings size={16} />
              </Link>
              <button onClick={signOut} title={t('nav.signOut')} className="rounded-lg p-1.5 text-muted hover:bg-panel-2 hover:text-text">
                <LogOut size={16} />
              </button>
            </div>
          )}
          <div className="flex gap-1 rounded-xl bg-panel-2 p-1 text-xs">
            {(['tr', 'en'] as const).map((lng) => (
              <button
                key={lng}
                onClick={() => setLang(lng)}
                className={`flex-1 rounded-lg py-1.5 uppercase ${i18n.language === lng ? 'bg-accent text-white' : 'text-muted'}`}
              >
                {lng}
              </button>
            ))}
          </div>
        </div>
      </aside>
      <main className="relative min-w-0 flex-1 overflow-y-auto">
        {wallpaper && (
          <div className="pointer-events-none fixed inset-y-0 left-60 right-0">
            <WallpaperArt id={wallpaper} />
            <div className="absolute inset-0" style={{ background: 'color-mix(in srgb, var(--color-bg) 62%, transparent)' }} />
          </div>
        )}
        <WallpaperOverrideContext.Provider value={setOverride}>
          <div className="relative h-full">
            <Outlet />
          </div>
        </WallpaperOverrideContext.Provider>
      </main>
      <PointsToast />
      <AchievementCelebration />
      <UpdateBanner />
    </div>
  )
}
