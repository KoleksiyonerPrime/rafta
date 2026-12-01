import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { UserPlus } from 'lucide-react'
import { answerFollowRequest, getFollowRequests } from '../lib/api'
import type { Profile } from '../lib/types'
import Avatar from './Avatar'

export default function FollowRequests({ onChange }: { onChange: () => void }) {
  const { t } = useTranslation()
  const [requests, setRequests] = useState<Profile[]>([])

  useEffect(() => { getFollowRequests().then(setRequests).catch(() => {}) }, [])
  if (requests.length === 0) return null

  async function answer(id: string, accept: boolean) {
    await answerFollowRequest(id, accept)
    setRequests((r) => r.filter((p) => p.id !== id))
    onChange()
  }

  return (
    <div className="card">
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold"><UserPlus size={16} />{t('profile.requests', { count: requests.length })}</h3>
      <div className="flex flex-col gap-2">
        {requests.map((p) => (
          <div key={p.id} className="flex items-center gap-3">
            <Avatar profile={p} size="sm" />
            <div className="min-w-0 flex-1 text-sm">
              <div className="truncate font-medium">{p.display_name}</div>
              <div className="truncate text-xs text-muted">@{p.username}</div>
            </div>
            <button className="btn btn-primary px-3 py-1.5 text-xs" onClick={() => answer(p.id, true)}>{t('profile.accept')}</button>
            <button className="btn btn-ghost px-3 py-1.5 text-xs" onClick={() => answer(p.id, false)}>{t('profile.decline')}</button>
          </div>
        ))}
      </div>
    </div>
  )
}
