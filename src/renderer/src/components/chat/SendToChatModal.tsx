import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Loader2 } from 'lucide-react'
import Modal from '../Modal'
import ChatAvatar from './ChatAvatar'
import { useChat } from './ChatProvider'
import { useAuth } from '../../lib/auth'
import { conversationDisplay, sendMessage } from '../../lib/chat'

/** Bir paylaşımı veya eseri seçilen sohbetlere gönder */
export default function SendToChatModal({ postId, workId, onClose }: { postId?: string; workId?: string; onClose: () => void }) {
  const { t } = useTranslation()
  const { profile } = useAuth()
  const { conversations, online, refresh } = useChat()
  const [sent, setSent] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState<string | null>(null)
  const list = (conversations ?? []).filter((c) => c.my_status === 'active').slice(0, 30)

  async function send(id: string) {
    setBusy(id)
    try {
      await sendMessage({ conversation_id: id, post_id: postId, work_id: workId })
      setSent((s) => new Set(s).add(id))
      refresh()
    } finally {
      setBusy(null)
    }
  }

  return (
    <Modal title={t('chat.sendToChat')} onClose={onClose}>
      {list.length === 0 ? <p className="text-sm text-muted">{t('chat.empty')}</p> : (
        <div className="flex flex-col gap-1">
          {list.map((c) => (
            <div key={c.id} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-panel-2">
              <ChatAvatar c={c} myId={profile!.id} online={online} size="sm" />
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{c.kind === 'room' && '# '}<bdi>{conversationDisplay(c, profile!.id).title}</bdi></span>
              {sent.has(c.id) ? (
                <span className="flex items-center gap-1 text-xs text-accent-2"><Check size={14} />{t('chat.sentTo')}</span>
              ) : (
                <button className="btn btn-primary px-3 py-1 text-xs" disabled={busy !== null} onClick={() => send(c.id)}>
                  {busy === c.id && <Loader2 size={12} className="animate-spin" />}{t('chat.send')}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </Modal>
  )
}
