import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Ban, BellOff, Bell, Flag, MoreHorizontal } from 'lucide-react'
import ReportModal from './ReportModal'
import { blockUser, muteUser, unblockUser } from '../../lib/safety'

/** Profil başlığındaki "…" menüsü: sessize al, engelle, şikayet et */
export default function UserMenu({ userId, name, blocked, muted, onChange }: {
  userId: string; name: string; blocked: boolean; muted: boolean; onChange: () => void
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [reporting, setReporting] = useState(false)
  const item = 'flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-sm hover:bg-panel-2'

  async function toggleBlock() {
    setOpen(false)
    if (blocked) { await unblockUser(userId); onChange(); return }
    if (!confirm(t('safety.blockConfirm', { name }))) return
    await blockUser(userId); onChange()
  }

  return (
    <div className="relative">
      <button className="btn btn-ghost px-2.5" onClick={() => setOpen((o) => !o)} title={t('safety.more')}><MoreHorizontal size={16} /></button>
      {open && (
        <div className="anim-pop absolute right-0 top-full z-30 mt-1.5 w-56 overflow-hidden rounded-xl border border-line bg-panel shadow-xl" onMouseLeave={() => setOpen(false)}>
          {!blocked && (
            <button className={item} onClick={() => { setOpen(false); muteUser(userId, !muted).then(onChange) }}>
              {muted ? <Bell size={15} /> : <BellOff size={15} />}{muted ? t('safety.unmute') : t('safety.mute')}
            </button>
          )}
          <button className={`${item} ${blocked ? '' : 'text-red-300'}`} onClick={toggleBlock}>
            <Ban size={15} />{blocked ? t('safety.unblock') : t('safety.block')}
          </button>
          <button className={`${item} text-red-300`} onClick={() => { setOpen(false); setReporting(true) }}>
            <Flag size={15} />{t('safety.reportUser')}
          </button>
        </div>
      )}
      {reporting && <ReportModal kind="user" id={userId} onClose={() => setReporting(false)} />}
    </div>
  )
}
