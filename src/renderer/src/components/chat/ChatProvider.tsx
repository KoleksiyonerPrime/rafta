import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../../lib/auth'
import { checkAchievements } from '../../lib/achievements'
import { isBlockedLocally } from '../../lib/safety'
import { markNotificationRead } from '../../lib/feed'
import { cleanupMyChatFiles } from '../../lib/chatFiles'
import {
  conversationDisplay, getMessage, joinPresence, myConversations, subscribeAllMessages, subscribeMemberships,
  type Conversation, type Message
} from '../../lib/chat'

interface ChatState {
  conversations: Conversation[] | null
  refresh: () => void
  online: Set<string>
  /** Sohbet ekranında açık olan sohbet (bildirim gösterilmez, okundu sayılır) */
  setActive: (id: string | null) => void
  /** Açık sohbet ekranının yeni/değişen mesajları dinlemesi için */
  onMessage: (cb: (event: 'INSERT' | 'UPDATE', m: Message) => void) => () => void
  unreadTotal: number
  requestCount: number
}

const Ctx = createContext<ChatState | null>(null)

export function ChatProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const { profile } = useAuth()
  const navigate = useNavigate()
  const [conversations, setConversations] = useState<Conversation[] | null>(null)
  const [online, setOnline] = useState<Set<string>>(new Set())
  const active = useRef<string | null>(null)
  const convRef = useRef<Conversation[]>([])
  const bus = useRef(new EventTarget())
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const refresh = useCallback(() => {
    clearTimeout(timer.current)
    // Art arda gelen olayları tek istekte topla
    timer.current = setTimeout(() => {
      myConversations().then((c) => { convRef.current = c; setConversations(c) }).catch(() => setConversations((cur) => cur ?? []))
    }, 150)
  }, [])

  // Süresi dolan kendi dosyalarımı sil (günde bir kez, açılıştan biraz sonra)
  useEffect(() => {
    if (!profile) return
    const id = setTimeout(() => cleanupMyChatFiles(profile.id).catch(() => {}), 20_000)
    return () => clearTimeout(id)
  }, [profile?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!profile) return
    refresh()
    const offMsgs = subscribeAllMessages(profile.id, (event, m) => {
      bus.current.dispatchEvent(new CustomEvent('msg', { detail: { event, m } }))
      refresh()
      if (event === 'INSERT' && m.sender_id === profile.id) checkAchievements() // grup kurma, oda mesajları
      if (event !== 'INSERT' || m.sender_id === profile.id) return
      const conv = convRef.current.find((c) => c.id === m.conversation_id)
      // Odalar ve sessize alınanlar Windows bildirimi göstermez
      if (!conv || conv.muted || conv.kind === 'room' || isBlockedLocally(m.sender_id)) return
      if (active.current === m.conversation_id && document.hasFocus()) return
      const sender = conv.members.find((x) => x.id === m.sender_id)
      const { title } = conversationDisplay(conv, profile.id)
      // Arama kaydı: cevaplanan aramalar için bildirim yok
      if (m.call_id && m.sender_id) {
        const k = conv.kind
        if (k !== 'direct') return
        const sender0 = conv.members.find((x) => x.id === m.sender_id)
        getMessage(m.id).then((full) => {
          if (!full?.call || full.call.answered_at) return
          window.desktop?.notify?.({ title: sender0?.display_name ?? t('chat.newMessage'), body: `📞 ${t('call.log.missed')}`, path: `/chat/${conv.id}`, avatar: sender0?.avatar_url })
        }).catch(() => {})
        return
      }
      const text = m.body ?? (m.work_id ? '📖' : m.post_id ? t('chat.sharedPost') : '')
      window.desktop?.notify?.({
        title: conv.kind === 'group' ? title : sender?.display_name ?? t('chat.newMessage'),
        body: conv.kind === 'group' ? t('chat.messageFrom', { name: sender?.display_name ?? '?', text }) : text,
        path: `/chat/${conv.id}`,
        avatar: sender?.avatar_url
      })
    })
    const offMembers = subscribeMemberships(profile.id, () => { refresh(); checkAchievements() })
    const offPresence = joinPresence(profile.id, setOnline)
    return () => { offMsgs(); offMembers(); offPresence() }
  }, [profile, refresh, t])

  // Windows bildirimine tıklanınca sohbeti aç
  // Zil bildirimiyse tıklanan bildirim okundu sayılır
  useEffect(() => window.desktop?.onNavigate((path, readId) => {
    navigate(path)
    if (readId) markNotificationRead(readId).catch(() => {})
  }), [navigate])

  const { unreadTotal, requestCount } = useMemo(() => {
    let unread = 0
    let requests = 0
    for (const c of conversations ?? []) {
      if (c.my_status === 'request') { requests++; continue }
      if (!c.muted && c.kind !== 'room') unread += c.unread
    }
    return { unreadTotal: unread, requestCount: requests }
  }, [conversations])

  // Tepsi ve görev çubuğu rozeti
  useEffect(() => { window.desktop?.setBadge(unreadTotal + requestCount) }, [unreadTotal, requestCount])

  const setActive = useCallback((id: string | null) => { active.current = id }, [])
  const onMessage = useCallback((cb: (event: 'INSERT' | 'UPDATE', m: Message) => void) => {
    const target = bus.current
    const listener = (e: Event) => { const { event, m } = (e as CustomEvent).detail; cb(event, m) }
    target.addEventListener('msg', listener)
    return () => target.removeEventListener('msg', listener)
  }, [])

  const value: ChatState = { conversations, refresh, online, setActive, onMessage, unreadTotal, requestCount }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useChat(): ChatState {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useChat outside ChatProvider')
  return ctx
}
