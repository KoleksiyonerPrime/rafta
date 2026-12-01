import { Hash, Users } from 'lucide-react'
import Avatar from '../Avatar'
import WorkCover from '../WorkCover'
import { conversationDisplay, type Conversation } from '../../lib/chat'

/** Birebirde kişinin fotoğrafı (+ çevrimiçi noktası), grupta ikon, odada eser kapağı */
export default function ChatAvatar({ c, myId, online, size = 'md' }: { c: Conversation; myId: string; online: Set<string>; size?: 'sm' | 'md' }) {
  const dim = size === 'sm' ? 'h-9 w-9' : 'h-11 w-11'
  if (c.kind === 'direct') {
    const { other } = conversationDisplay(c, myId)
    return (
      <span className="relative shrink-0">
        <Avatar profile={other} size="sm" className={size === 'sm' ? '!h-9 !w-9' : '!h-11 !w-11'} />
        {other && online.has(other.id) && <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-emerald-400 ring-2 ring-panel" />}
      </span>
    )
  }
  if (c.kind === 'room' && c.work) {
    return (
      <span className={`relative shrink-0 ${size === 'sm' ? 'w-7' : 'w-8'}`}>
        <WorkCover work={c.work} small />
        <span className="absolute -bottom-1 -right-2 grid h-4 w-4 place-items-center rounded-full bg-accent-2 text-black ring-2 ring-panel"><Hash size={10} strokeWidth={3} /></span>
      </span>
    )
  }
  return (
    <span className={`grid ${dim} shrink-0 place-items-center rounded-full bg-gradient-to-br from-accent/60 to-accent-2/50 text-white`}>
      <Users size={size === 'sm' ? 16 : 18} />
    </span>
  )
}
