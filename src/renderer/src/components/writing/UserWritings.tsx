import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Feather } from 'lucide-react'
import WritingCard from './WritingCard'
import { listWritings, type Writing } from '../../lib/writing'

/** Profildeki "Yazıları" sekmesi */
export default function UserWritings({ userId, isMe }: { userId: string; isMe: boolean }) {
  const { t } = useTranslation()
  const [items, setItems] = useState<Writing[] | null>(null)
  useEffect(() => { listWritings('user', { target: userId, limit: 50 }).then(setItems).catch(() => setItems([])) }, [userId])
  if (items === null) return <div className="grid gap-4 lg:grid-cols-2">{[0, 1].map((i) => <div key={i} className="h-44 animate-pulse rounded-[1.25rem] bg-panel" />)}</div>
  const shown = isMe ? items : items.filter((w) => w.published_at)
  if (!shown.length) {
    return (
      <div className="card flex items-center gap-4 text-sm text-muted">
        <Feather className="shrink-0 text-accent" />
        <span className="flex-1">{isMe ? t('writing.profileEmptyMe') : t('writing.profileEmpty')}</span>
        {isMe && <Link to="/write" className="btn btn-primary py-1.5 text-xs">{t('writing.startWriting')}</Link>}
      </div>
    )
  }
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {shown.map((w) => <WritingCard key={w.id} w={w} to={isMe && !w.published_at ? `/write/${w.id}` : undefined} />)}
    </div>
  )
}
