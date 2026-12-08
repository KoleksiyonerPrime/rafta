import { useEffect, useRef } from 'react'
import { useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { MessagesSquare } from 'lucide-react'
import ConversationList from '../components/chat/ConversationList'
import ConversationView from '../components/chat/ConversationView'
import { useChat } from '../components/chat/ChatProvider'
import { useIsPhone } from '../lib/useIsPhone'

export default function ChatPage() {
  const { t } = useTranslation()
  const { id } = useParams()
  const { conversations, refresh } = useChat()
  const current = conversations?.find((c) => c.id === id)

  // Yeni açılan sohbet listede henüz yoksa bir kez tazele
  const tried = useRef(new Set<string>())
  useEffect(() => {
    if (id && conversations && !current && !tried.current.has(id)) { tried.current.add(id); refresh() }
  }, [id, conversations, current, refresh])

  // Telefonda tek sütun: liste ya da açık sohbet
  const phone = useIsPhone()
  if (phone && !id) return <div className="flex h-full"><ConversationList /></div>

  return (
    <div className="flex h-full">
      {!phone && <ConversationList />}
      {current ? (
        <ConversationView key={current.id} conversation={current} />
      ) : (
        <div className="grid flex-1 place-items-center text-muted">
          <div className="flex flex-col items-center gap-3">
            <MessagesSquare size={40} strokeWidth={1.3} />
            <p className="text-sm">{id && conversations === null ? t('common.loading') : t('chat.pick')}</p>
          </div>
        </div>
      )}
    </div>
  )
}
