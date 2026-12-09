import { useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { BookOpenText, Coins, Compass, Feather, House, LibraryBig, LogOut, MessageCircle, Music2, Search, Settings, Handshake, Store, Trophy, UserRound, UsersRound, X } from 'lucide-react'
import { APP_NAME } from '../config'
import { useAuth } from '../lib/auth'
import { usePoints } from '../lib/points'
import { pushBack } from '../lib/backStack'
import Avatar from './Avatar'
import NotificationBell from './NotificationBell'
import { useChat } from './chat/ChatProvider'
import { useLibraryActions } from './LibraryActions'
import { useMusic } from './music/MusicProvider'

const tabs = [
  { to: '/feed', key: 'nav.feed', icon: House },
  { to: '/discover', key: 'nav.discover', icon: Compass },
  { to: '/library', key: 'nav.library', icon: LibraryBig },
  { to: '/chat', key: 'nav.chat', icon: MessageCircle },
  { to: '/profile', key: 'nav.profile', icon: UserRound }
]

const more = [
  { to: '/stories', key: 'nav.stories', icon: BookOpenText },
  { to: '/clubs', key: 'nav.clubs', icon: UsersRound },
  { to: '/challenges', key: 'nav.challenges', icon: Trophy },
  { to: '/loans', key: 'nav.loans', icon: Handshake },
  { to: '/write', key: 'nav.write', icon: Feather },
  { to: '/shop', key: 'nav.shop', icon: Store },
  { to: '/settings', key: 'nav.settings', icon: Settings }
]

/** Tam ekran çalışan sayfalar: alt sekme çubuğu gizlenir (sohbet, okuyucu, yazı editörü) */
function isFocusRoute(path: string): boolean {
  return /^\/chat\/[^/]+/.test(path) || /^\/read\/[^/]+/.test(path) || /^\/write\/[^/]+/.test(path)
}

/**
 * Telefon yerleşimi: üstte avatar menüsü, arama ve zil; altta 5 sekme.
 * Diğer sayfalar avatara dokununca açılan menüde.
 */
export default function PhoneShell({ children, overlays, setLang }: { children: ReactNode; overlays: ReactNode; setLang: (l: 'tr' | 'en') => void }) {
  const { t, i18n } = useTranslation()
  const { profile, signOut } = useAuth()
  const { openSearch } = useLibraryActions()
  const { unreadTotal, requestCount } = useChat()
  const music = useMusic()
  const points = usePoints()
  const path = useLocation().pathname
  const focus = isFocusRoute(path)
  const [menu, setMenu] = useState(false)
  const chatBadge = unreadTotal + requestCount

  useEffect(() => { setMenu(false) }, [path])
  useEffect(() => (menu ? pushBack(() => setMenu(false)) : undefined), [menu])

  return (
    <div className="phone-shell flex h-full flex-col" style={{ ['--tabbar-h' as string]: focus ? '0px' : 'calc(58px + var(--safe-bottom))' }}>
      {!focus && (
        <header className="phone-topbar z-30 flex shrink-0 items-center gap-2 border-b border-line/60 bg-bg/90 px-3 pb-2 backdrop-blur" style={{ paddingTop: 'calc(var(--safe-top) + 8px)' }}>
          <button onClick={() => setMenu(true)} aria-label={t('nav.menu')} className="rounded-full">
            <Avatar profile={profile} size="sm" />
          </button>
          <Link to="/feed" className="flex-1 text-center font-display text-xl font-semibold italic tracking-tight">{APP_NAME}</Link>
          <button onClick={openSearch} aria-label={t('search.shortcut')} className="grid h-9 w-9 place-items-center rounded-full text-muted active:bg-panel-2">
            <Search size={19} />
          </button>
          <NotificationBell compact />
        </header>
      )}

      <main className="app-canvas relative min-h-0 flex-1 overflow-y-auto" style={{ paddingBottom: 'var(--tabbar-h)' }}>
        {children}
      </main>

      {!focus && (
        <nav className="phone-tabbar fixed inset-x-0 bottom-0 z-30 flex border-t border-line/60 bg-bg/95 backdrop-blur" style={{ paddingBottom: 'var(--safe-bottom)' }}>
          {tabs.map(({ to, key, icon: Icon }) => (
            <NavLink key={to} to={to} className={({ isActive }) => `relative flex h-[58px] flex-1 flex-col items-center justify-center gap-0.5 text-[10.5px] ${isActive ? 'font-semibold text-accent' : 'text-muted'}`}>
              <Icon size={21} strokeWidth={1.9} />
              <span className="max-w-full truncate px-1">{t(key)}</span>
              {to === '/chat' && chatBadge > 0 && (
                <span className="absolute left-1/2 top-1.5 ml-2 grid h-4 min-w-4 place-items-center rounded-full bg-accent px-1 text-[9.5px] font-semibold text-white">{chatBadge > 99 ? '99+' : chatBadge}</span>
              )}
            </NavLink>
          ))}
        </nav>
      )}

      {menu && (
        <div className="fixed inset-0 z-50 flex" role="dialog" aria-modal="true">
          <div className="modal-in absolute inset-0 bg-black/55" onClick={() => setMenu(false)} />
          <aside className="phone-drawer relative flex h-full w-[82%] max-w-[320px] flex-col overflow-y-auto border-r border-line/60 bg-panel px-4 pb-4"
            style={{ paddingTop: 'calc(var(--safe-top) + 16px)', paddingBottom: 'calc(var(--safe-bottom) + 16px)' }}>
            <div className="mb-4 flex items-start justify-between">
              <Link to="/profile" className="flex min-w-0 items-center gap-3">
                <Avatar profile={profile} size="md" />
                <div className="min-w-0">
                  <div className="truncate font-semibold">{profile?.display_name}</div>
                  <div className="truncate text-sm text-muted">@{profile?.username}</div>
                </div>
              </Link>
              <button onClick={() => setMenu(false)} aria-label="×" className="rounded-full p-1.5 text-muted"><X size={20} /></button>
            </div>
            {points && (
              <Link to="/shop" className="mb-4 flex w-fit items-center gap-2 rounded-full border border-amber-400/25 bg-amber-400/[.08] px-3.5 py-1.5 text-sm text-amber-200">
                <Coins size={15} /><span className="font-semibold tabular-nums">{points.balance.toLocaleString(i18n.language)}</span>
                <span className="text-xs opacity-80">{t('points.short')}</span>
              </Link>
            )}
            <nav className="flex flex-col gap-0.5">
              {more.map(({ to, key, icon: Icon }) => (
                <NavLink key={to} to={to} className={({ isActive }) => `flex items-center gap-3 rounded-xl px-3 py-3 text-[15px] ${isActive ? 'bg-accent/12 font-medium [&_svg]:text-accent' : ''}`}>
                  <Icon size={19} strokeWidth={1.9} className="text-muted" />{t(key)}
                </NavLink>
              ))}
              <button onClick={() => { setMenu(false); if (music.current && !music.expanded) music.setExpanded(true); else music.openSearch() }}
                className="flex items-center gap-3 rounded-xl px-3 py-3 text-left text-[15px]">
                <Music2 size={19} strokeWidth={1.9} className="text-muted" />
                <span className="flex-1">{t('nav.music')}</span>
                {music.playing && <span className="eq" aria-hidden><i /><i /><i /></span>}
              </button>
            </nav>
            <div className="mt-auto flex flex-col gap-3 pt-6">
              <div className="flex gap-1 rounded-full bg-panel-2/70 p-1 text-xs">
                {(['tr', 'en'] as const).map((lng) => (
                  <button key={lng} onClick={() => setLang(lng)}
                    className={`flex-1 rounded-full py-1.5 uppercase tracking-wide ${i18n.language === lng ? 'bg-accent text-white shadow' : 'text-muted'}`}>{lng}</button>
                ))}
              </div>
              <button onClick={signOut} className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] text-red-300">
                <LogOut size={18} />{t('nav.signOut')}
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Müzik çalar ve bildirim kutuları alt çubuğun üstünde kalsın */}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-40 [&>*]:pointer-events-auto" style={{ bottom: 'var(--tabbar-h)', transform: 'translateZ(0)' }}>
        {overlays}
      </div>
    </div>
  )
}
