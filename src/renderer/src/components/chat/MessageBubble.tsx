import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { CornerUpLeft, EyeOff, Flag, Lock, Pencil, Phone, PhoneMissed, SmilePlus, Undo2 } from 'lucide-react'
import ReportModal from '../safety/ReportModal'
import { useBlockedIds } from '../../lib/safety'
import Avatar from '../Avatar'
import RichText from '../RichText'
import WorkCover from '../WorkCover'
import ChatAttachment from './ChatAttachment'
import { useLibraryActions } from '../LibraryActions'
import { MESSAGE_REACTIONS, type ChatMember, type Message, type MessageReaction } from '../../lib/chat'
import { getPosts, type FeedPost } from '../../lib/feed'
import { fullDate } from '../../lib/time'

// Sohbette gönderilen paylaşımlar bir kez çekilir
const postCache = new Map<string, Promise<FeedPost | null>>()
function loadPost(id: string) {
  if (!postCache.has(id)) postCache.set(id, getPosts('post', { target: id }).then((p) => p[0] ?? null).catch(() => null))
  return postCache.get(id)!
}

export default function MessageBubble({ m, mine, sender, showHeader, isGroup, replied, repliedSender, myId, spoilerLocked = false, fresh = false, onReply, onEdit, onUnsend, onReact }: {
  m: Message
  mine: boolean
  sender: ChatMember | undefined
  showHeader: boolean
  isGroup: boolean
  replied: Message | null | undefined
  repliedSender: string | undefined
  myId: string
  /** Birlikte okumada henüz bitirmediğim durağın spoiler'ı */
  spoilerLocked?: boolean
  /** Sohbet açıkken yeni geldi: yumuşakça belirsin */
  fresh?: boolean
  onReply: () => void
  onEdit: () => void
  onUnsend: () => void
  onReact: (e: MessageReaction | null) => void
}) {
  const { t, i18n } = useTranslation()
  const { openWork } = useLibraryActions()
  const [picker, setPicker] = useState(false)
  const [post, setPost] = useState<FeedPost | null | undefined>(undefined)
  const [reporting, setReporting] = useState(false)
  const [reveal, setReveal] = useState(false)
  const deleted = !!m.deleted_at
  // Yalnızca fotoğraf: balon rengi olmadan
  const imageOnly = !deleted && m.attachment?.kind === 'image' && (!m.body || !!m.attachment.auto_body) && !m.reply_to
  const blocked = useBlockedIds()
  // Gruplarda engellediğim kişinin mesajları kapalı gelir
  const hidden = !mine && !reveal && !!m.sender_id && blocked.has(m.sender_id)
  const [peek, setPeek] = useState(false)
  const spoiler = spoilerLocked && !peek && !m.deleted_at

  useEffect(() => { if (m.post_id && !hidden) loadPost(m.post_id).then(setPost) }, [m.post_id, hidden])

  const reactions = Object.entries(
    (m.reactions ?? []).reduce<Record<string, string[]>>((acc, r) => { (acc[r.emoji] ??= []).push(r.user_id); return acc }, {})
  )
  const myReaction = m.reactions?.find((r) => r.user_id === myId)?.emoji ?? null
  const time = new Date(m.created_at).toLocaleTimeString(i18n.language, { hour: '2-digit', minute: '2-digit' })

  // Arama kaydı: ortada küçük bir satır
  if (m.call_id) {
    const k = m.call
    const answered = !!k?.answered_at
    const mins = k?.answered_at && k.ended_at ? Math.max(1, Math.round((new Date(k.ended_at).getTime() - new Date(k.answered_at).getTime()) / 60000)) : 0
    return (
      <div className="my-3 flex justify-center">
        <div className={`flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs ${answered ? 'border-line bg-panel-2/60 text-muted' : 'border-red-400/25 bg-red-500/[.07] text-red-200'}`}
          title={fullDate(m.created_at, i18n.language)}>
          {answered ? <Phone size={13} className="text-emerald-300" /> : <PhoneMissed size={13} />}
          <span>{answered ? t('call.log.answered', { count: mins }) : mine ? t('call.log.noAnswer') : t('call.log.missed')}</span>
          <span className="opacity-70">· {time}</span>
        </div>
      </div>
    )
  }

  if (hidden) {
    return (
      <div className={`flex gap-2 ${showHeader ? 'mt-3' : 'mt-0.5'}`}>
        <div className="w-8 shrink-0" />
        <button onClick={() => setReveal(true)} className="rounded-2xl border border-dashed border-line px-3.5 py-1.5 text-xs italic text-muted hover:text-text">
          {t('safety.hiddenMessage')}
        </button>
      </div>
    )
  }

  if (spoiler) {
    return (
      <div className={`flex gap-2 ${showHeader ? 'mt-3' : 'mt-0.5'} ${fresh ? 'msg-in' : ''}`}>
        <div className="w-8 shrink-0">{showHeader && sender && <Avatar profile={sender} size="sm" />}</div>
        <div className="flex flex-col items-start">
          {showHeader && isGroup && <span className="mb-0.5 px-3 text-xs font-medium text-muted"><bdi>{sender?.display_name ?? '?'}</bdi></span>}
          <button onClick={() => { if (confirm(t('readalong.peekConfirm'))) setPeek(true) }} data-testid="ra-spoiler-msg"
            className="flex items-center gap-1.5 rounded-2xl border border-dashed border-accent/50 bg-accent/5 px-3.5 py-1.5 text-xs text-muted hover:text-text">
            <EyeOff size={13} className="text-accent" />{t('readalong.spoilerMsg', { n: m.ra_stop })}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className={`group flex gap-2 ${mine ? 'flex-row-reverse' : ''} ${showHeader ? 'mt-3' : 'mt-0.5'} ${fresh ? 'msg-in' : ''}`}>
      {!mine && (
        <div className="w-8 shrink-0">
          {showHeader && sender && <Link to={`/u/${sender.username}`}><Avatar profile={sender} size="sm" /></Link>}
        </div>
      )}
      <div className={`flex max-w-[70%] flex-col ${mine ? 'items-end' : 'items-start'}`}>
        {showHeader && !mine && isGroup && <span className="mb-0.5 px-3 text-xs font-medium text-muted"><bdi>{sender?.display_name ?? '?'}</bdi></span>}

        <div className="relative">
          <div
            title={fullDate(m.created_at, i18n.language)}
            className={`overflow-hidden rounded-2xl text-[14px] leading-relaxed ${deleted ? 'border border-dashed border-line bg-transparent px-3.5 py-2 italic text-muted'
              : imageOnly ? '' : mine ? 'bg-accent text-white' : 'bg-panel-2'}`}
          >
            {deleted ? t('chat.unsent') : (
              <>
                {m.reply_to && (
                  <div className={`mx-1.5 mt-1.5 rounded-xl border-l-2 px-2.5 py-1.5 text-xs ${mine ? 'border-white/60 bg-white/10' : 'border-accent bg-black/20'}`}>
                    <div className="font-semibold opacity-80"><bdi>{repliedSender ?? '…'}</bdi></div>
                    <div className="line-clamp-2 opacity-80"><bdi>{replied?.deleted_at ? t('chat.unsent') : replied?.body ?? (replied?.work ? `📖 ${replied.work.title}` : '…')}</bdi></div>
                  </div>
                )}
                {m.work && (
                  <button onClick={() => openWork(m.work!)} className={`m-1.5 flex w-64 items-center gap-3 rounded-xl p-2 text-left ${mine ? 'bg-white/10' : 'bg-black/20'}`}>
                    <div className="w-10 shrink-0"><WorkCover work={m.work} small /></div>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium"><bdi>{m.work.title}</bdi></div>
                      <div className="truncate text-xs opacity-70">{t(`type.${m.work.type}`)}{m.work.creators[0] ? ` · ${m.work.creators[0]}` : ''}</div>
                    </div>
                  </button>
                )}
                {m.post_id && (
                  post ? (
                    <Link to={`/post/${post.id}`} className={`m-1.5 block w-72 rounded-xl p-2.5 text-left ${mine ? 'bg-white/10' : 'bg-black/20'}`}>
                      <div className="mb-1 flex items-center gap-1.5 text-xs font-medium">
                        <Avatar profile={post.author} size="sm" className="!h-5 !w-5 !text-[9px]" /><bdi>{post.author.display_name}</bdi>
                      </div>
                      <p className="line-clamp-3 text-xs opacity-90"><bdi>{post.body ?? post.quote_text ?? post.work?.title}</bdi></p>
                    </Link>
                  ) : <div className="m-1.5 w-60 rounded-xl bg-black/20 p-3 text-xs opacity-70">{post === null ? t('feed.unavailable') : '…'}</div>
                )}
                {m.attachment && <ChatAttachment a={m.attachment} mine={mine} />}
                {m.body && !m.attachment?.auto_body && <RichText text={m.body} className={`px-3.5 py-2 ${mine ? '[&_a]:text-white [&_a]:underline' : ''}`} />}
              </>
            )}
          </div>

          {/* Üzerine gelince araçlar: balonun solunda yavaşça belirir, hiçbir şeyi kaydırmaz */}
          {!deleted && (
            <div data-testid="msg-tools"
              className={`absolute right-full top-1/2 z-10 mr-1.5 flex -translate-y-1/2 translate-x-1.5 items-center gap-0.5 whitespace-nowrap rounded-full border border-line/70 bg-panel/95 p-0.5 shadow-lg shadow-black/20 backdrop-blur transition duration-300 ease-out
                ${!mine ? 'max-md:bottom-full max-md:left-0 max-md:right-auto max-md:top-auto max-md:mb-1 max-md:mr-0 max-md:translate-y-0' : ''}
                ${picker ? 'pointer-events-auto translate-x-0 opacity-100' : 'pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:translate-x-0 group-hover:opacity-100 group-hover:delay-75'}`}>
              {mine && <span className="px-1.5 text-[10px] tabular-nums text-muted">{time}</span>}
              <ToolBtn title={t('chat.react')} onClick={() => setPicker((p) => !p)}><SmilePlus size={14} /></ToolBtn>
              <ToolBtn title={t('chat.reply')} onClick={onReply}><CornerUpLeft size={14} /></ToolBtn>
              {mine && m.body && !m.attachment?.auto_body && <ToolBtn title={t('chat.edit')} onClick={onEdit}><Pencil size={13} /></ToolBtn>}
              {mine && <ToolBtn title={t('chat.unsend')} onClick={onUnsend}><Undo2 size={14} /></ToolBtn>}
              {!mine && <ToolBtn title={t('safety.reportMessage')} onClick={() => setReporting(true)}><Flag size={13} /></ToolBtn>}
              {picker && (
                <div className={`anim-pop absolute bottom-full z-20 mb-1 flex gap-0.5 rounded-full border border-line bg-panel p-1 shadow-2xl ${mine ? 'right-0' : 'left-0'}`}
                  onMouseLeave={() => setPicker(false)}>
                  {MESSAGE_REACTIONS.map((r) => (
                    <button key={r} onClick={() => { setPicker(false); onReact(myReaction === r ? null : r) }}
                      className={`grid h-8 w-8 place-items-center rounded-full text-lg transition hover:scale-125 hover:bg-panel-2 ${myReaction === r ? 'bg-accent/20' : ''}`}>{r}</button>
                  ))}
                </div>
              )}
            </div>
          )}
          {/* Karşı tarafın mesajında saat sağda (boş tarafta) belirir */}
          {!deleted && !mine && (
            <span className="pointer-events-none absolute left-full top-1/2 ml-2 -translate-y-1/2 -translate-x-1 whitespace-nowrap text-[10px] tabular-nums text-muted opacity-0 transition duration-300 group-hover:translate-x-0 group-hover:opacity-100 group-hover:delay-75">{time}</span>
          )}
        </div>

        {reactions.length > 0 && !deleted && (
          <div className={`-mt-1 flex items-center gap-1 px-1 ${mine ? 'flex-row-reverse' : ''}`}>
            {reactions.map(([emoji, users]) => (
              <button key={emoji} onClick={() => onReact(myReaction === emoji ? null : (emoji as MessageReaction))}
                className={`flex items-center gap-0.5 rounded-full border px-1.5 py-px text-xs ${users.includes(myId) ? 'border-accent bg-accent/20' : 'border-line bg-panel'}`}>
                {emoji}{users.length > 1 && <span className="text-[10px] text-muted">{users.length}</span>}
              </button>
            ))}
          </div>
        )}
        {!!m.ra_stop && !deleted && <span className="mt-0.5 flex items-center gap-1 px-2 text-[10px] text-muted"><Lock size={10} />{t('readalong.spoilerTag', { n: m.ra_stop })}</span>}
        {m.edited_at && !deleted && <span className="mt-0.5 px-2 text-[10px] text-muted">{t('chat.edited')}</span>}
      </div>
      {reporting && <ReportModal kind="message" id={m.id} onClose={() => setReporting(false)} />}
    </div>
  )
}

function ToolBtn({ title, onClick, children }: { title: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button title={title} onClick={onClick} className="grid h-6 w-6 place-items-center rounded-full text-muted transition hover:bg-panel-2 hover:text-text">
      {children}
    </button>
  )
}
