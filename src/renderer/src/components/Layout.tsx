import { Fragment, Suspense, useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { BookOpen, BookOpenText, Coins, Loader2, Compass, Feather, Headphones, House, LibraryBig, LogOut, MessageCircle, Music2, Search, Settings, Handshake, Store, Trophy, UserRound, UsersRound } from 'lucide-react'
import { APP_NAME } from '../config'
import { useAuth } from '../lib/auth'
import { updateProfile } from '../lib/api'
import Avatar from './Avatar'
import NotificationBell from './NotificationBell'
import AchievementCelebration from './AchievementCelebration'
import PointsToast from './PointsToast'
import WallpaperArt from './WallpaperArt'
import { WallpaperOverrideContext } from './WallpaperContext'
import { navItemClass } from './navItemClass'
import { usePoints } from '../lib/points'
import { ChatProvider, useChat } from './chat/ChatProvider'
import { LibraryActionsProvider, useLibraryActions } from './LibraryActions'
import { useDiscordPresence } from '../lib/discord'
import { loadBlocks } from '../lib/safety'
import { loanDueCheck } from '../lib/loans'
import { readAlongDueCheck } from '../lib/readalong'
import { MusicProvider, useMusic } from './music/MusicProvider'
import MusicDock from './music/MusicDock'
import { CallProvider, useCall } from './call/CallProvider'
import { CallOverlay } from './call/CallUI'
import MiniPanelBridge from './MiniPanelBridge'
import PhoneShell from './PhoneShell'
import { SidebarLists } from './ListNav'
import { ReadingProvider } from './reading/ReadingProvider'
import { PhoneReadingPill, SidebarReading } from './reading/ReadingWidgets'
import { useIsPhone } from '../lib/useIsPhone'
import { callsSupported } from '../lib/platform'

const groups = [
  {
    key: 'nav.groupRead',
    items: [
      { to: '/feed', key: 'nav.feed', icon: House },
      { to: '/discover', key: 'nav.discover', icon: Compass },
      { to: '/stories', key: 'nav.stories', icon: BookOpenText },
      { to: '/clubs', key: 'nav.clubs', icon: UsersRound },
      { to: '/challenges', key: 'nav.challenges', icon: Trophy }
    ]
  },
  {
    key: 'nav.groupYou',
    items: [
      { to: '/library', key: 'nav.library', icon: LibraryBig },
      { to: '/loans', key: 'nav.loans', icon: Handshake },
      { to: '/write', key: 'nav.write', icon: Feather },
      { to: '/chat', key: 'nav.chat', icon: MessageCircle },
      { to: '/profile', key: 'nav.profile', icon: UserRound },
      { to: '/shop', key: 'nav.shop', icon: Store }
    ]
  }
]


export default function Layout() {
  return (
    <LibraryActionsProvider>
      <ReadingProvider>
      <ChatProvider>
        <MusicProvider>
          <CallProvider>
            <Shell />
          </CallProvider>
        </MusicProvider>
      </ChatProvider>
      </ReadingProvider>
    </LibraryActionsProvider>
  )
}

function Shell() {
  const { openSearch } = useLibraryActions()
  const { unreadTotal, requestCount } = useChat()
  const chatBadge = unreadTotal + requestCount
  const points = usePoints()
  const music = useMusic()
  const call = useCall()
  // Profil sayfası sahibinin duvar kağıdını gösterir; yoksa kendi uygulama duvar kağıdın
  const [override, setOverride] = useState<string | null | undefined>(undefined)
  const { t, i18n } = useTranslation()
  const { profile, signOut } = useAuth()
  const section = useLocation().pathname.split('/')[1] ?? ''
  useDiscordPresence(profile?.id)
  // Engellediklerim (yerel süzgeç için)
  useEffect(() => { if (profile?.id) loadBlocks().catch(() => {}) }, [profile?.id])
  // Geciken ödünçler için hatırlatma (sunucu her kayıt için bir kez bildirim üretir)
  useEffect(() => {
    if (!profile?.id) return
    const id = setTimeout(() => { loanDueCheck().catch(() => {}); readAlongDueCheck().catch(() => {}) }, 15_000)
    return () => clearTimeout(id)
  }, [profile?.id])

  const wallpaper = override !== undefined ? override : profile?.app_wallpaper ?? null
  useEffect(() => {
    document.documentElement.classList.toggle('has-wallpaper', !!wallpaper)
  }, [wallpaper])

  function setLang(lng: 'tr' | 'en') {
    i18n.changeLanguage(lng)
    // Dil tercihi hesaba da kaydedilir, başka bilgisayarda da aynı dil açılır
    if (profile && profile.locale !== lng) updateProfile(profile.id, { locale: lng }).catch(() => {})
  }

  const phone = useIsPhone()
  const page = (
    <>
      {wallpaper && (
        <div className={`pointer-events-none fixed inset-y-0 right-0 ${phone ? 'left-0' : 'left-60'}`}>
          <WallpaperArt id={wallpaper} />
          <div className="absolute inset-0" style={{ background: 'color-mix(in srgb, var(--color-bg) 62%, transparent)' }} />
        </div>
      )}
      <WallpaperOverrideContext.Provider value={setOverride}>
        <div key={section} className="page-in relative h-full">
          <Suspense fallback={<div className="grid h-full place-items-center"><Loader2 className="animate-spin text-muted/60" /></div>}>
            <Outlet />
          </Suspense>
        </div>
      </WallpaperOverrideContext.Provider>
    </>
  )
  const overlays = (
    <>
      <PointsToast />
      <AchievementCelebration />
      <MusicDock extra={call.call && call.session && call.listening ? (
        <span className="flex items-center gap-1 rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-semibold text-accent">
          <Headphones size={11} />{call.session.host === profile?.id ? t('call.lt.dj') : t('call.together')}
        </span>
      ) : undefined} />
      {callsSupported && <CallOverlay />}
      {window.desktop?.mini && <MiniPanelBridge />}
      {phone && <PhoneReadingPill />}
    </>
  )

  if (phone) return <PhoneShell overlays={overlays} setLang={setLang}>{page}</PhoneShell>

  return (
    <div className="flex h-full">
      <aside className="sidebar flex w-60 shrink-0 flex-col border-r border-line/60 px-4 pb-4 pt-5">
        <Link to="/feed" className="mb-6 flex items-center gap-2.5 px-2">
          <span className="grid h-9 w-9 place-items-center rounded-xl text-white shadow-lg shadow-accent/20"
            style={{ background: 'linear-gradient(135deg, var(--color-accent), var(--color-accent-2))' }}>
            <BookOpen size={18} strokeWidth={2.2} />
          </span>
          <span className="font-display text-[1.45rem] font-semibold italic leading-none tracking-tight">{APP_NAME}</span>
        </Link>
        <button onClick={openSearch}
          className="mb-5 flex items-center gap-2 rounded-full border border-line/70 bg-panel-2/60 px-3.5 py-2 text-sm text-muted transition hover:border-line hover:text-text">
          <Search size={15} />
          <span className="flex-1 text-left">{t('search.shortcut')}</span>
          <kbd className="rounded-md bg-line/70 px-1.5 py-0.5 font-sans text-[10px]">Ctrl K</kbd>
        </button>
        <nav className="flex flex-col gap-4 overflow-y-auto">
          {groups.map((g, gi) => (
            <div key={g.key} className="flex flex-col gap-0.5">
              <div className="mb-1 px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted/70">{t(g.key)}</div>
              {g.items.map(({ to, key, icon: Icon }) => (
                <Fragment key={to}>
                  <NavLink to={to} end={to === '/library'} className={({ isActive }) => navItemClass(isActive)}>
                    <Icon size={17} strokeWidth={1.9} />
                    <span className="flex-1">{t(key)}</span>
                    {to === '/chat' && chatBadge > 0 && (
                      <span className="grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1.5 text-[10px] font-semibold text-white">{chatBadge > 99 ? '99+' : chatBadge}</span>
                    )}
                  </NavLink>
                  {to === '/library' && <SidebarLists />}
                </Fragment>
              ))}
              {gi === groups.length - 1 && (
                <>
                  <button onClick={() => (music.current && !music.expanded ? music.setExpanded(true) : music.openSearch())} className={navItemClass(false)}>
                    <Music2 size={17} strokeWidth={1.9} />
                    <span className="flex-1 text-left">{t('nav.music')}</span>
                    {music.playing && <span className="eq" aria-hidden><i /><i /><i /></span>}
                  </button>
                  <NotificationBell />
                </>
              )}
            </div>
          ))}
        </nav>

        <div className="mt-auto flex flex-col gap-3">
          <SidebarReading />
          {points && (
            <Link to="/shop" className="mt-4 flex items-center gap-2 rounded-full border border-amber-400/25 bg-amber-400/[.08] px-3.5 py-2 text-sm text-amber-200 transition hover:bg-amber-400/15">
              <Coins size={16} /><span className="font-semibold tabular-nums">{points.balance.toLocaleString(i18n.language)}</span>
              <span className="text-xs opacity-80">{t('points.short')}</span>
            </Link>
          )}
          {profile && (
            <div className="flex items-center gap-2.5 rounded-2xl border border-line/50 bg-panel-2/40 p-2">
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
          <div className="flex gap-1 rounded-full bg-panel-2/70 p-1 text-xs">
            {(['tr', 'en'] as const).map((lng) => (
              <button
                key={lng}
                onClick={() => setLang(lng)}
                className={`flex-1 rounded-full py-1 uppercase tracking-wide transition ${i18n.language === lng ? 'bg-accent text-white shadow' : 'text-muted hover:text-text'}`}
              >
                {lng}
              </button>
            ))}
          </div>
        </div>
      </aside>
      <main className="app-canvas relative min-w-0 flex-1 overflow-y-auto">
        {page}
      </main>
      {overlays}
    </div>
  )
}
