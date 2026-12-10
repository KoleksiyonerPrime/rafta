import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Bell, BellOff, BookPlus, CheckCheck, EyeOff, FileText, Hash, Loader2, LogOut, Paperclip, Pencil, Send, Settings, Upload, X } from 'lucide-react'
import ChatAvatar from './ChatAvatar'
import MessageBubble from './MessageBubble'
import GroupSettingsModal from './GroupSettingsModal'
import { CallButton } from '../call/CallUI'
import { callsSupported } from '../../lib/platform'
import { dmBlocked, unblockUser, useBlockedIds } from '../../lib/safety'
import { useChat } from './ChatProvider'
import MentionInput, { type MentionInputHandle } from '../MentionInput'
import WorkPicker from '../WorkPicker'
import { useLibraryActions } from '../LibraryActions'
import { useAuth } from '../../lib/auth'
import { errorKey } from '../../lib/api'
import {
  answerRequest, conversationDisplay, editMessage, getMessage, getMessages, leaveRoom, markRead, reactToMessage,
  sendMessage, setMuted, subscribeConversationExtras, typingChannel, unsendMessage, type ChatMember, type Conversation, type Message
} from '../../lib/chat'
import { supabase } from '../../lib/supabase'
import { ChatFileError, formatSize, prepareChatFile, removeChatFile, uploadChatFile, type PreparedFile } from '../../lib/chatFiles'
import type { MiniProfile } from '../../lib/feed'
import { getWork } from '../../lib/library'
import { useReadAlongHub } from '../readalong/ReadAlongHub'

const PAGE = 50
const MAX_PENDING = 10

/** Gönderilmeyi bekleyen ek (seçilince hemen hazırlanır: küçültme, boyut kontrolü) */
interface Pending { id: number; name: string; preview: string | null; ready?: PreparedFile; error?: string }
let pendingSeq = 0

export default function ConversationView({ conversation: c }: { conversation: Conversation }) {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const { profile } = useAuth()
  const me = profile!
  const { refresh, online, setActive, onMessage } = useChat()
  const { openWork } = useLibraryActions()
  const [messages, setMessages] = useState<Message[] | null>(null)
  const [hasMore, setHasMore] = useState(false)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [text, setText] = useState('')
  const [replyTo, setReplyTo] = useState<Message | null>(null)
  const [editing, setEditing] = useState<Message | null>(null)
  const [typing, setTyping] = useState<Record<string, { user: MiniProfile; until: number }>>({})
  const [picking, setPicking] = useState(false)
  const [settings, setSettings] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState<Pending[]>([])
  const [sending, setSending] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [spoiler, setSpoiler] = useState(false)
  // Sohbet açıldıktan sonra gelen mesajlar animasyonla belirir
  const openedAt = useRef(0)
  const fileInput = useRef<HTMLInputElement>(null)
  const dragDepth = useRef(0)
  const scroller = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const prevHeight = useRef<number | null>(null)
  const input = useRef<MentionInputHandle>(null)
  const typingRef = useRef<ReturnType<typeof typingChannel> | null>(null)

  const isRequest = c.my_status === 'request'
  const { title, other } = conversationDisplay(c, me.id)
  // Birebir sohbette engel varsa yazma alanı kapanır
  const blockedIds = useBlockedIds()
  const [blockedDm, setBlockedDm] = useState(false)
  const iBlocked = c.kind === 'direct' && !!other && blockedIds.has(other.id)
  useEffect(() => {
    if (c.kind !== 'direct') { setBlockedDm(false); return }
    let alive = true
    dmBlocked(c.id).then((b) => alive && setBlockedDm(b)).catch(() => {})
    return () => { alive = false }
  }, [c.id, c.kind, iBlocked])
  // Kalabalık odalarda üye listesi 50 kişiyle sınırlı: listede olmayan gönderenlerin profilini ayrıca çek
  const [extraSenders, setExtraSenders] = useState<Map<string, ChatMember>>(new Map())
  const memberById = useMemo(() => {
    const map = new Map(extraSenders)
    for (const m of c.members) map.set(m.id, m)
    return map
  }, [c.members, extraSenders])
  useEffect(() => {
    const missing = [...new Set((messages ?? []).map((m) => m.sender_id).filter((id): id is string => !!id && !memberById.has(id)))]
    if (!missing.length) return
    supabase.from('profiles').select('id, username, display_name, avatar_url').in('id', missing).then(({ data }) => {
      if (!data?.length) return
      setExtraSenders((cur) => {
        const next = new Map(cur)
        for (const p of data) next.set(p.id, { ...p, role: 'member', status: 'active', last_read_at: null })
        return next
      })
    })
  }, [messages, memberById])

  // Birlikte okuma: birebir ve grup sohbetlerinde (oda, istek ve engelde yok)
  const raAllowed = (c.kind === 'direct' || c.kind === 'group') && !isRequest && !blockedDm
  const hub = useReadAlongHub({ conversationId: raAllowed ? c.id : null })
  const raStop = spoiler ? hub.spoilerStop : null
  useEffect(() => { if (!hub.spoilerStop) setSpoiler(false) }, [hub.spoilerStop])
  /** Bu mesaj okumadığım bir durağın spoiler'ı mı? */
  const raLocked = (m: Message) => {
    const ra = hub.ra
    return !!m.ra_stop && m.sender_id !== me.id && !!ra && ra.status === 'active' && m.created_at >= ra.created_at && hub.myDone < m.ra_stop
  }

  const read = useCallback(() => {
    if (!isRequest && document.hasFocus()) markRead(c.id).then(refresh).catch(() => {})
  }, [c.id, isRequest, refresh])

  // Sohbet açılınca mesajları yükle
  useEffect(() => {
    setMessages(null); setReplyTo(null); setEditing(null); setText(''); setError(null); setSpoiler(false)
    setPending((cur) => { cur.forEach((p) => p.preview && URL.revokeObjectURL(p.preview)); return [] })
    stick.current = true
    openedAt.current = Date.now()
    setActive(c.id)
    getMessages(c.id, undefined, PAGE).then((m) => { setMessages(m); setHasMore(m.length === PAGE) }).catch(() => setMessages([]))
    read()
    return () => setActive(null)
  }, [c.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Anlık: yeni/düzenlenen mesajlar
  useEffect(() => onMessage(async (event, m) => {
    if (m.conversation_id !== c.id) return
    if (event === 'INSERT') {
      const full = m.work_id ? (await getMessage(m.id)) ?? m : { ...m, reactions: [] }
      setMessages((cur) => (cur && !cur.some((x) => x.id === m.id) ? [...cur, full] : cur))
      if (m.sender_id) setTyping((ty) => { const n = { ...ty }; delete n[m.sender_id!]; return n })
      read()
    } else {
      setMessages((cur) => cur?.map((x) => (x.id === m.id ? { ...x, ...m, work: m.work_id ? x.work : null } : x)) ?? null)
    }
  }), [c.id, onMessage, read])

  // Anlık: tepkiler ve okundu bilgisi
  useEffect(() => subscribeConversationExtras(
    me.id,
    c.id,
    () => getMessages(c.id, undefined, PAGE).then((fresh) => {
      const byId = new Map(fresh.map((f) => [f.id, f.reactions]))
      setMessages((cur) => cur?.map((x) => (byId.has(x.id) ? { ...x, reactions: byId.get(x.id) } : x)) ?? null)
    }),
    refresh
  ), [me.id, c.id, refresh])

  // "yazıyor…"
  useEffect(() => {
    const ch = typingChannel(c.id, me, (user) => setTyping((ty) => ({ ...ty, [user.id]: { user, until: Date.now() + 3500 } })))
    typingRef.current = ch
    const tick = setInterval(() => setTyping((ty) => {
      const now = Date.now()
      const alive = Object.fromEntries(Object.entries(ty).filter(([, v]) => v.until > now))
      return Object.keys(alive).length === Object.keys(ty).length ? ty : alive
    }), 1000)
    return () => { ch.close(); clearInterval(tick) }
  }, [c.id, me])

  // Pencereye dönünce okundu say
  useEffect(() => { window.addEventListener('focus', read); return () => window.removeEventListener('focus', read) }, [read])

  // Kaydırma: altta ise altta kal; eski mesaj yüklenince konumu koru
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    if (prevHeight.current !== null) {
      el.scrollTop = el.scrollHeight - prevHeight.current
      prevHeight.current = null
    } else if (stick.current) {
      el.scrollTop = el.scrollHeight
    }
  }, [messages])

  function onScroll() {
    const el = scroller.current!
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120
    if (el.scrollTop < 80 && hasMore && !loadingOlder) loadOlder()
  }

  async function loadOlder() {
    if (!messages?.length) return
    setLoadingOlder(true)
    prevHeight.current = scroller.current!.scrollHeight
    const older = await getMessages(c.id, messages[0].created_at, PAGE).catch(() => [])
    setHasMore(older.length === PAGE)
    setMessages((cur) => [...older, ...(cur ?? [])])
    setLoadingOlder(false)
  }

  function fileError(e: unknown): string {
    if (e instanceof ChatFileError) return t(`chat.file.${e.code}`)
    return t('chat.file.uploadFailed')
  }

  function addFiles(list: FileList | File[]) {
    const files = [...list]
    if (!files.length || editing) return
    setError(null)
    setPending((cur) => {
      const room = MAX_PENDING - cur.length
      if (files.length > room) setError(t('chat.file.tooMany', { count: MAX_PENDING }))
      const added = files.slice(0, Math.max(0, room)).map((f) => {
        const p: Pending = { id: ++pendingSeq, name: f.name || 'dosya', preview: f.type.startsWith('image/') ? URL.createObjectURL(f) : null }
        prepareChatFile(f).then(
          (ready) => setPending((x) => x.map((y) => (y.id === p.id ? { ...y, ready } : y))),
          (e) => setPending((x) => x.map((y) => (y.id === p.id ? { ...y, error: fileError(e) } : y)))
        )
        return p
      })
      return [...cur, ...added]
    })
    input.current?.focus()
  }

  function dropPending(id: number) {
    setPending((cur) => cur.filter((p) => { if (p.id === id && p.preview) URL.revokeObjectURL(p.preview); return p.id !== id }))
  }

  async function sendFiles(body: string) {
    const ready = pending.filter((p) => p.ready)
    setSending(true)
    let caption = body
    let reply = replyTo?.id
    let sentAny = false
    try {
      for (const p of ready) {
        const f = p.ready!
        const att = await uploadChatFile(c.id, me.id, f)
        const auto = !caption
        let sent: Message
        try {
          sent = await sendMessage({
            conversation_id: c.id,
            body: caption || (f.kind === 'image' ? t('chat.file.photoBody') : `📎 ${f.name}`),
            reply_to: reply,
            attachment: { ...att, auto_body: auto },
            ra_stop: raStop
          })
        } catch (e) {
          removeChatFile(att.path).catch(() => {})
          throw e
        }
        caption = ''; reply = undefined; sentAny = true
        dropPending(p.id)
        setMessages((cur) => (cur && !cur.some((x) => x.id === sent.id) ? [...cur, sent] : cur))
      }
      // Hatalı ekler (çok büyük vb.) listede kalır, gerisi gitti
      setText(''); setReplyTo(null)
      refresh()
    } catch (e) {
      setError(e instanceof ChatFileError ? fileError(e) : errorKey(e) === 'errors.generic' ? t('chat.file.uploadFailed') : t(errorKey(e)))
      if (sentAny) { setText(''); setReplyTo(null); refresh() }
    } finally {
      setSending(false)
    }
  }

  const preparing = pending.some((p) => !p.ready && !p.error)
  const readyCount = pending.filter((p) => p.ready).length

  async function submit() {
    const body = text.trim()
    if (sending) return
    if (!editing && pending.length) {
      if (preparing) return
      if (readyCount) {
        setError(null)
        stick.current = true
        await sendFiles(body)
        return
      }
    }
    if (!body) return
    setError(null)
    stick.current = true
    try {
      if (editing) {
        await editMessage(editing.id, body)
        setMessages((cur) => cur?.map((x) => (x.id === editing.id ? { ...x, body, edited_at: new Date().toISOString() } : x)) ?? null)
        setEditing(null)
      } else {
        const sent = await sendMessage({ conversation_id: c.id, body, reply_to: replyTo?.id, ra_stop: raStop })
        setMessages((cur) => (cur && !cur.some((x) => x.id === sent.id) ? [...cur, sent] : cur))
        setReplyTo(null)
      }
      setText('')
      refresh()
    } catch (e) {
      setError(t(errorKey(e)))
    }
  }

  async function sendWork(workId: string) {
    setPicking(false)
    stick.current = true
    try {
      const sent = await sendMessage({ conversation_id: c.id, work_id: workId, reply_to: replyTo?.id })
      setMessages((cur) => (cur && !cur.some((x) => x.id === sent.id) ? [...cur, sent] : cur))
      setReplyTo(null)
      refresh()
    } catch (e) {
      setError(t(errorKey(e)))
    }
  }

  function startEdit(m: Message) {
    setEditing(m); setReplyTo(null); setText(m.body ?? '')
    input.current?.focus()
  }

  async function react(m: Message, emoji: Parameters<typeof reactToMessage>[1]) {
    const reactions = (m.reactions ?? []).filter((r) => r.user_id !== me.id)
    if (emoji) reactions.push({ user_id: me.id, emoji })
    setMessages((cur) => cur?.map((x) => (x.id === m.id ? { ...x, reactions } : x)) ?? null)
    await reactToMessage(m.id, emoji).catch(() => {})
  }

  async function unsend(m: Message) {
    if (!confirm(t('chat.unsendConfirm'))) return
    await unsendMessage(m.id)
    // Geri alınan mesajın dosyası da silinir (silinemezse günlük temizlik yakalar)
    if (m.attachment && m.sender_id === me.id) removeChatFile(m.attachment.path).catch(() => {})
    setMessages((cur) => cur?.map((x) => (x.id === m.id ? { ...x, body: null, work_id: null, work: null, post_id: null, attachment: null, deleted_at: new Date().toISOString() } : x)) ?? null)
    refresh()
  }

  async function answer(accept: boolean) {
    await answerRequest(c.id, accept)
    refresh()
    if (!accept) navigate('/chat')
  }

  // Okundu bilgisi: son mesajımı kimler gördü?
  const lastMine = [...(messages ?? [])].reverse().find((m) => m.sender_id === me.id && !m.deleted_at)
  const lastMessage = messages?.[messages.length - 1]
  const seenBy = lastMine && lastMessage?.id === lastMine.id
    ? c.members.filter((m) => m.id !== me.id && m.status === 'active' && m.last_read_at && m.last_read_at >= lastMine.created_at)
    : []

  const typingNames = Object.values(typing).map((x) => x.user.display_name ?? x.user.username)
  const subtitle = typingNames.length
    ? t('chat.typing', { name: typingNames.join(', ') })
    : c.kind === 'direct' ? (other && online.has(other.id) ? t('chat.online') : `@${other?.username ?? ''}`)
    : c.kind === 'room' ? t('chat.roomMembers', { count: c.member_count })
    : t('chat.members', { count: c.member_count })

  const dayLabel = (iso: string) => {
    const d = new Date(iso)
    const today = new Date(); today.setHours(0, 0, 0, 0)
    const diff = Math.round((today.getTime() - new Date(d).setHours(0, 0, 0, 0)) / 86400000)
    if (diff === 0) return t('chat.today')
    if (diff === 1) return t('chat.yesterday')
    return d.toLocaleDateString(i18n.language, { day: 'numeric', month: 'long', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' })
  }

  const canAttach = !isRequest && !blockedDm && !editing
  const hasFiles = (e: React.DragEvent) => e.dataTransfer.types.includes('Files')

  return (
    <div className="relative flex min-w-0 flex-1 flex-col"
      onDragEnter={(e) => { if (!canAttach || !hasFiles(e)) return; e.preventDefault(); dragDepth.current++; setDragging(true) }}
      onDragOver={(e) => { if (canAttach && hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' } }}
      onDragLeave={() => { if (dragDepth.current > 0 && --dragDepth.current === 0) setDragging(false) }}
      onDrop={(e) => {
        if (!canAttach || !hasFiles(e)) return
        e.preventDefault(); dragDepth.current = 0; setDragging(false)
        addFiles(e.dataTransfer.files)
      }}>
      {dragging && (
        <div className="pointer-events-none absolute inset-3 z-30 grid place-items-center rounded-2xl border-2 border-dashed border-accent bg-bg/80 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-2 text-sm font-medium text-accent-2"><Upload size={26} />{t('chat.file.dropHere')}</div>
        </div>
      )}
      {/* Başlık */}
      <header className="flex items-center gap-3 border-b border-line px-5 py-3 max-md:px-3 max-md:pt-[calc(var(--safe-top)+12px)]">
        {/* Telefonda sohbet listesine dönüş */}
        <Link to="/chat" aria-label={t('chat.title')} className="-ml-1 rounded-full p-1.5 text-muted md:hidden"><ArrowLeft size={20} /></Link>
        <ChatAvatar c={c} myId={me.id} online={online} size="sm" />
        <div className="min-w-0 flex-1">
          {c.kind === 'direct' && other ? (
            <Link to={`/u/${other.username}`} className="block truncate font-semibold hover:underline"><bdi>{title}</bdi></Link>
          ) : c.kind === 'room' && c.work ? (
            <button onClick={() => getWork(c.work!.id).then(openWork).catch(() => {})}
              className="flex items-center gap-1 truncate font-semibold hover:underline"><Hash size={15} className="text-accent-2" /><bdi>{title}</bdi></button>
          ) : <div className="truncate font-semibold"><bdi>{title}</bdi></div>}
          <div className={`truncate text-xs ${typingNames.length ? 'text-accent-2' : 'text-muted'}`}>{subtitle}</div>
        </div>
        {hub.button}
        {callsSupported && !isRequest && !blockedDm && <CallButton c={c} />}
        {!isRequest && (
          <button title={c.muted ? t('chat.unmute') : t('chat.mute')} onClick={() => setMuted(c.id, !c.muted).then(refresh)}
            className="rounded-lg p-2 text-muted hover:bg-panel-2 hover:text-text">{c.muted ? <BellOff size={17} /> : <Bell size={17} />}</button>
        )}
        {c.kind === 'group' && !isRequest && (
          <button title={t('chat.settings')} onClick={() => setSettings(true)} className="rounded-lg p-2 text-muted hover:bg-panel-2 hover:text-text"><Settings size={17} /></button>
        )}
        {c.kind === 'room' && (
          <button title={t('chat.leaveRoom')} onClick={() => { if (confirm(t('chat.leaveConfirm'))) leaveRoom(c.id).then(() => { refresh(); navigate('/chat') }) }}
            className="rounded-lg p-2 text-muted hover:bg-panel-2 hover:text-red-300"><LogOut size={17} /></button>
        )}
      </header>
      {hub.banner}

      {/* Mesajlar */}
      <div ref={scroller} onScroll={onScroll} className="flex-1 overflow-y-auto px-5 py-4 md:pl-14">
        {loadingOlder && <div className="py-2 text-center"><Loader2 size={16} className="inline animate-spin text-muted" /></div>}
        {!hasMore && c.kind === 'room' && c.work && (
          <div className="mx-auto mb-6 max-w-md rounded-2xl border border-line bg-panel p-4 text-center text-sm text-muted">
            {t('chat.roomIntro', { title: c.work.title })}
          </div>
        )}
        {messages === null ? (
          <div className="grid h-full place-items-center"><Loader2 className="animate-spin text-muted" /></div>
        ) : messages.map((m, i) => {
          const prev = messages[i - 1]
          const newDay = !prev || new Date(prev.created_at).toDateString() !== new Date(m.created_at).toDateString()
          const showHeader = newDay || !prev || prev.sender_id !== m.sender_id || new Date(m.created_at).getTime() - new Date(prev.created_at).getTime() > 5 * 60000
          const replied = m.reply_to ? messages.find((x) => x.id === m.reply_to) : undefined
          return (
            <Fragment key={m.id}>
              {newDay && (
                <div className="my-4 flex items-center gap-3 text-[11px] font-medium text-muted">
                  <div className="h-px flex-1 bg-line" />{dayLabel(m.created_at)}<div className="h-px flex-1 bg-line" />
                </div>
              )}
              <MessageBubble
                m={m}
                mine={m.sender_id === me.id}
                sender={m.sender_id ? memberById.get(m.sender_id) : undefined}
                showHeader={showHeader}
                isGroup={c.kind !== 'direct'}
                replied={replied}
                repliedSender={replied ? (replied.sender_id === me.id ? t('chat.you') : memberById.get(replied.sender_id ?? '')?.display_name ?? undefined) : undefined}
                myId={me.id}
                spoilerLocked={raLocked(m)}
                fresh={new Date(m.created_at).getTime() > openedAt.current}
                onReply={() => { setReplyTo(m); setEditing(null); input.current?.focus() }}
                onEdit={() => startEdit(m)}
                onUnsend={() => unsend(m)}
                onReact={(e) => react(m, e)}
              />
            </Fragment>
          )
        })}
        {seenBy.length > 0 && (
          <div className="mt-1 flex items-center justify-end gap-1 pr-1 text-[11px] text-accent-2">
            <CheckCheck size={13} />{c.kind === 'direct' ? t('chat.seen') : t('chat.seenBy', { count: seenBy.length })}
          </div>
        )}
      </div>

      {/* İstek / davet şeridi ya da yazma alanı */}
      {isRequest ? (
        <div className="border-t border-line bg-panel px-5 py-4">
          <p className="mb-3 text-sm text-muted">
            {c.kind === 'direct' ? t('chat.requestBanner', { name: other?.display_name ?? '' }) : t('chat.groupInvite')}
          </p>
          <div className="flex gap-2">
            <button className="btn btn-primary" onClick={() => answer(true)}>{t('chat.accept')}</button>
            <button className="btn btn-ghost" onClick={() => answer(false)}>{t('chat.decline')}</button>
          </div>
        </div>
      ) : blockedDm ? (
        <div className="flex items-center gap-3 border-t border-line bg-panel px-5 py-4 text-sm text-muted">
          <span className="flex-1">{iBlocked ? t('safety.dmYouBlocked', { name: other?.display_name ?? '' }) : t('safety.dmUnavailable')}</span>
          {iBlocked && other && <button className="btn btn-ghost" onClick={() => unblockUser(other.id).then(() => setBlockedDm(false)).catch(() => {})}>{t('safety.unblock')}</button>}
        </div>
      ) : (
        <div className="border-t border-line px-5 py-3 max-md:px-3 max-md:pb-[calc(var(--safe-bottom)+12px)]">
          {(replyTo || editing) && (
            <div className="mb-2 flex items-center gap-2 rounded-xl bg-panel-2 px-3 py-2 text-xs">
              {editing ? <Pencil size={13} className="text-accent" /> : <span className="h-6 w-0.5 rounded bg-accent" />}
              <div className="min-w-0 flex-1">
                <div className="font-medium">
                  {editing ? t('chat.editing') : t('chat.replyingTo', { name: replyTo!.sender_id === me.id ? t('chat.you') : memberById.get(replyTo!.sender_id ?? '')?.display_name ?? '' })}
                </div>
                {replyTo && <div className="truncate text-muted"><bdi>{replyTo.body ?? (replyTo.work ? `📖 ${replyTo.work.title}` : '…')}</bdi></div>}
              </div>
              <button onClick={() => { setReplyTo(null); if (editing) { setEditing(null); setText('') } }} className="p-1 text-muted hover:text-text"><X size={14} /></button>
            </div>
          )}
          {pending.length > 0 && (
            <div className="mb-2 flex gap-2 overflow-x-auto pb-1">
              {pending.map((p) => (
                <div key={p.id} title={p.error ?? p.name}
                  className={`relative flex h-16 shrink-0 items-center gap-2 overflow-hidden rounded-xl border ${p.error ? 'border-red-400/50 bg-red-500/10' : 'border-line bg-panel-2'} ${p.preview && !p.error ? 'w-16' : 'w-48 px-2.5'}`}>
                  {p.preview && !p.error ? (
                    <img src={p.preview} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <>
                      <FileText size={18} className={`shrink-0 ${p.error ? 'text-red-300' : 'text-accent-2'}`} />
                      <div className="min-w-0 text-xs">
                        <div className="truncate font-medium"><bdi>{p.name}</bdi></div>
                        <div className={`truncate ${p.error ? 'text-red-300' : 'text-muted'}`}>{p.error ?? (p.ready ? formatSize(p.ready.blob.size) : '…')}</div>
                      </div>
                    </>
                  )}
                  {((!p.ready && !p.error) || (sending && p.ready)) && (
                    <div className="absolute inset-0 grid place-items-center bg-black/40"><Loader2 size={16} className="animate-spin text-white" /></div>
                  )}
                  {!sending && (
                    <button onClick={() => dropPending(p.id)} title={t('common.remove')}
                      className="absolute right-0.5 top-0.5 grid h-5 w-5 place-items-center rounded-full bg-black/60 text-white hover:bg-black/80"><X size={12} /></button>
                  )}
                </div>
              ))}
            </div>
          )}
          <input ref={fileInput} type="file" multiple hidden onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = '' }} />
          <div className="flex items-end gap-2">
            <button title={t('chat.file.attach')} onClick={() => fileInput.current?.click()} disabled={!!editing || sending}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-muted hover:bg-panel-2 hover:text-text disabled:opacity-40">
              <Paperclip size={19} />
            </button>
            <button title={t('chat.attachWork')} onClick={() => setPicking(true)} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-muted hover:bg-panel-2 hover:text-text">
              <BookPlus size={19} />
            </button>
            {hub.spoilerStop && !editing && (
              <button title={spoiler ? t('readalong.spoilerOn', { n: hub.spoilerStop }) : t('readalong.spoilerOff', { n: hub.spoilerStop })}
                onClick={() => setSpoiler((s) => !s)} data-testid="ra-spoiler"
                className={`grid h-10 w-10 shrink-0 place-items-center rounded-full transition ${spoiler ? 'bg-accent/20 text-accent' : 'text-muted hover:bg-panel-2 hover:text-text'}`}>
                <EyeOff size={18} />
              </button>
            )}
            <div className="min-w-0 flex-1 rounded-2xl border border-line bg-panel-2 px-4 focus-within:border-accent"
              onPaste={(e) => { if (canAttach && e.clipboardData.files.length) { e.preventDefault(); addFiles(e.clipboardData.files) } }}>
              <MentionInput
                ref={input}
                value={text}
                onChange={setText}
                onSubmit={submit}
                singleLine
                autoFocus
                maxLength={4000}
                placeholder={raStop ? t('readalong.spoilerPlaceholder', { n: raStop }) : t('chat.placeholder')}
                className="max-h-40 py-2.5 text-sm"
                onTyping={() => typingRef.current?.ping()}
                onEmptyArrowUp={() => { if (lastMine?.body) startEdit(lastMine) }}
                onEscape={() => { setReplyTo(null); if (editing) { setEditing(null); setText('') } }}
              />
            </div>
            <button onClick={submit} disabled={sending || (!editing && preparing) || (!text.trim() && (!!editing || !readyCount))} title={t('chat.send')}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-accent text-white transition disabled:opacity-40">
              {sending ? <Loader2 size={17} className="animate-spin" /> : <Send size={17} />}
            </button>
          </div>
          {error && <p className="mt-1 text-xs text-red-300">{error}</p>}
        </div>
      )}

      {picking && <WorkPicker onClose={() => setPicking(false)} onPick={(w) => sendWork(w.id)} />}
      {settings && <GroupSettingsModal conversation={c} onClose={() => setSettings(false)} />}
      {hub.modals}
    </div>
  )
}
