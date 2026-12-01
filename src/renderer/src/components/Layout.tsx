import { NavLink, Outlet } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { BookOpen, Compass, House, LogOut, MessageCircle, Search, UserRound } from 'lucide-react'
import { APP_NAME } from '../config'
import { useAuth } from '../lib/auth'
import { updateProfile } from '../lib/api'
import Avatar from './Avatar'
import NotificationBell from './NotificationBell'
import AchievementCelebration from './AchievementCelebration'
import UpdateBanner from './UpdateBanner'
import { ChatProvider, useChat } from './chat/ChatProvider'
import { LibraryActionsProvider, useLibraryActions } from './LibraryActions'

const items = [
  { to: '/feed', key: 'nav.feed', icon: House },
  { to: '/library', key: 'nav.library', icon: BookOpen },
  { to: '/discover', key: 'nav.discover', icon: Compass },
  { to: '/chat', key: 'nav.chat', icon: MessageCircle },
  { to: '/profile', key: 'nav.profile', icon: UserRound }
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
  const { t, i18n } = useTranslation()
  const { profile, signOut } = useAuth()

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
          {profile && (
            <div className="flex items-center gap-2.5 rounded-xl p-2">
              <Avatar profile={profile} size="sm" />
              <div className="min-w-0 flex-1 text-sm">
                <div className="truncate font-medium">{profile.display_name}</div>
                <div className="truncate text-xs text-muted">@{profile.username}</div>
              </div>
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
      <main className="min-w-0 flex-1 overflow-y-auto">
        <Outlet />
      </main>
      <AchievementCelebration />
      <UpdateBanner />
    </div>
  )
}
