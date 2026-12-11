import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Bell, CheckCheck, X } from 'lucide-react'
import Avatar from './Avatar'
import { navItemClass } from './navItemClass'
import { answerFollowRequest } from '../lib/api'
import { useAuth } from '../lib/auth'
import { getNotification, getNotifications, markAllRead, markNotificationRead, NOTIFICATIONS_READ, subscribeNotifications, unreadCount, type AppNotification } from '../lib/feed'
import { timeAgo } from '../lib/time'
import { pushBack } from '../lib/backStack'

const snippet = (n: AppNotification) => n.readalong?.work?.title ?? n.challenge?.title ?? n.loan?.work?.title ?? n.writing?.title ?? n.post?.body ?? n.post?.quote_text ?? n.post?.work?.title ?? null

/** Bildirime tıklanınca açılacak sayfa */
function notificationPath(n: AppNotification): string {
  if (n.kind === 'achievement') return '/profile'
  if (n.challenge_id) return `/challenges/${n.challenge_id}`
  if (n.loan_id) return '/loans'
  if (n.readalong) return n.readalong.conversation_id ? `/chat/${n.readalong.conversation_id}?ra=1` : `/clubs/${n.readalong.club_id}?ra=1`
  if (n.writing_id) return n.chapter_id ? `/read/${n.writing_id}/${n.chapter_id}` : `/read/${n.writing_id}`
  if (n.post_id) return `/post/${n.post_id}`
  return `/u/${n.actor.username}`
}

/** compact: telefonda üst çubukta yalnızca simge; panel tam ekran açılır */
/** compact: telefon (tam ekran panel); icon: masaüstü kenar çubuğu başlığında yalnızca zil */
export default function NotificationBell({ compact = false, icon = false }: { compact?: boolean; icon?: boolean }) {
  const { t, i18n } = useTranslation()
  const { profile } = useAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [count, setCount] = useState(0)
  const [items, setItems] = useState<AppNotification[] | null>(null)
  const [answered, setAnswered] = useState<Record<string, 'accepted' | 'declined'>>({})

  const refreshCount = useCallback(() => { unreadCount().then(setCount).catch(() => {}) }, [])

  // Panel açıkken listeyi getir ve hepsini okundu say; bu oturumda yeni olanlar vurgulu kalır
  const loadAndMark = useCallback(() => {
    getNotifications().then((list) => {
      setItems(list)
      if (list.some((n) => !n.read_at)) markAllRead().catch(() => {})
      else setCount(0)
    }).catch(() => setItems((cur) => cur ?? []))
  }, [])

  useEffect(() => {
    if (!profile) return
    refreshCount()
    window.addEventListener(NOTIFICATIONS_READ, refreshCount)
    // Yeni bildirim gelince sayaç anında artar; uygulamaya bakılmıyorsa sağ altta kutu çıkar
    const off = subscribeNotifications(profile.id, ({ id }) => {
      refreshCount()
      if (open) loadAndMark()
      if (id && !document.hasFocus() && window.desktop?.notify) {
        getNotification(id).then((n) => {
          if (!n) return
          const snip = snippet(n)
          const text = t(`notifications.${n.kind}`, { emoji: n.emoji ?? '' }) +
            (n.achievement_id ? ` ${t(`achievements.items.${n.achievement_id}.name`)} 🏆` : '') + (snip ? ` “${snip}”` : '')
          window.desktop?.notify?.({
            title: n.kind === 'achievement' || n.kind === 'challenge_won' ? 'Rafta' : n.actor.display_name ?? n.actor.username,
            body: text,
            path: notificationPath(n),
            avatar: n.kind === 'achievement' || n.kind === 'challenge_won' ? null : n.actor.avatar_url,
            readId: n.id
          })
        }).catch(() => {})
      }
    })
    return () => { off(); window.removeEventListener(NOTIFICATIONS_READ, refreshCount) }
  }, [profile, refreshCount, open, loadAndMark, t])

  useEffect(() => { if (open) loadAndMark() }, [open, loadAndMark])
  useEffect(() => (open ? pushBack(() => setOpen(false)) : undefined), [open]) // Android geri tuşu
  const path = useLocation().pathname
  useEffect(() => { setOpen(false) }, [path])

  function go(n: AppNotification) {
    setOpen(false)
    if (!n.read_at) {
      setItems((cur) => cur?.map((x) => (x.id === n.id ? { ...x, read_at: new Date().toISOString() } : x)) ?? null)
      markNotificationRead(n.id).catch(() => {})
    }
    navigate(notificationPath(n))
  }

  async function answer(n: AppNotification, accept: boolean) {
    await answerFollowRequest(n.actor.id, accept)
    setAnswered((a) => ({ ...a, [n.id]: accept ? 'accepted' : 'declined' }))
  }

  return (
    <>
      <button onClick={() => setOpen((o) => !o)} aria-label={t('nav.notifications')}
        title={icon ? t('nav.notifications') : undefined}
        className={compact ? 'grid h-9 w-9 place-items-center rounded-full text-muted active:bg-panel-2'
          : icon ? `grid h-9 w-9 place-items-center rounded-xl transition ${open ? 'bg-accent/12 text-accent' : 'text-muted hover:bg-panel-2/70 hover:text-text'}`
          : navItemClass(open)}>
        <span className="relative">
          <Bell size={compact ? 19 : 17} strokeWidth={1.9} />
          {count > 0 && (
            <span className="absolute -right-2 -top-2 grid h-4 min-w-4 place-items-center rounded-full bg-rose-500 px-1 text-[10px] font-semibold text-white">
              {count > 99 ? '99+' : count}
            </span>
          )}
        </span>
        {!compact && !icon && t('nav.notifications')}
      </button>

      {/* Üst çubuğun bulanık arka planı içinde kalmasın: panel doğrudan sayfaya çizilir */}
      {open && createPortal(
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className={compact
            ? 'modal-panel fixed inset-0 z-50 flex flex-col overflow-hidden bg-panel'
            : 'panel-in modal-panel fixed bottom-4 left-[248px] top-4 z-50 flex w-[400px] flex-col overflow-hidden rounded-[1.5rem] border border-line/70 bg-panel'}
            style={compact ? { paddingTop: 'var(--safe-top)', paddingBottom: 'var(--safe-bottom)' } : { boxShadow: 'var(--shadow-lift)' }}>
            <div className="flex items-center justify-between gap-2 border-b border-line px-5 py-4">
              {compact && <button onClick={() => setOpen(false)} aria-label="×" className="-ml-2 rounded-full p-1.5 text-muted"><X size={20} /></button>}
              <h2 className="flex-1 font-display text-lg font-semibold">{t('notifications.title')}</h2>
              <button onClick={() => markAllRead().then(() => { setCount(0); setItems((cur) => cur?.map((n) => ({ ...n, read_at: n.read_at ?? new Date().toISOString() })) ?? null) })}
                className="flex items-center gap-1 text-xs text-muted hover:text-text"><CheckCheck size={14} />{t('notifications.markAll')}</button>
            </div>
            <div className="flex-1 overflow-y-auto p-2">
              {items === null ? (
                <div className="flex flex-col gap-2 p-2">{[0, 1, 2, 3].map((i) => <div key={i} className="h-14 animate-pulse rounded-xl bg-panel-2" />)}</div>
              ) : items.length === 0 ? (
                <p className="p-6 text-center text-sm text-muted">{t('notifications.empty')}</p>
              ) : items.map((n) => (
                <div key={n.id} onClick={() => go(n)}
                  className={`flex cursor-pointer gap-3 rounded-xl p-3 transition hover:bg-panel-2 ${n.read_at ? '' : 'bg-accent/[0.07]'}`}>
                  <Link to={`/u/${n.actor.username}`} onClick={(e) => { e.stopPropagation(); setOpen(false) }} className="relative shrink-0">
                    <Avatar profile={n.actor} size="sm" className="!h-10 !w-10" />
                    {n.emoji && <span className="absolute -bottom-1 -right-1 text-sm">{n.emoji}</span>}
                  </Link>
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="leading-snug">
                      <b className="font-semibold"><bdi>{n.actor.display_name}</bdi></b>{' '}
                      <span className="text-muted">{t(`notifications.${n.kind}`, { emoji: n.emoji ?? '' })}</span>
                      {n.achievement_id && <b className="font-semibold"> {t(`achievements.items.${n.achievement_id}.name`)} 🏆</b>}
                    </p>
                    {snippet(n) && <p className="mt-0.5 truncate text-xs text-muted">“<bdi>{snippet(n)}</bdi>”</p>}
                    <p className="mt-1 text-[11px] text-muted">{timeAgo(n.created_at, i18n.language)}</p>
                    {n.kind === 'follow_request' && (
                      answered[n.id] ? (
                        <p className="mt-2 text-xs text-accent-2">{answered[n.id] === 'accepted' ? t('profile.accept') + ' ✓' : t('profile.decline') + ' ✓'}</p>
                      ) : (
                        <div className="mt-2 flex gap-2" onClick={(e) => e.stopPropagation()}>
                          <button className="btn btn-primary px-3 py-1 text-xs" onClick={() => answer(n, true)}>{t('profile.accept')}</button>
                          <button className="btn btn-ghost px-3 py-1 text-xs" onClick={() => answer(n, false)}>{t('profile.decline')}</button>
                        </div>
                      )
                    )}
                  </div>
                  {!n.read_at && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-accent" />}
                </div>
              ))}
            </div>
          </div>
        </>,
        document.body
      )}
    </>
  )
}
