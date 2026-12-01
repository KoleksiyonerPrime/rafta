import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Hash, Loader2, MessageCircle, Users } from 'lucide-react'
import Modal from '../Modal'
import SearchPanel from '../SearchPanel'
import PeoplePicker from './PeoplePicker'
import { useChat } from './ChatProvider'
import { useLibraryActions } from '../LibraryActions'
import { errorKey } from '../../lib/api'
import { createGroup, openWorkRoom, startDirect } from '../../lib/chat'
import type { MiniProfile } from '../../lib/feed'
import { ensureWork } from '../../lib/library'

type Tab = 'direct' | 'group' | 'room'

export default function NewChatModal({ onClose, initialTab = 'direct' }: { onClose: () => void; initialTab?: Tab }) {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const { refresh } = useChat()
  const { myEntries } = useLibraryActions()
  const [tab, setTab] = useState<Tab>(initialTab)
  const [groupName, setGroupName] = useState('')
  const [members, setMembers] = useState<MiniProfile[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function go(fn: () => Promise<string>) {
    setBusy(true); setError(null)
    try {
      const id = await fn()
      refresh()
      onClose()
      navigate(`/chat/${id}`)
    } catch (e) {
      setError(t(errorKey(e)))
      setBusy(false)
    }
  }

  const tabs: { key: Tab; icon: typeof Users; label: string }[] = [
    { key: 'direct', icon: MessageCircle, label: t('chat.newDirect') },
    { key: 'group', icon: Users, label: t('chat.newGroup') },
    { key: 'room', icon: Hash, label: t('chat.newRoom') }
  ]

  return (
    <Modal title={t('chat.new')} onClose={onClose} wide>
      <div className="relative flex flex-col gap-4">
        <div className="flex gap-1.5">
          {tabs.map(({ key, icon: Icon, label }) => (
            <button key={key} onClick={() => setTab(key)}
              className={`flex flex-1 items-center justify-center gap-2 rounded-xl border px-3 py-2 text-sm transition ${tab === key ? 'border-accent bg-accent/15' : 'border-line text-muted hover:text-text'}`}>
              <Icon size={15} />{label}
            </button>
          ))}
        </div>

        {tab === 'direct' && <PeoplePicker onPick={(p) => go(() => startDirect(p.id))} />}

        {tab === 'group' && (
          <>
            <input className="input" placeholder={t('chat.groupName')} maxLength={100} value={groupName} onChange={(e) => setGroupName(e.target.value)} />
            <PeoplePicker selected={members}
              onToggle={(p) => setMembers((cur) => (cur.some((x) => x.id === p.id) ? cur.filter((x) => x.id !== p.id) : [...cur, p]))} />
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted">{t('chat.selected', { count: members.length })}</span>
              <button className="btn btn-primary" disabled={!groupName.trim() || members.length === 0 || busy}
                onClick={() => go(() => createGroup(groupName.trim(), members.map((m) => m.id)))}>
                {t('chat.create')}
              </button>
            </div>
          </>
        )}

        {tab === 'room' && (
          <div className="-mx-5 -mb-5 flex h-[50vh] flex-col border-t border-line">
            <SearchPanel myEntries={myEntries} hideManual onManual={() => {}}
              onPick={(w) => go(async () => openWorkRoom((await ensureWork(w, i18n.language)).id))} />
          </div>
        )}

        {error && <p className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
        {busy && <div className="absolute inset-0 grid place-items-center bg-panel/60"><Loader2 className="animate-spin text-accent" /></div>}
      </div>
    </Modal>
  )
}
