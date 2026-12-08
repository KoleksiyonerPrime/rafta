import { useState } from 'react'
import { NavLink } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { BellOff, Plus } from 'lucide-react'
import ChatAvatar from './ChatAvatar'
import NewChatModal from './NewChatModal'
import { useChat } from './ChatProvider'
import { useAuth } from '../../lib/auth'
import { conversationDisplay, type Conversation } from '../../lib/chat'
import { timeAgo } from '../../lib/time'

export default function ConversationList() {
  const { t, i18n } = useTranslation()
  const { profile } = useAuth()
  const { conversations, online, requestCount } = useChat()
  const [tab, setTab] = useState<'chats' | 'requests'>('chats')
  const [creating, setCreating] = useState(false)
  const me = profile!.id

  const list = (conversations ?? []).filter((c) => (tab === 'requests' ? c.my_status === 'request' : c.my_status === 'active'))

  function preview(c: Conversation): string {
    const m = c.last_message
    if (!m) return c.kind === 'room' ? t('chat.roomMembers', { count: c.member_count }) : ''
    const who = m.sender_id === me ? `${t('chat.you')}: ` : c.kind !== 'direct' ? `${c.members.find((x) => x.id === m.sender_id)?.display_name ?? '?'}: ` : ''
    const text = m.deleted ? t('chat.unsent') : m.call ? (m.call === 'missed' ? `📞 ${t('call.log.missedShort')}` : `📞 ${t('call.log.answeredShort')}`) : m.body ?? (m.work_title ? t('chat.sharedWork', { title: m.work_title }) : m.has_post ? t('chat.sharedPost') : '')
    return who + text
  }

  return (
    <div className="flex h-full w-80 shrink-0 flex-col border-r border-line bg-panel/50 max-md:w-full max-md:border-r-0 max-md:bg-transparent">
      <div className="flex items-center justify-between px-4 pb-3 pt-5">
        <h1 className="text-xl font-semibold">{t('chat.title')}</h1>
        <button onClick={() => setCreating(true)} className="btn btn-primary px-3 py-1.5 text-xs"><Plus size={14} />{t('chat.new')}</button>
      </div>
      <div className="mx-4 mb-2 flex gap-1 rounded-xl bg-panel p-1 text-sm">
        {(['chats', 'requests'] as const).map((x) => (
          <button key={x} onClick={() => setTab(x)}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 transition ${tab === x ? 'bg-panel-2 text-text' : 'text-muted hover:text-text'}`}>
            {t(`chat.${x}`)}
            {x === 'requests' && requestCount > 0 && <span className="rounded-full bg-rose-500 px-1.5 text-[10px] font-semibold text-white">{requestCount}</span>}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto px-2 pb-3">
        {conversations === null ? (
          [0, 1, 2, 3].map((i) => <div key={i} className="m-2 h-14 animate-pulse rounded-xl bg-panel" />)
        ) : list.length === 0 ? (
          <div className="p-6 text-center text-sm text-muted">
            {tab === 'requests' ? t('chat.noRequests') : <><p className="font-medium text-text">{t('chat.empty')}</p><p className="mt-1">{t('chat.emptyHint')}</p></>}
          </div>
        ) : list.map((c) => {
          const { title } = conversationDisplay(c, me)
          const unread = c.unread > 0 && !c.muted
          return (
            <NavLink key={c.id} to={`/chat/${c.id}`}
              className={({ isActive }) => `flex items-center gap-3 rounded-xl px-2.5 py-2.5 transition ${isActive ? 'bg-panel-2' : 'hover:bg-panel-2/50'}`}>
              <ChatAvatar c={c} myId={me} online={online} />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2">
                  <span className={`min-w-0 flex-1 truncate text-sm ${unread ? 'font-semibold' : 'font-medium'}`}>
                    {c.kind === 'room' && <span className="text-muted"># </span>}<bdi>{title}</bdi>
                  </span>
                  {c.last_message && <span className="shrink-0 text-[11px] text-muted">{timeAgo(c.last_message.created_at, i18n.language)}</span>}
                </div>
                <div className="flex items-center gap-2">
                  <span className={`min-w-0 flex-1 truncate text-xs ${unread ? 'text-text' : 'text-muted'}`}><bdi>{preview(c)}</bdi></span>
                  {c.muted && <BellOff size={12} className="shrink-0 text-muted" />}
                  {c.unread > 0 && (
                    <span className={`grid h-5 min-w-5 shrink-0 place-items-center rounded-full px-1.5 text-[10px] font-semibold ${c.muted || c.kind === 'room' ? 'bg-line text-muted' : 'bg-accent text-white'}`}>
                      {c.unread > 99 ? '99+' : c.unread}
                    </span>
                  )}
                </div>
              </div>
            </NavLink>
          )
        })}
      </div>
      {creating && <NewChatModal onClose={() => setCreating(false)} />}
    </div>
  )
}
