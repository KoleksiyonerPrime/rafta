import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Crown, Loader2, LogOut, Shield } from 'lucide-react'
import Modal from '../Modal'
import Avatar from '../Avatar'
import PeoplePicker from './PeoplePicker'
import { useChat } from './ChatProvider'
import { useAuth } from '../../lib/auth'
import { errorKey } from '../../lib/api'
import { addGroupMembers, removeGroupMember, renameGroup, setGroupAdmin, type Conversation } from '../../lib/chat'
import type { MiniProfile } from '../../lib/feed'

export default function GroupSettingsModal({ conversation: c, onClose }: { conversation: Conversation; onClose: () => void }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { profile } = useAuth()
  const { refresh } = useChat()
  const [title, setTitle] = useState(c.title ?? '')
  const [adding, setAdding] = useState<MiniProfile[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const isAdmin = c.my_role === 'owner' || c.my_role === 'admin'
  const isOwner = c.my_role === 'owner'

  async function run(fn: () => Promise<unknown>, close = false) {
    setBusy(true); setError(null)
    try { await fn(); refresh(); if (close) onClose() } catch (e) { setError(t(errorKey(e))) } finally { setBusy(false) }
  }

  return (
    <Modal title={t('chat.settings')} onClose={onClose}>
      <div className="flex flex-col gap-5">
        {isAdmin && (
          <div className="flex gap-2">
            <input className="input" maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} />
            <button className="btn btn-ghost shrink-0" disabled={!title.trim() || title === c.title || busy} onClick={() => run(() => renameGroup(c.id, title.trim()))}>
              {t('chat.rename')}
            </button>
          </div>
        )}

        <div>
          <h3 className="mb-2 text-sm font-semibold">{t('chat.members', { count: c.member_count })}</h3>
          <div className="flex flex-col gap-1">
            {c.members.map((m) => (
              <div key={m.id} className="group flex items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-panel-2">
                <Avatar profile={m} size="sm" />
                <div className="min-w-0 flex-1 text-sm">
                  <div className="flex items-center gap-1.5 truncate font-medium">
                    <bdi>{m.display_name}</bdi>
                    {m.role === 'owner' && <Crown size={12} className="text-amber-300" />}
                    {m.role === 'admin' && <Shield size={12} className="text-accent" />}
                  </div>
                  <div className="text-xs text-muted">
                    @{m.username}
                    {m.role !== 'member' && ` · ${t(`chat.${m.role}`)}`}
                    {m.status === 'request' && ` · ${t('chat.invited')}`}
                  </div>
                </div>
                {m.id !== profile?.id && m.role !== 'owner' && (
                  <div className="hidden gap-1 group-hover:flex">
                    {isOwner && (
                      <button className="rounded-lg px-2 py-1 text-xs text-muted hover:bg-line hover:text-text" onClick={() => run(() => setGroupAdmin(c.id, m.id, m.role !== 'admin'))}>
                        {m.role === 'admin' ? t('chat.removeAdmin') : t('chat.makeAdmin')}
                      </button>
                    )}
                    {isAdmin && (
                      <button className="rounded-lg px-2 py-1 text-xs text-red-300 hover:bg-red-500/10" onClick={() => run(() => removeGroupMember(c.id, m.id))}>
                        {t('chat.remove')}
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {isAdmin && (
          <div>
            <h3 className="mb-2 text-sm font-semibold">{t('chat.addMembers')}</h3>
            <PeoplePicker exclude={c.members.map((m) => m.id)} selected={adding}
              onToggle={(p) => setAdding((cur) => (cur.some((x) => x.id === p.id) ? cur.filter((x) => x.id !== p.id) : [...cur, p]))} />
            {adding.length > 0 && (
              <button className="btn btn-primary mt-2 w-full" disabled={busy} onClick={() => run(async () => { await addGroupMembers(c.id, adding.map((a) => a.id)); setAdding([]) })}>
                {t('chat.addMembers')} ({adding.length})
              </button>
            )}
          </div>
        )}

        {error && <p className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}

        <button className="btn self-start text-red-300 hover:bg-red-500/10" disabled={busy}
          onClick={() => { if (confirm(t('chat.leaveConfirm'))) run(async () => { await removeGroupMember(c.id, profile!.id); navigate('/chat') }, true) }}>
          {busy ? <Loader2 size={15} className="animate-spin" /> : <LogOut size={15} />}{t('chat.leaveGroup')}
        </button>
      </div>
    </Modal>
  )
}
