import { Suspense, useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { BookOpen, BookOpenText, ChevronDown, ChevronsUpDown, Coins, Loader2, Compass, Feather, Headphones, House, Languages, LibraryBig, LogOut, MessageCircle, Music2, Search, Settings, Handshake, Store, Trophy, UserRound, UsersRound } from 'lucide-react'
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
import Welcome from './Welcome'
import { startMotionWatch } from '../lib/motion'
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
import { ReadingProvider } from './reading/ReadingProvider'
import { PhoneReadingPill, SidebarReading } from './reading/ReadingWidgets'
import { useIsPhone } from '../lib/useIsPhone'
import { callsSupported } from '../lib/platform'

// Kenar çubuğu: her gün kullanılanlar üstte, geri kalanı "Daha fazla" altında
const primary = [
  { to: '/feed', key: 'nav.feed', icon: House },
  { to: '/discover', key: 'nav.discover', icon: Compass },
  { to: '/library', key: 'nav.library', icon: LibraryBig },
  { to: '/chat', key: 'nav.chat', icon: MessageCircle },
  { to: '/clubs', key: 'nav.clubs', icon: UsersRound },
  { to: '/stories', key: 'nav.stories', icon: BookOpenText }
]
const more = [
  { to: '/challenges', key: 'nav.challenges', icon: Trophy },
  { to: '/loans', key: 'nav.loans', icon: Handshake },
  { to: '/write', key: 'nav.write', icon: Feather }
]
const MORE_KEY = 'rafta.navMore'

/** "Daha fazla": açılıp kapanır, hatırlanır; içindeki bir sayfadaysan açık gelir */
function SidebarMore({ section }: { section: string }) {
  const { t } = useTranslation()
  const music = useMusic()
  const inside = more.some((m) => m.to === `/${section}`)
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(MORE_KEY) === '1' } catch { return false } })
  const shown = open || inside
  const toggle = () => setOpen((o) => { const n = !(o || inside); try { localStorage.setItem(MORE_KEY, n ? '1' : '0') } catch { /* yok say */ } return n })
  return (
    <div className="mt-3 border-t border-line/50 pt-3">
      <button onClick={toggle} aria-expanded={shown} data-testid="nav-more"
        className="flex w-full items-center gap-2 rounded-lg px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted/70 hover:text-text">
        <span className="flex-1 text-left">{t('nav.more')}</span>
        {music.playing && !shown && <span className="eq" aria-hidden><i /><i /><i /></span>}
        <ChevronDown size={13} className={`transition ${shown ? '' : '-rotate-90'}`} />
      </button>
      {shown && (
        <div className="anim-pop mt-1 flex flex-col gap-0.5">
          {more.map(({ to, key, icon: Icon }) => (
            <NavLink key={to} to={to} className={({ isActive }) => navItemClass(isActive)}>
              <Icon size={18} strokeWidth={1.9} />
              <span className="flex-1">{t(key)}</span>
            </NavLink>
          ))}
          <button onClick={() => (music.current && !music.expanded ? music.setExpanded(true) : music.openSearch())} className={navItemClass(false)}>
            <Music2 size={18} strokeWidth={1.9} />
            <span className="flex-1 text-left">{t('nav.music')}</span>
            {music.playing && <span className="eq" aria-hidden><i /><i /><i /></span>}
          </button>
        </div>
      )}
    </div>
  )
}

/** Alttaki profil kartı: tıklayınca profil, dükkân, ayarlar, dil ve çıkış */
function ProfileMenu({ setLang }: { setLang: (l: 'tr' | 'en') => void }) {
  const { t, i18n } = useTranslation()
  const { profile, signOut } = useAuth()
  const points = usePoints()
  const [open, setOpen] = useState(false)
  const path = useLocation().pathname
  useEffect(() => { setOpen(false) }, [path])
  if (!profile) return null
  const item = 'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-muted transition hover:bg-panel-2 hover:text-text'
  return (
    <div className="relative">
      {open && <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />}
      {open && (
        <div className="anim-pop absolute bottom-full left-0 right-0 z-50 mb-2 rounded-2xl border border-line/70 bg-panel p-1.5" style={{ boxShadow: 'var(--shadow-lift)' }} data-testid="profile-menu">
          <Link to="/profile" className={item}><UserRound size={16} />{t('nav.myProfile')}</Link>
          <Link to="/shop" className={item}>
            <Store size={16} className="shrink-0" /><span className="flex-1 truncate whitespace-nowrap">{t('nav.shop')}</span>
            {points && <span className="flex items-center gap-1 text-xs font-semibold tabular-nums text-amber-300"><Coins size={13} />{points.balance.toLocaleString(i18n.language)}</span>}
          </Link>
          <Link to="/settings" className={item}><Settings size={16} />{t('nav.settings')}</Link>
          <div className="my-1 flex items-center gap-3 px-3 py-1.5 text-sm text-muted">
            <Languages size={16} /><span className="flex-1">{t('nav.language')}</span>
            <div className="flex gap-0.5 rounded-full bg-panel-2 p-0.5 text-[11px]">
              {(['tr', 'en'] as const).map((lng) => (
                <button key={lng} onClick={() => setLang(lng)}
                  className={`rounded-full px-2 py-0.5 uppercase transition ${i18n.language === lng ? 'bg-accent text-white' : 'hover:text-text'}`}>{lng}</button>
              ))}
            </div>
          </div>
          <div className="my-1 border-t border-line/60" />
          <button onClick={signOut} className={item}><LogOut size={16} />{t('nav.signOut')}</button>
        </div>
      )}
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} data-testid="profile-card"
        className={`flex w-full items-center gap-2.5 rounded-xl p-2 text-left transition ${open ? 'bg-panel-2' : 'hover:bg-panel-2/70'}`}>
        <Avatar profile={profile} size="sm" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{profile.display_name}</div>
          <div className="flex items-center gap-1.5 truncate text-xs text-muted">
            <span className="truncate">@{profile.username}</span>
            {points && <span className="flex shrink-0 items-center gap-0.5 text-amber-300/90"><Coins size={11} />{points.balance.toLocaleString(i18n.language)}</span>}
          </div>
        </div>
        <ChevronsUpDown size={15} className="shrink-0 text-muted" />
      </button>
    </div>
  )
}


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
  const call = useCall()
  // Profil sayfası sahibinin duvar kağıdını gösterir; yoksa kendi uygulama duvar kağıdın
  const [override, setOverride] = useState<string | null | undefined>(undefined)
  const { t, i18n } = useTranslation()
  const { profile } = useAuth()
  const section = useLocation().pathname.split('/')[1] ?? ''
  useDiscordPresence(profile?.id)
  // Engellediklerim (yerel süzgeç için)
  useEffect(() => { if (profile?.id) loadBlocks().catch(() => {}) }, [profile?.id])
  // Arka planda / boştayken süs animasyonlarını durdur (işlemci tasarrufu)
  useEffect(() => { startMotionWatch() }, [])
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
      <Welcome />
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
      <aside className="sidebar flex w-60 shrink-0 flex-col border-r border-line/60 px-3 pb-3 pt-5">
        <div className="mb-5 flex items-center gap-1 pl-2">
          <Link to="/feed" className="flex min-w-0 flex-1 items-center gap-2.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-white shadow-lg shadow-accent/20"
              style={{ background: 'linear-gradient(135deg, var(--color-accent), var(--color-accent-2))' }}>
              <BookOpen size={18} strokeWidth={2.2} />
            </span>
            <span className="font-display text-[1.45rem] font-semibold italic leading-none tracking-tight">{APP_NAME}</span>
          </Link>
          <NotificationBell icon />
        </div>
        <button onClick={openSearch}
          className="mb-5 flex items-center gap-2 rounded-xl border border-line/70 bg-panel-2/60 px-3 py-2 text-sm text-muted transition hover:border-line hover:text-text">
          <Search size={15} />
          <span className="flex-1 text-left">{t('search.shortcut')}</span>
          <kbd className="rounded-md bg-line/70 px-1.5 py-0.5 font-sans text-[10px]">Ctrl K</kbd>
        </button>

        <nav className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
          {primary.map(({ to, key, icon: Icon }) => (
            <NavLink key={to} to={to} className={({ isActive }) => navItemClass(isActive)}>
              <Icon size={18} strokeWidth={1.9} />
              <span className="flex-1">{t(key)}</span>
              {to === '/chat' && chatBadge > 0 && (
                <span className="grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1.5 text-[10px] font-semibold text-white">{chatBadge > 99 ? '99+' : chatBadge}</span>
              )}
            </NavLink>
          ))}
          <SidebarMore section={section} />
        </nav>

        <div className="flex flex-col gap-2 pt-3">
          <SidebarReading />
          {profile && <ProfileMenu setLang={setLang} />}
        </div>
      </aside>
      <main className="app-canvas relative min-w-0 flex-1 overflow-y-auto">
        {page}
      </main>
      {overlays}
    </div>
  )
}
