import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Crown, GripVertical, Headphones, ListPlus, Loader2, LogOut, Maximize2, Mic, MicOff, Minus, Music2, Phone, PhoneIncoming, PhoneOff, Play, Settings2, Square, X } from 'lucide-react'
import AudioSettings from './AudioSettings'
import { keyLabel, useAudioPrefs } from '../../lib/audioPrefs'
import { useMusic } from '../music/MusicProvider'
import { thumbOf } from '../../lib/music'
import Avatar from '../Avatar'
import { useAuth } from '../../lib/auth'
import { conversationDisplay, type Conversation } from '../../lib/chat'
import { callPermission, MAX_CALL_SIZE, type CallPermission } from '../../lib/calls'
import { useChat } from '../chat/ChatProvider'
import { useCall } from './CallProvider'

function useElapsed(since: number | undefined): string {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!since) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [since])
  if (!since) return ''
  const s = Math.max(0, Math.floor((now - since) / 1000))
  const h = Math.floor(s / 3600)
  const mm = String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, '0')
  return `${h ? `${h}:` : ''}${mm}:${String(s % 60).padStart(2, '0')}`
}

/** Arama balonunun yeri ve küçük hâli (sürükle bırak, kalıcı) */
type DockPos = { left: number; anchor: 'top' | 'bottom'; offset: number; min: boolean }
const DOCK_KEY = 'rafta.callDock'
const DOCK_DEFAULT: DockPos = { left: 256, anchor: 'bottom', offset: 16, min: false }
const EDGE = 8

function readDock(): DockPos {
  try {
    const d = JSON.parse(localStorage.getItem(DOCK_KEY) ?? 'null')
    if (d && typeof d.left === 'number' && typeof d.offset === 'number' && (d.anchor === 'top' || d.anchor === 'bottom')) {
      return { left: d.left, anchor: d.anchor, offset: d.offset, min: !!d.min }
    }
  } catch { /* yok say */ }
  return DOCK_DEFAULT
}

function useCallDock() {
  const [pos, setPos] = useState<DockPos>(readDock)
  const [drag, setDrag] = useState<{ dx: number; dy: number } | null>(null)
  const [, setTick] = useState(0)
  const boxRef = useRef<HTMLDivElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const start = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  const justDragged = useRef(false)

  useEffect(() => { try { localStorage.setItem(DOCK_KEY, JSON.stringify(pos)) } catch { /* yok say */ } }, [pos])
  // Pencere küçülünce balon ekran dışında kalmasın
  useEffect(() => {
    const onResize = () => setTick((n) => n + 1)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const settle = useCallback(() => {
    const card = cardRef.current
    const box = boxRef.current
    if (!card || !box) return
    const r = card.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight
    const left = Math.round(Math.min(Math.max(EDGE, box.getBoundingClientRect().left), vw - r.width - EDGE))
    const top = Math.min(Math.max(EDGE, r.top), vh - r.height - EDGE)
    const bottomAnchored = top + r.height / 2 > vh / 2
    setPos((p) => ({ ...p, left, anchor: bottomAnchored ? 'bottom' : 'top', offset: Math.round(bottomAnchored ? vh - (top + r.height) : top) }))
  }, [])

  // Sürükleme pencere düzeyinde izlenir: imleç tutamaçtan çıksa da balon takip eder
  const onPointerDown = (e: RPointerEvent<HTMLElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return
    start.current = { x: e.clientX, y: e.clientY, moved: false }
    const move = (ev: PointerEvent) => {
      const s = start.current
      if (!s) return
      const dx = ev.clientX - s.x
      const dy = ev.clientY - s.y
      if (!s.moved && Math.hypot(dx, dy) < 5) return
      s.moved = true
      setDrag({ dx, dy })
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      const s = start.current
      start.current = null
      if (!s?.moved) return
      justDragged.current = true
      setTimeout(() => { justDragged.current = false }, 0)
      settle()
      setDrag(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }
  /** Sürükleme bitince gelen tıklamayı yut */
  const wasDrag = () => justDragged.current

  const toggleMin = () => setPos((p) => ({ ...p, min: !p.min }))

  // Ekrana sığdır (pencere boyu değişmiş olabilir)
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800
  const width = pos.min ? 300 : 360
  const left = Math.min(Math.max(EDGE, pos.left), Math.max(EDGE, vw - width - EDGE))
  const offset = Math.min(Math.max(EDGE, pos.offset), Math.max(EDGE, vh - 80))
  const style: CSSProperties = {
    left,
    [pos.anchor]: offset,
    transform: drag ? `translate(${drag.dx}px, ${drag.dy}px)` : undefined,
    transition: drag ? 'none' : undefined
  }
  const handlers = { onPointerDown }
  // Açılan panel (ses ayarları) balonun boş tarafındaki alana sığsın
  const cardH = cardRef.current?.offsetHeight ?? 240
  const panelMax = Math.max(180, Math.min(560, vh - offset - cardH - 8 - EDGE))
  return { pos, style, handlers, boxRef, cardRef, wasDrag, toggleMin, dragging: !!drag, panelMax }
}

/** Sohbet başlığındaki ara / katıl düğmesi */
export function CallButton({ c }: { c: Conversation }) {
  const { t } = useTranslation()
  const call = useCall()
  const [perm, setPerm] = useState<CallPermission | null>(null)
  // Birebirde karşılıklı takip şartı: sunucudan sor (takip değişince sohbet listesi de tazelenir)
  useEffect(() => {
    if (c.kind !== 'direct' || c.my_status !== 'active') { setPerm('ok'); return }
    let alive = true
    callPermission(c.id).then((p) => alive && setPerm(p)).catch(() => alive && setPerm('ok'))
    return () => { alive = false }
  }, [c.id, c.kind, c.my_status, c.last_message_at])
  if (c.kind === 'room' || c.my_status !== 'active') return null
  if (perm && perm !== 'ok') {
    return (
      <span title={t(`call.permission.${perm}`)} className="cursor-help rounded-lg p-2 text-muted/40"><PhoneOff size={17} /></span>
    )
  }
  const here = call.call?.conversationId === c.id
  const ongoing = call.ongoing.get(c.id)
  if (here) return null
  if (ongoing && ongoing.participants.length > 0) {
    return (
      <button onClick={() => call.join(ongoing)} disabled={call.joining || !!call.call}
        title={call.call ? t('call.alreadyInCall') : t('call.join')}
        className="flex items-center gap-1.5 rounded-full bg-emerald-500/90 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50">
        {call.joining ? <Loader2 size={14} className="animate-spin" /> : <Phone size={14} />}{t('call.join')}
        <span className="opacity-80">· {ongoing.participants.length}</span>
      </button>
    )
  }
  return (
    <button onClick={() => call.start(c.id)} disabled={call.joining || !!call.call}
      title={call.call ? t('call.alreadyInCall') : c.kind === 'group' ? t('call.startGroup', { max: MAX_CALL_SIZE }) : t('call.start')}
      className="rounded-lg p-2 text-muted hover:bg-panel-2 hover:text-text disabled:opacity-40">
      {call.joining ? <Loader2 size={17} className="animate-spin" /> : <Phone size={17} />}
    </button>
  )
}

/** Gelen arama, süren arama çubuğu ve hata bildirimi (her sayfada) */
export function CallOverlay() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { profile } = useAuth()
  const { conversations } = useChat()
  const call = useCall()
  const music = useMusic()
  const prefs = useAudioPrefs()
  const elapsed = useElapsed(call.call?.startedAt)
  const [panel, setPanel] = useState<'audio' | 'dj' | null>(null)
  const dock = useCallDock()
  useEffect(() => { if (!call.call) setPanel(null) }, [call.call])
  useEffect(() => { if (dock.pos.min) setPanel(null) }, [dock.pos.min])
  // DJ çaları kapatırsa son sırayı hatırla: "Tekrar çal" ile kaldığı yerden sürer
  const lastQueue = useRef<{ queue: typeof music.queue; index: number } | null>(null)
  useEffect(() => { if (music.queue.length) lastQueue.current = { queue: music.queue, index: music.index } }, [music.queue, music.index])
  if (!profile) return null

  const convOf = (id: string | undefined) => conversations?.find((c) => c.id === id)
  const memberOf = (convId: string | undefined, userId: string) => {
    if (userId === profile.id) return profile
    return convOf(convId)?.members.find((m) => m.id === userId) ?? null
  }

  const ringing = call.ringing
  const ringConv = convOf(ringing?.conversation_id)
  const active = call.call
  const activeConv = convOf(active?.conversationId)
  const session = call.session
  const amHost = !!session && session.host === profile.id && call.listening

  return (
    <>
      {ringing && ringConv && (
        <div className="modal-panel fixed right-5 top-5 z-50 w-80 rounded-[1.25rem] border border-line/70 bg-panel/95 p-4 backdrop-blur" style={{ boxShadow: 'var(--shadow-lift)' }}>
          <div className="flex items-center gap-3">
            <div className="relative">
              <Avatar profile={ringConv.kind === 'direct' ? memberOf(ringConv.id, ringing.started_by) : conversationDisplay(ringConv, profile.id).avatar} size="md" />
              <span className="absolute -bottom-1 -right-1 grid h-6 w-6 place-items-center rounded-full bg-emerald-500 text-white ring-2 ring-panel"><PhoneIncoming size={12} /></span>
            </div>
            <div className="min-w-0 flex-1">
              <div className={`text-[11px] font-semibold uppercase tracking-[0.14em] ${ringing.busy ? 'text-amber-300' : 'text-emerald-300'}`}>
                {ringing.busy ? t('call.busyIncoming') : ringConv.kind === 'group' ? t('call.groupCall') : t('call.incoming')}
              </div>
              <div className="bidi truncate font-medium">{conversationDisplay(ringConv, profile.id).title}</div>
              {ringConv.kind === 'group' && <div className="truncate text-xs text-muted">{t('call.groupCallFrom', { name: memberOf(ringConv.id, ringing.started_by)?.display_name ?? '?' })}</div>}
            </div>
            <button onClick={call.dismissRinging} className="self-start p-1 text-muted hover:text-text" title={t('common.close')}><X size={15} /></button>
          </div>
          <div className="mt-4 flex gap-2">
            <button className="btn flex-1 bg-red-500/90 text-white hover:bg-red-500" onClick={call.dismissRinging}><PhoneOff size={15} />{ringing.busy ? t('common.close') : t('call.decline')}</button>
            <button className="btn flex-1 bg-emerald-500/90 text-white hover:bg-emerald-500" disabled={call.joining}
              onClick={() => { call.join(ringing); navigate(`/chat/${ringing.conversation_id}`) }}>
              {call.joining ? <Loader2 size={15} className="animate-spin" /> : <Phone size={15} />}{ringing.busy ? t('call.switchAndJoin') : t('call.accept')}
            </button>
          </div>
        </div>
      )}

      {/* Birlikte dinleme daveti */}
      {active && call.invite && (
        <div className="modal-panel fixed right-5 top-5 z-50 w-80 rounded-[1.25rem] border border-line/70 bg-panel/95 p-4 backdrop-blur" style={{ boxShadow: 'var(--shadow-lift)' }}>
          <div className="flex items-center gap-3">
            <div className="relative">
              <Avatar profile={memberOf(active.conversationId, call.invite)} size="md" />
              <span className="absolute -bottom-1 -right-1 grid h-6 w-6 place-items-center rounded-full bg-accent text-white ring-2 ring-panel"><Headphones size={12} /></span>
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-accent">{t('call.listenTogether')}</div>
              <div className="text-sm">{t('call.lt.inviteBody', { name: memberOf(active.conversationId, call.invite)?.display_name ?? '?' })}</div>
            </div>
          </div>
          <p className="mt-2 text-xs text-muted">{t('call.lt.inviteHint')}</p>
          <div className="mt-3 flex gap-2">
            <button className="btn btn-ghost flex-1 py-1.5 text-sm" onClick={call.declineInvite}>{t('call.lt.notNow')}</button>
            <button className="btn btn-primary flex-1 py-1.5 text-sm" onClick={call.acceptInvite}><Headphones size={14} />{t('call.lt.join')}</button>
          </div>
        </div>
      )}

      {active && (
        <div ref={dock.boxRef} style={dock.style}
          className={`call-dock fixed z-40 flex gap-2 ${dock.pos.min ? 'w-[300px]' : 'w-[360px]'} ${dock.pos.anchor === 'top' ? 'flex-col-reverse' : 'flex-col'}`}>
          {/* Ses ayarları / DJ paneli */}
          {panel === 'audio' && !dock.pos.min && (
            <div className="modal-panel overflow-y-auto rounded-[1.25rem] border border-line/70 bg-panel/95 p-4 backdrop-blur" style={{ maxHeight: dock.panelMax, boxShadow: 'var(--shadow-lift)' }}>
              <div className="mb-2 flex items-center justify-between">
                <span className="font-medium">{t('audio.title')}</span>
                <button onClick={() => setPanel(null)} className="rounded-full p-1 text-muted hover:text-text"><X size={15} /></button>
              </div>
              <AudioSettings people={call.participants.filter((id) => id !== profile.id).map((id) => memberOf(active.conversationId, id)).filter((x): x is NonNullable<typeof x> => !!x)} />
            </div>
          )}

          {/* DJ'e gelen öneriler */}
          {session && amHost && call.suggestions.length > 0 && !dock.pos.min && (
            <div className="modal-panel rounded-[1.25rem] border border-line/70 bg-panel/95 p-3 backdrop-blur" style={{ boxShadow: 'var(--shadow-lift)' }}>
              <div className="mb-1.5 px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('call.lt.suggestions')}</div>
              {call.suggestions.map((sg) => {
                const thumb = thumbOf(sg.track)
                return (
                  <div key={sg.id} className="flex items-center gap-2.5 rounded-xl px-1 py-1.5">
                    <div className="h-9 w-14 shrink-0 overflow-hidden rounded-lg bg-panel-2">{thumb && <img src={thumb} alt="" className="h-full w-full object-cover" />}</div>
                    <div className="min-w-0 flex-1">
                      <div className="bidi truncate text-xs font-medium">{sg.track.t}</div>
                      <div className="truncate text-[11px] text-muted">{t('call.lt.suggestedBy', { name: memberOf(active.conversationId, sg.from)?.display_name ?? '?' })}</div>
                    </div>
                    <button onClick={() => call.takeSuggestion(sg.id, true)} title={t('music.play')} className="grid h-7 w-7 place-items-center rounded-full text-muted hover:bg-panel-2 hover:text-text"><Play size={13} /></button>
                    <button onClick={() => call.takeSuggestion(sg.id)} title={t('music.enqueue')} className="grid h-7 w-7 place-items-center rounded-full text-muted hover:bg-panel-2 hover:text-text"><ListPlus size={14} /></button>
                    <button onClick={() => call.dropSuggestion(sg.id)} title={t('common.remove')} className="grid h-7 w-7 place-items-center rounded-full text-muted hover:bg-panel-2 hover:text-red-300"><X size={13} /></button>
                  </div>
                )
              })}
            </div>
          )}

          {dock.pos.min ? (
            <div ref={dock.cardRef} {...dock.handlers} title={t('call.dragHint')}
              className={`modal-panel flex touch-none select-none items-center gap-2 rounded-full border border-line/70 bg-panel/95 py-1.5 pl-2 pr-1.5 backdrop-blur ${dock.dragging ? 'cursor-grabbing' : 'cursor-grab'}`} style={{ boxShadow: 'var(--shadow-lift)' }}>
              <GripVertical size={14} className="shrink-0 text-muted/60" />
              <button className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => !dock.wasDrag() && navigate(`/chat/${active.conversationId}`)}>
                <span className="relative grid h-2.5 w-2.5 shrink-0 place-items-center"><span className="absolute h-full w-full animate-ping rounded-full bg-emerald-400/60" /><span className="h-2 w-2 rounded-full bg-emerald-400" /></span>
                <span className="flex shrink-0 -space-x-2">
                  {call.participants.slice(0, 3).map((id) => (
                    <span key={id} className={`rounded-full p-[2px] ${call.speaking.has(id) ? 'bg-emerald-400' : 'bg-transparent'}`}>
                      <Avatar profile={memberOf(active.conversationId, id)} size="sm" className="!h-6 !w-6 !text-[10px] ring-2 ring-panel" />
                    </span>
                  ))}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="bidi block truncate text-xs font-medium">{activeConv ? conversationDisplay(activeConv, profile.id).title : t('call.inCall')}</span>
                  <span className="block text-[11px] tabular-nums text-muted">{elapsed || (call.outgoing ? t('call.calling') : t('call.waiting'))}</span>
                </span>
              </button>
              <button onClick={call.toggleMute} title={call.muted ? t('call.unmute') : t('call.mute')}
                className={`grid h-8 w-8 shrink-0 place-items-center rounded-full transition ${call.muted ? 'bg-red-500/15 text-red-300' : 'bg-panel-2 text-text hover:bg-line/60'}`}>
                {call.muted ? <MicOff size={14} /> : <Mic size={14} />}
              </button>
              <button onClick={dock.toggleMin} title={t('call.expand')}
                className="relative grid h-8 w-8 shrink-0 place-items-center rounded-full bg-panel-2 text-muted transition hover:text-text">
                <Maximize2 size={13} />
                {amHost && call.suggestions.length > 0 && <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-accent ring-2 ring-panel" />}
              </button>
              <button onClick={call.leave} title={t('call.leave')}
                className="grid h-8 w-10 shrink-0 place-items-center rounded-full bg-red-500/90 text-white transition hover:bg-red-500"><PhoneOff size={14} /></button>
            </div>
          ) : (
          <div ref={dock.cardRef} className="modal-panel rounded-[1.25rem] border border-line/70 bg-panel/95 p-3.5 backdrop-blur" style={{ boxShadow: 'var(--shadow-lift)' }}>
            <div {...dock.handlers} title={t('call.dragHint')}
              className={`-mx-1 -mt-1 flex touch-none select-none items-center gap-1.5 rounded-lg px-1 py-1 ${dock.dragging ? 'cursor-grabbing' : 'cursor-grab'}`}>
              <GripVertical size={14} className="shrink-0 text-muted/60" />
              <button className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => !dock.wasDrag() && navigate(`/chat/${active.conversationId}`)}>
                <span className="relative grid h-2.5 w-2.5 place-items-center"><span className="absolute h-full w-full animate-ping rounded-full bg-emerald-400/60" /><span className="h-2 w-2 rounded-full bg-emerald-400" /></span>
                <span className="bidi min-w-0 flex-1 truncate text-sm font-medium">{activeConv ? conversationDisplay(activeConv, profile.id).title : t('call.inCall')}</span>
                <span className="text-xs tabular-nums text-muted">{elapsed}</span>
              </button>
              <button onClick={dock.toggleMin} title={t('call.minimize')} className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-muted hover:bg-panel-2 hover:text-text"><Minus size={14} /></button>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              {call.participants.map((id) => {
                const p = memberOf(active.conversationId, id)
                const st = id === profile.id ? 'connected' : call.peerStates[id] ?? 'connecting'
                const talking = call.speaking.has(id)
                const isDj = session?.host === id
                const listens = !!session?.listeners.includes(id)
                const off = id !== profile.id && !!prefs.peerMuted[id]
                return (
                  <div key={id} className="flex flex-col items-center gap-1" title={p?.display_name ?? ''}>
                    <div className="relative">
                      <div className={`rounded-full p-0.5 transition ${talking ? 'bg-emerald-400' : 'bg-transparent'} ${st !== 'connected' ? 'opacity-50' : ''}`}>
                        <Avatar profile={p} size="sm" className="ring-2 ring-panel" />
                      </div>
                      {isDj ? <span className="absolute -right-1 -top-1 grid h-4 w-4 place-items-center rounded-full bg-amber-400 text-black ring-2 ring-panel" title={t('call.lt.dj')}><Crown size={9} /></span>
                        : listens && <span className="absolute -right-1 -top-1 grid h-4 w-4 place-items-center rounded-full bg-accent text-white ring-2 ring-panel"><Headphones size={9} /></span>}
                      {(off || (id === profile.id && call.muted)) && <span className="absolute -bottom-1 -right-1 grid h-4 w-4 place-items-center rounded-full bg-red-500 text-white ring-2 ring-panel"><MicOff size={9} /></span>}
                    </div>
                    <span className="max-w-14 truncate text-[10px] text-muted">
                      {id === profile.id ? t('chat.you') : st === 'failed' ? t('call.failed') : st === 'connecting' ? t('call.connecting') : p?.display_name}
                    </span>
                  </div>
                )
              })}
              {call.participants.length <= 1 && <span className="self-center text-xs text-muted">{call.outgoing ? t('call.calling') : t('call.waiting')}</span>}
            </div>

            {/* Birlikte dinle durumu */}
            <div className="mt-3 rounded-xl bg-panel-2/60 p-2">
              {!session ? (
                <button onClick={call.startListening} className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1 text-left text-xs text-muted hover:text-text" title={t('call.listenTogetherHint')}>
                  <Headphones size={15} className="text-accent" /><span className="flex-1">{t('call.lt.start')}</span>
                </button>
              ) : amHost ? (
                <>
                <div className="flex items-center gap-2 px-1.5 text-xs">
                  <Crown size={14} className="text-amber-300" />
                  <span className="flex-1">{t('call.lt.youAreDjShort', { count: session.listeners.length - 1 })}</span>
                  {session.listeners.length > 1 && (
                    <button onClick={() => setPanel(panel === 'dj' ? null : 'dj')} className="rounded-md px-1.5 py-0.5 text-muted hover:bg-line/50 hover:text-text">{t('call.lt.pass')}</button>
                  )}
                  <button onClick={call.endListening} className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-muted hover:bg-line/50 hover:text-red-300"><Square size={11} />{t('call.lt.end')}</button>
                </div>
                {!music.current && (
                  <div className="mt-1.5 flex items-center gap-1.5 border-t border-line/50 px-1.5 pt-1.5 text-xs">
                    <Music2 size={13} className="text-muted" />
                    <span className="min-w-0 flex-1 truncate text-muted">{t('call.lt.nothingPlaying')}</span>
                    {lastQueue.current && (
                      <button onClick={() => { const l = lastQueue.current; if (l) music.playNow(l.queue, l.index) }}
                        className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-muted hover:bg-line/50 hover:text-text"><Play size={11} />{t('call.lt.replay')}</button>
                    )}
                    <button onClick={() => music.openSearch()} className="flex items-center gap-1 rounded-md bg-accent/15 px-2 py-0.5 font-medium text-accent"><ListPlus size={12} />{t('call.lt.pick')}</button>
                  </div>
                )}
                </>
              ) : call.listening ? (
                <div className="flex items-center gap-2 px-1.5 text-xs">
                  <Headphones size={14} className="text-accent" />
                  <span className="min-w-0 flex-1 truncate">{t('call.lt.djIs', { name: memberOf(active.conversationId, session.host)?.display_name ?? '?' })}</span>
                  <button onClick={() => music.openSearch()} className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-muted hover:bg-line/50 hover:text-text"><ListPlus size={12} />{t('call.lt.suggest')}</button>
                  <button onClick={call.leaveListening} className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-muted hover:bg-line/50 hover:text-text"><LogOut size={11} />{t('call.lt.leave')}</button>
                </div>
              ) : (
                <div className="flex items-center gap-2 px-1.5 text-xs">
                  <Headphones size={14} className="text-muted" />
                  <span className="min-w-0 flex-1 truncate text-muted">{t('call.lt.othersListening', { name: memberOf(active.conversationId, session.host)?.display_name ?? '?' })}</span>
                  <button onClick={call.acceptInvite} className="rounded-md bg-accent/15 px-2 py-0.5 font-medium text-accent">{t('call.lt.join')}</button>
                </div>
              )}
              {panel === 'dj' && amHost && (
                <div className="mt-2 border-t border-line/50 pt-2">
                  <div className="mb-1 px-1.5 text-[11px] text-muted">{t('call.lt.passTo')}</div>
                  {session!.listeners.filter((id) => id !== profile.id).map((id) => {
                    const u = memberOf(active.conversationId, id)
                    return (
                      <button key={id} onClick={() => { call.passHost(id); setPanel(null) }} className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1 text-left text-xs hover:bg-line/50">
                        <Avatar profile={u} size="sm" className="!h-6 !w-6 !text-[10px]" /><bdi className="truncate">{u?.display_name ?? '?'}</bdi>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            <div className="mt-3 flex items-center gap-2">
              <button onClick={call.toggleMute} title={call.muted ? t('call.unmute') : t('call.mute')}
                className={`grid h-10 w-10 place-items-center rounded-full transition ${call.muted ? 'bg-red-500/15 text-red-300' : 'bg-panel-2 text-text hover:bg-line/60'}`}>
                {call.muted ? <MicOff size={17} /> : <Mic size={17} />}
              </button>
              {prefs.ptt && !call.muted && (
                <span className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${call.pttActive ? 'bg-emerald-500/20 text-emerald-300' : 'bg-panel-2 text-muted'}`}>
                  {t('audio.pttBadge', { key: keyLabel(prefs.pttKey) })}
                </span>
              )}
              <button onClick={() => setPanel(panel === 'audio' ? null : 'audio')} title={t('audio.title')}
                className={`grid h-10 w-10 place-items-center rounded-full transition ${panel === 'audio' ? 'bg-accent/15 text-accent' : 'bg-panel-2 text-muted hover:text-text'}`}>
                <Settings2 size={17} />
              </button>
              <button onClick={call.leave} title={t('call.leave')}
                className="ml-auto grid h-10 w-12 place-items-center rounded-full bg-red-500/90 text-white transition hover:bg-red-500"><PhoneOff size={17} /></button>
            </div>
          </div>
          )}
        </div>
      )}

      {call.notice && (
        <div className="modal-panel fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-full border border-line/70 bg-panel/95 px-4 py-2 text-sm backdrop-blur" style={{ boxShadow: 'var(--shadow-lift)' }}>
          {t(call.notice.key, call.notice.params ?? {})}
        </div>
      )}

      {call.error && (
        <div className="modal-panel fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full border border-red-400/30 bg-panel/95 py-2 pl-4 pr-2 text-sm backdrop-blur" style={{ boxShadow: 'var(--shadow-lift)' }}>
          <span className="text-red-200">{t(call.error)}</span>
          <button onClick={call.clearError} className="rounded-full p-1 text-muted hover:text-text"><X size={14} /></button>
        </div>
      )}
    </>
  )
}
