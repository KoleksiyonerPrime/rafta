import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { errorKey } from '../../lib/api'
import { isBlockedLocally } from '../../lib/safety'
import {
  callHeartbeat, callShouldRing, declineCall, ICE_SERVERS, joinCall, leaveCall, myActiveCalls, startCall, subscribeCallResponses, subscribeCalls, type ActiveCall
} from '../../lib/calls'
import { analyserLevel, getAudioPrefs, SPEAKING_LEVEL, useAudioPrefs } from '../../lib/audioPrefs'
import { applySink, MicPipeline } from '../../lib/micPipeline'
import { cleanTrack, type Track } from '../../lib/music'
import { useChat } from '../chat/ChatProvider'
import { useMusic, type MusicSync } from '../music/MusicProvider'
import { callsSupported } from '../../lib/platform'

/** Bir karşı taraf bağlantısı */
interface Peer {
  pc: RTCPeerConnection
  audio: HTMLAudioElement
  /** karşı tarafın açıklaması gelmeden ulaşan ICE adayları */
  pendingIce: RTCIceCandidateInit[]
  analyser?: AnalyserNode
  retry?: ReturnType<typeof setTimeout>
}

export type PeerState = 'connecting' | 'connected' | 'failed'

/** Birlikte dinleme oturumu: DJ müziği yönetir, dinleyiciler öneri gönderir */
export interface ListenSession {
  host: string
  listeners: string[]
}
export interface Suggestion { id: string; from: string; track: Track }

interface CallState {
  /** İçinde bulunduğum arama */
  call: { id: string; conversationId: string; startedAt: number } | null
  joining: boolean
  /** Aramada şu an bulunanlar (ben dahil) */
  participants: string[]
  peerStates: Record<string, PeerState>
  speaking: Set<string>
  muted: boolean
  /** Bas-konuş tuşu basılı mı */
  pttActive: boolean
  error: string | null
  notice: { key: string; params?: Record<string, string> } | null
  /** Aradım, henüz kimse açmadı */
  outgoing: boolean
  /** Sohbetlerimdeki süren aramalar (sohbet kimliğine göre) */
  ongoing: Map<string, ActiveCall>
  /** Gelen arama (çalıyor; busy: ben başka aramadayken geldi) */
  ringing: (ActiveCall & { busy?: boolean }) | null
  /** Birlikte dinleme */
  session: ListenSession | null
  /** Oturuma katıldım mı */
  listening: boolean
  /** Davet eden DJ (kabul bekliyor) */
  invite: string | null
  /** DJ'e gelen öneriler */
  suggestions: Suggestion[]
  start: (conversationId: string) => Promise<void>
  join: (call: ActiveCall) => Promise<void>
  leave: () => void
  toggleMute: () => void
  dismissRinging: () => void
  clearError: () => void
  /** Anlık mikrofon düzeyi (0-100), ölçer için */
  micLevel: () => number
  startListening: () => void
  acceptInvite: () => void
  declineInvite: () => void
  leaveListening: () => void
  endListening: () => void
  passHost: (to: string) => void
  takeSuggestion: (id: string, playNow?: boolean) => void
  dropSuggestion: (id: string) => void
}

const Ctx = createContext<CallState | null>(null)

type Signal =
  | { from: string; to: string; type: 'offer' | 'answer'; sdp: RTCSessionDescriptionInit }
  | { from: string; to: string; type: 'ice'; candidate: RTCIceCandidateInit }

/** Birlikte dinleme mesajları */
type LtMsg =
  | { type: 'start'; from: string; listeners: string[] }
  | { type: 'join' | 'leave' | 'stop' | 'query'; from: string }
  | { type: 'host'; from: string; to: string; listeners: string[] }
  | { type: 'suggest'; from: string; track: Track }
  | { type: 'sync'; from: string; state: MusicSync }

/** Kısa, yumuşak bir zil sesi (dosya gerektirmez) */
function ring(kind: 'in' | 'out' = 'in'): () => void {
  let ctx: AudioContext | null = null
  try { ctx = new AudioContext() } catch { return () => {} }
  const c = ctx
  const out = getAudioPrefs().outputId
  const withSink = c as AudioContext & { setSinkId?: (id: string) => Promise<void> }
  if (out) withSink.setSinkId?.(out).catch(() => {})
  const beep = () => {
    const now = c.currentTime
    // Gelen: iki tınlı zil; giden ("aranıyor"): tek, alçak ton
    for (const [i, f] of (kind === 'in' ? [660, 880] : [440]).entries()) {
      const o = c.createOscillator(); const g = c.createGain()
      o.frequency.value = f; o.type = 'sine'
      g.gain.setValueAtTime(0, now + i * 0.22)
      g.gain.linearRampToValueAtTime(0.08, now + i * 0.22 + 0.03)
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.22 + 0.2)
      o.connect(g).connect(c.destination); o.start(now + i * 0.22); o.stop(now + i * 0.22 + 0.22)
    }
  }
  beep()
  const timer = setInterval(beep, kind === 'in' ? 2200 : 3000)
  return () => { clearInterval(timer); c.close().catch(() => {}) }
}

const isEditable = (el: EventTarget | null) => {
  const e = el as HTMLElement | null
  return !!e && (e.tagName === 'INPUT' || e.tagName === 'TEXTAREA' || e.tagName === 'SELECT' || e.isContentEditable)
}

export function CallProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const { profile } = useAuth()
  const me = profile?.id ?? null
  const { conversations } = useChat()
  const musicCtx = useMusic()
  // Müzik bağlamı her saniye yenilenir; aramayı yeniden kurmamak için ref üzerinden kullan
  const musicRef = useRef(musicCtx)
  musicRef.current = musicCtx
  const prefs = useAudioPrefs()

  const [call, setCall] = useState<CallState['call']>(null)
  const [joining, setJoining] = useState(false)
  const [participants, setParticipants] = useState<string[]>([])
  const [peerStates, setPeerStates] = useState<Record<string, PeerState>>({})
  const [speaking, setSpeaking] = useState<Set<string>>(new Set())
  const [muted, setMuted] = useState(false)
  const [pttActive, setPttActive] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<CallState['notice']>(null)
  const [outgoing, setOutgoing] = useState(false)
  /** Aramada benden başka biri bulundu mu (birebirde karşı taraf kapatınca çıkmak için) */
  const hadOthers = useRef(false)
  const [ongoing, setOngoing] = useState<Map<string, ActiveCall>>(new Map())
  const [ringing, setRinging] = useState<CallState['ringing']>(null)
  const [session, setSession] = useState<ListenSession | null>(null)
  const [listening, setListening] = useState(false)
  const [invite, setInvite] = useState<string | null>(null)
  const [suggestions, setSuggestions] = useState<Suggestion[]>([])

  const mic = useRef<MicPipeline | null>(null)
  const peers = useRef(new Map<string, Peer>())
  const channel = useRef<RealtimeChannel | null>(null)
  const callRef = useRef(call)
  callRef.current = call
  const audioCtx = useRef<AudioContext | null>(null)
  const convRef = useRef(conversations)
  convRef.current = conversations
  const sessionRef = useRef(session)
  sessionRef.current = session
  const listeningRef = useRef(listening)
  listeningRef.current = listening
  const suggestionsRef = useRef(suggestions)
  suggestionsRef.current = suggestions
  /** Davetini reddettiğim DJ (her yeni katılımda tekrar sorulmasın) */
  const declined = useRef<string | null>(null)

  const flash = useCallback((key: string, params?: Record<string, string>) => {
    const n = { key, params }
    setNotice(n)
    setTimeout(() => setNotice((cur) => (cur === n ? null : cur)), 4000)
  }, [])

  // ------------------------------------------------------------ Süren aramalar
  const refreshOngoing = useCallback(() => {
    myActiveCalls().then((list) => setOngoing(new Map(list.map((c) => [c.conversation_id, c])))).catch(() => {})
  }, [])

  useEffect(() => {
    if (!me) return
    refreshOngoing()
    const off = subscribeCalls(me, (event, row) => {
      if (event === 'UPDATE' && row.ended_at) {
        setOngoing((m) => { const n = new Map(m); n.delete(row.conversation_id); return n })
        setRinging((r) => (r?.id === row.id ? null : r))
        if (callRef.current?.id === row.id) endRef.current()
        return
      }
      if (event !== 'INSERT') return
      const ac: ActiveCall = { ...row, participants: [row.started_by] }
      setOngoing((m) => new Map(m).set(row.conversation_id, ac))
      if (row.started_by === me || isBlockedLocally(row.started_by)) return
      if (!callsSupported) return // telefonda sesli arama yok: çalmaz, meşgul de göstermez
      const conv = convRef.current?.find((c) => c.id === row.conversation_id)
      if (!conv || conv.my_status !== 'active') return
      // Sunucu karar verir: birebirde her zaman, grupta yalnızca arayanla karşılıklı takipleşiyorsam
      callShouldRing(row.id).then((ok) => {
        if (!ok) return
        const caller = conv.members.find((x) => x.id === row.started_by)
        if (callRef.current) {
          // Başka aramadayım: arayan "meşgul" görür, bende sessiz bir kart çıkar
          declineCall(row.id, true).catch(() => {})
          setRinging({ ...ac, busy: true })
          return
        }
        if (conv.muted) return
        setRinging(ac)
        // Arama kutusu zil boyunca biraz daha uzun kalır
        window.desktop?.notify?.({
          title: conv.kind === 'group' ? conv.title ?? t('call.groupCall') : caller?.display_name ?? t('call.incoming'),
          body: conv.kind === 'group' ? t('call.groupCallFrom', { name: caller?.display_name ?? '?' }) : t('call.incomingBody'),
          path: `/chat/${conv.id}`,
          avatar: conv.kind === 'group' ? null : caller?.avatar_url,
          duration: 20
        })
      }).catch(() => {})
    })
    // Katılımcı sayıları gerçek zamanlı gelmez; ara sıra tazele
    const timer = setInterval(refreshOngoing, 30_000)
    return () => { off(); clearInterval(timer) }
  }, [me, refreshOngoing, t])

  // Zil 30 sn çalar (meşgulken ses yok)
  useEffect(() => {
    if (!ringing) return
    const stop = ringing.busy ? () => {} : ring('in')
    const timer = setTimeout(() => setRinging(null), 30_000)
    return () => { stop(); clearTimeout(timer) }
  }, [ringing])

  // ------------------------------------------------------------ WebRTC
  const setPeerState = useCallback((id: string, s: PeerState | null) => {
    setPeerStates((cur) => {
      const n = { ...cur }
      if (s) n[id] = s; else delete n[id]
      return n
    })
  }, [])

  const send = useCallback((payload: Signal) => {
    channel.current?.send({ type: 'broadcast', event: 'signal', payload }).catch(() => {})
  }, [])

  /** Kişi başı ses düzeyi ve çıkış aygıtı */
  const applyPeerAudio = useCallback((id: string, audio: HTMLAudioElement) => {
    const p = getAudioPrefs()
    audio.volume = (p.peerVolume[id] ?? 100) / 100
    audio.muted = !!p.peerMuted[id]
    applySink(audio, p.outputId)
  }, [])

  const closePeer = useCallback((id: string) => {
    const p = peers.current.get(id)
    if (!p) return
    clearTimeout(p.retry)
    p.pc.onicecandidate = null; p.pc.ontrack = null; p.pc.onconnectionstatechange = null
    try { p.pc.close() } catch { /* yok say */ }
    p.audio.srcObject = null
    p.audio.remove()
    peers.current.delete(id)
    setPeerState(id, null)
  }, [setPeerState])

  const offerRef = useRef<(id: string) => Promise<void>>(async () => {})
  const createPeer = useCallback((id: string, initiator: boolean): Peer => {
    closePeer(id)
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS })
    const audio = document.createElement('audio')
    audio.autoplay = true
    audio.style.display = 'none'
    document.body.appendChild(audio)
    applyPeerAudio(id, audio)
    const peer: Peer = { pc, audio, pendingIce: [] }
    peers.current.set(id, peer)
    setPeerState(id, 'connecting')

    const out = mic.current?.output
    for (const track of out?.getAudioTracks() ?? []) pc.addTrack(track, out!)
    pc.onicecandidate = (e) => { if (e.candidate && me) send({ from: me, to: id, type: 'ice', candidate: e.candidate.toJSON() }) }
    pc.ontrack = (e) => {
      const stream = e.streams[0] ?? new MediaStream([e.track])
      audio.srcObject = stream
      audio.play().catch(() => {})
      try {
        const ctx = audioCtx.current ?? (audioCtx.current = new AudioContext())
        const an = ctx.createAnalyser(); an.fftSize = 512
        ctx.createMediaStreamSource(stream).connect(an)
        peer.analyser = an
      } catch { /* konuşma göstergesi olmadan devam */ }
    }
    pc.onconnectionstatechange = () => {
      const s = pc.connectionState
      if (s === 'connected') { clearTimeout(peer.retry); setPeerState(id, 'connected') }
      else if (s === 'failed') {
        setPeerState(id, 'failed')
        // Bağlantıyı başlatan taraf yeniden dener
        if (initiator) peer.retry = setTimeout(() => { if (peers.current.get(id) === peer) void offerRef.current(id) }, 3000)
      }
    }
    // Yanıt gelmezse (sinyal kaybı) yeniden teklif et
    if (initiator) {
      peer.retry = setTimeout(() => {
        if (peers.current.get(id) === peer && pc.connectionState !== 'connected') void offerRef.current(id)
      }, 12_000)
    }
    return peer
  }, [closePeer, me, send, setPeerState, applyPeerAudio])

  const offer = useCallback(async (id: string) => {
    if (!me) return
    const peer = createPeer(id, true)
    const sdp = await peer.pc.createOffer()
    await peer.pc.setLocalDescription(sdp)
    send({ from: me, to: id, type: 'offer', sdp: peer.pc.localDescription!.toJSON() })
  }, [createPeer, me, send])
  offerRef.current = offer

  const onSignal = useCallback(async (s: Signal) => {
    if (!me || s.to !== me || s.from === me) return
    try {
      if (s.type === 'offer') {
        const peer = createPeer(s.from, false)
        await peer.pc.setRemoteDescription(s.sdp)
        for (const c of peer.pendingIce.splice(0)) await peer.pc.addIceCandidate(c).catch(() => {})
        const answer = await peer.pc.createAnswer()
        await peer.pc.setLocalDescription(answer)
        send({ from: me, to: s.from, type: 'answer', sdp: peer.pc.localDescription!.toJSON() })
      } else if (s.type === 'answer') {
        const peer = peers.current.get(s.from)
        if (!peer || peer.pc.signalingState !== 'have-local-offer') return
        await peer.pc.setRemoteDescription(s.sdp)
        for (const c of peer.pendingIce.splice(0)) await peer.pc.addIceCandidate(c).catch(() => {})
      } else if (s.type === 'ice') {
        const peer = peers.current.get(s.from)
        if (!peer) return
        if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(s.candidate).catch(() => {})
        else peer.pendingIce.push(s.candidate)
      }
    } catch { /* bir sonraki yeniden denemede düzelir */ }
  }, [createPeer, me, send])

  // Kanalda kim var: küçük kimlikli taraf teklif eder
  const syncPeers = useCallback((present: string[]) => {
    if (!me) return
    const others = present.filter((x) => x !== me && !isBlockedLocally(x))
    for (const id of [...peers.current.keys()]) if (!others.includes(id)) closePeer(id)
    for (const id of others) if (!peers.current.has(id) && me < id) void offer(id)
    setParticipants([me, ...others])
  }, [me, closePeer, offer])

  // ------------------------------------------------------------ Birlikte dinle
  const lt = useCallback((msg: LtMsg) => {
    channel.current?.send({ type: 'broadcast', event: 'lt', payload: msg }).catch(() => {})
  }, [])

  const sendSync = useCallback(() => {
    if (!me) return
    lt({ type: 'sync', from: me, state: musicRef.current.snapshot() })
  }, [me, lt])

  /** Benim rolüme göre müziği kilitle/aç */
  const applyRole = useCallback((s: ListenSession | null, joined: boolean) => {
    const m = musicRef.current
    if (s && joined && s.host !== me) {
      m.setLock({
        onSuggest: (track) => {
          if (!me) return
          lt({ type: 'suggest', from: me, track: cleanTrack(track) })
          flash('call.lt.suggested')
        }
      })
    } else m.setLock(null)
  }, [me, lt, flash])

  const resetListening = useCallback(() => {
    setSession(null); setListening(false); setInvite(null); setSuggestions([])
    musicRef.current.setLock(null)
  }, [])

  const onLt = useCallback((msg: LtMsg) => {
    if (!me || !msg || typeof msg !== 'object' || msg.from === me || isBlockedLocally(msg.from)) return
    const cur = sessionRef.current
    switch (msg.type) {
      case 'start': {
        // Zaten başka bir oturumdaysam yok say
        if (cur && listeningRef.current && cur.host !== msg.from) return
        const s = { host: msg.from, listeners: [...new Set([msg.from, ...msg.listeners])] }
        setSession(s)
        if (!listeningRef.current && declined.current !== msg.from) setInvite(msg.from)
        break
      }
      case 'join':
        if (!cur) return
        setSession({ ...cur, listeners: [...new Set([...cur.listeners, msg.from])] })
        if (cur.host === me) sendSync()
        break
      case 'leave':
        if (!cur) return
        setSession({ ...cur, listeners: cur.listeners.filter((x) => x !== msg.from) })
        break
      case 'stop':
        if (cur?.host !== msg.from) return
        if (listeningRef.current) flash('call.lt.ended')
        resetListening()
        break
      case 'query':
        if (cur?.host === me) lt({ type: 'start', from: me, listeners: cur.listeners })
        break
      case 'host': {
        if (!cur) return
        const s = { host: msg.to, listeners: [...new Set([...msg.listeners, msg.to])] }
        setSession(s)
        applyRole(s, listeningRef.current)
        if (msg.to === me) { flash('call.lt.youAreDj'); sendSync() }
        break
      }
      case 'suggest':
        if (cur?.host !== me || !msg.track) return
        setSuggestions((list) => [...list.filter((x) => !(x.track.s === msg.track.s && x.track.id === msg.track.id)),
          { id: `${msg.from}:${Date.now()}`, from: msg.from, track: cleanTrack(msg.track) }].slice(-20))
        break
      case 'sync':
        if (!listeningRef.current || cur?.host !== msg.from || !msg.state) return
        musicRef.current.applyRemote(msg.state)
        break
    }
  }, [me, sendSync, lt, flash, resetListening, applyRole])
  const onLtRef = useRef(onLt)
  onLtRef.current = onLt

  // DJ'in müzik değişiklikleri herkese gider; ara sıra da eşitleme gönderilir
  const amHost = !!session && session.host === me && listening
  useEffect(() => {
    if (!amHost) return
    const m = musicRef.current
    const off = m.onLocalChange((state) => { if (me) lt({ type: 'sync', from: me, state }) })
    const timer = setInterval(() => { if (musicRef.current.playing) sendSync() }, 8000)
    return () => { off(); clearInterval(timer) }
  }, [amHost, me, lt, sendSync])

  // DJ aramadan düşerse sıradaki dinleyici DJ olur (herkes aynı sonuca varır)
  useEffect(() => {
    const s = sessionRef.current
    if (!s || !me || !participants.length) return
    const here = new Set(participants)
    const listeners = s.listeners.filter((x) => here.has(x))
    if (here.has(s.host)) {
      if (listeners.length !== s.listeners.length) setSession({ ...s, listeners })
      return
    }
    const next = [...listeners].sort()[0]
    if (!next) { if (listeningRef.current) flash('call.lt.ended'); resetListening(); return }
    const ns = { host: next, listeners }
    setSession(ns)
    applyRole(ns, listeningRef.current)
    if (next === me) { flash('call.lt.youAreDj'); sendSync() }
  }, [participants, me, applyRole, resetListening, sendSync, flash])

  const startListening = useCallback(() => {
    if (!me || !callRef.current) return
    const s = { host: me, listeners: [me] }
    declined.current = null
    setSession(s); setListening(true); setInvite(null); setSuggestions([])
    applyRole(s, true)
    lt({ type: 'start', from: me, listeners: [me] })
    if (musicRef.current.snapshot().queue.length) sendSync()
    else musicRef.current.openSearch()
  }, [me, lt, sendSync, applyRole])

  const acceptInvite = useCallback(() => {
    const s = sessionRef.current
    if (!me || !s) return
    const ns = { ...s, listeners: [...new Set([...s.listeners, me])] }
    setSession(ns); setListening(true); setInvite(null)
    applyRole(ns, true)
    musicRef.current.setExpanded(true)
    lt({ type: 'join', from: me })
  }, [me, lt, applyRole])

  const leaveListening = useCallback(() => {
    const s = sessionRef.current
    if (!me || !s) return
    if (s.host === me) {
      // DJ ayrılınca DJ'lik sıradakine geçer
      const rest = s.listeners.filter((x) => x !== me)
      if (rest.length) lt({ type: 'host', from: me, to: [...rest].sort()[0], listeners: rest })
      else lt({ type: 'stop', from: me })
      setSession(rest.length ? { host: [...rest].sort()[0], listeners: rest } : null)
    } else {
      lt({ type: 'leave', from: me })
      setSession({ ...s, listeners: s.listeners.filter((x) => x !== me) })
    }
    setListening(false); setSuggestions([])
    musicRef.current.setLock(null)
  }, [me, lt])

  const endListening = useCallback(() => {
    if (!me || sessionRef.current?.host !== me) return
    lt({ type: 'stop', from: me })
    resetListening()
  }, [me, lt, resetListening])

  const passHost = useCallback((to: string) => {
    const s = sessionRef.current
    if (!me || s?.host !== me || !s.listeners.includes(to)) return
    lt({ type: 'host', from: me, to, listeners: s.listeners })
    const ns = { ...s, host: to }
    setSession(ns); setSuggestions([])
    applyRole(ns, true)
  }, [me, lt, applyRole])

  const takeSuggestion = useCallback((id: string, now = false) => {
    const sg = suggestionsRef.current.find((x) => x.id === id)
    setSuggestions((list) => list.filter((x) => x.id !== id))
    if (!sg) return
    const m = musicRef.current
    if (now) {
      const q = m.snapshot()
      m.playNow([...q.queue.slice(0, q.index + 1), sg.track, ...q.queue.slice(q.index + 1)], q.queue.length ? q.index + 1 : 0)
    } else m.enqueue(sg.track)
  }, [])
  const dropSuggestion = useCallback((id: string) => setSuggestions((list) => list.filter((x) => x.id !== id)), [])

  // ------------------------------------------------------------ Aramaya gir / çık
  const teardown = useCallback(() => {
    for (const id of [...peers.current.keys()]) closePeer(id)
    if (channel.current) { supabase.removeChannel(channel.current); channel.current = null }
    mic.current?.close()
    mic.current = null
    audioCtx.current?.close().catch(() => {})
    audioCtx.current = null
    setCall(null); setParticipants([]); setPeerStates({}); setSpeaking(new Set()); setMuted(false); setPttActive(false)
    setOutgoing(false); hadOthers.current = false
    resetListening()
    musicRef.current.setDuck(1)
  }, [closePeer, resetListening])

  const enter = useCallback(async (callId: string, conversationId: string) => {
    if (!me || !mic.current) return
    setCall({ id: callId, conversationId, startedAt: Date.now() })
    setRinging(null)

    const ch = supabase.channel(`call:${callId}`, {
      config: { private: true, broadcast: { self: false }, presence: { key: me, enabled: true } }
    })
    channel.current = ch
    ch.on('broadcast', { event: 'signal' }, ({ payload }) => { void onSignal(payload as Signal) })
      .on('broadcast', { event: 'lt' }, ({ payload }) => onLtRef.current(payload as LtMsg))
      .on('presence', { event: 'sync' }, () => syncPeers(Object.keys(ch.presenceState())))
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          ch.track({ at: Date.now() }).catch(() => {})
          // Süren bir birlikte dinleme var mı?
          ch.send({ type: 'broadcast', event: 'lt', payload: { type: 'query', from: me } }).catch(() => {})
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') setError('call.errors.connection')
      })
  }, [me, onSignal, syncPeers])

  const openMic = useCallback(async (): Promise<boolean> => {
    const p = getAudioPrefs()
    const pipe = new MicPipeline()
    try {
      await pipe.useInput(p)
      pipe.apply(p)
      mic.current = pipe
      return true
    } catch {
      pipe.close()
      setError('call.errors.mic')
      return false
    }
  }, [])

  const start = useCallback(async (conversationId: string) => {
    if (callRef.current || joining) return
    setJoining(true); setError(null)
    try {
      if (!(await openMic())) return
      const id = await startCall(conversationId)
      await enter(id, conversationId)
      setOutgoing(true)
      refreshOngoing()
    } catch (e) {
      mic.current?.close(); mic.current = null
      setError(errorKey(e))
    } finally { setJoining(false) }
  }, [joining, openMic, enter, refreshOngoing])

  const join = useCallback(async (ac: ActiveCall) => {
    if (callRef.current?.id === ac.id || joining) return
    // Meşgulken gelen aramaya geçiş: önce şu ankinden çık
    if (callRef.current) leaveRef.current()
    setJoining(true); setError(null)
    try {
      if (!(await openMic())) return
      await joinCall(ac.id)
      await enter(ac.id, ac.conversation_id)
    } catch (e) {
      mic.current?.close(); mic.current = null
      setError(errorKey(e))
      refreshOngoing()
    } finally { setJoining(false) }
  }, [joining, openMic, enter, refreshOngoing])

  const leave = useCallback(() => {
    const c = callRef.current
    if (sessionRef.current && listeningRef.current) leaveListening()
    teardown()
    if (c) leaveCall(c.id).catch(() => {}).finally(refreshOngoing)
  }, [teardown, refreshOngoing, leaveListening])
  const leaveRef = useRef(leave)
  leaveRef.current = leave

  // Arama sunucuda bittiyse (reddedildi, meşgul, herkes çıktı)
  const endRef = useRef<() => void>(() => {})
  endRef.current = () => {
    if (!callRef.current) return
    if (sessionRef.current && listeningRef.current) leaveListening()
    teardown(); refreshOngoing()
  }

  // Aradığım kişilerin yanıtları
  useEffect(() => {
    if (!call || !me) return
    return subscribeCallResponses(call.id, (r) => {
      if (r.user_id === me || r.status === 'joined') return
      const conv = convRef.current?.find((c) => c.id === call.conversationId)
      const name = conv?.members.find((x) => x.id === r.user_id)?.display_name ?? '?'
      flash(r.status === 'busy' ? 'call.response.busy' : 'call.response.declined', { name })
      // Birebirde karşı taraf açmadan reddettiyse arama biter
      if (conv?.kind === 'direct' && !hadOthers.current) endRef.current()
    })
  }, [call, me, flash])

  // Birisi katılınca "aranıyor" biter; birebirde karşı taraf çıkınca arama kapanır
  useEffect(() => {
    if (!call) return
    if (participants.length > 1) { hadOthers.current = true; setOutgoing(false); return }
    if (!hadOthers.current) return
    const conv = convRef.current?.find((c) => c.id === call.conversationId)
    if (conv?.kind !== 'direct') return
    const timer = setTimeout(() => { flash('call.response.ended'); leaveRef.current() }, 4000)
    return () => clearTimeout(timer)
  }, [call, participants, flash])

  // Aranıyor sesi; birebirde 45 sn açılmazsa arama düşer
  useEffect(() => {
    if (!call || !outgoing) return
    const stop = ring('out')
    const conv = convRef.current?.find((c) => c.id === call.conversationId)
    const timer = conv?.kind === 'direct' ? setTimeout(() => { flash('call.response.noAnswer'); leaveRef.current() }, 45_000) : undefined
    const stopRing = setTimeout(stop, 45_000)
    return () => { stop(); clearTimeout(timer); clearTimeout(stopRing) }
  }, [call, outgoing, flash])

  // "Buradayım" sinyali; arama bitmişse çık
  useEffect(() => {
    if (!call) return
    const beat = () => callHeartbeat(call.id).then((list) => {
      if (!list.length && callRef.current?.id === call.id) { teardown(); refreshOngoing() }
    }).catch(() => {})
    const timer = setInterval(beat, 15_000)
    return () => clearInterval(timer)
  }, [call, teardown, refreshOngoing])

  // Uygulama kapanırken aramadan çık
  useEffect(() => {
    const onUnload = () => { const c = callRef.current; if (c) void leaveCall(c.id) }
    window.addEventListener('beforeunload', onUnload)
    return () => window.removeEventListener('beforeunload', onUnload)
  }, [])

  // Oturum kapanınca
  useEffect(() => { if (!me && callRef.current) teardown() }, [me, teardown])

  // ------------------------------------------------------------ Ses ayarları canlı uygulanır
  const inputKey = `${prefs.inputId}|${prefs.noiseSuppression}|${prefs.echoCancellation}|${prefs.autoGain}`
  const lastInput = useRef(inputKey)
  useEffect(() => {
    if (!call || !mic.current) { lastInput.current = inputKey; return }
    if (lastInput.current === inputKey) return
    lastInput.current = inputKey
    mic.current.useInput(getAudioPrefs()).catch(() => setError('call.errors.mic'))
  }, [inputKey, call])

  useEffect(() => { mic.current?.apply(prefs) }, [prefs, call])

  useEffect(() => {
    for (const [id, p] of peers.current) applyPeerAudio(id, p.audio)
  }, [prefs.outputId, prefs.peerVolume, prefs.peerMuted, applyPeerAudio])

  // Bas-konuş (pencere odaktayken; yazı alanlarında çalışmaz)
  useEffect(() => {
    if (!call || !prefs.ptt) { if (mic.current) mic.current.pttDown = false; setPttActive(false); return }
    const set = (v: boolean) => { if (mic.current) mic.current.pttDown = v; setPttActive(v) }
    const down = (e: KeyboardEvent) => { if (e.code === prefs.pttKey && !e.repeat && !isEditable(e.target)) { set(true); e.preventDefault() } }
    const up = (e: KeyboardEvent) => { if (e.code === prefs.pttKey) set(false) }
    const blur = () => set(false)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur); set(false) }
  }, [call, prefs.ptt, prefs.pttKey])

  // Konuşma göstergesi + konuşulurken müziği kıs
  useEffect(() => {
    if (!call) return
    const buf = new Uint8Array(512)
    let lastTalk = 0
    const timer = setInterval(() => {
      const s = new Set<string>()
      const pipe = mic.current
      if (me && pipe && pipe.isOpen() && pipe.getLevel() > SPEAKING_LEVEL) s.add(me)
      const p = getAudioPrefs()
      let othersTalking = false
      for (const [id, peer] of peers.current) {
        if (p.peerMuted[id]) continue
        if (analyserLevel(peer.analyser, buf) > SPEAKING_LEVEL) { s.add(id); othersTalking = true }
      }
      setSpeaking((cur) => (cur.size === s.size && [...s].every((x) => cur.has(x)) ? cur : s))
      // Konuşma bitince 1,2 sn sonra müzik eski düzeyine döner
      if (othersTalking) lastTalk = Date.now()
      musicRef.current.setDuck(p.duck && Date.now() - lastTalk < 1200 ? p.duckLevel / 100 : 1)
    }, 150)
    return () => { clearInterval(timer); musicRef.current.setDuck(1) }
  }, [call, me])

  const toggleMute = useCallback(() => {
    setMuted((m) => {
      if (mic.current) mic.current.muted = !m
      return !m
    })
  }, [])

  const micLevel = useCallback(() => mic.current?.getLevel() ?? 0, [])

  const value = useMemo<CallState>(() => ({
    call, joining, participants, peerStates, speaking, muted, pttActive, error, notice, outgoing, ongoing, ringing,
    session, listening, invite, suggestions,
    start, join, leave, toggleMute,
    dismissRinging: () => {
      if (ringing && !ringing.busy) declineCall(ringing.id).catch(() => {})
      setRinging(null)
    },
    clearError: () => setError(null),
    micLevel, startListening, acceptInvite,
    declineInvite: () => { declined.current = invite; setInvite(null) },
    leaveListening, endListening, passHost, takeSuggestion, dropSuggestion
  }), [call, joining, participants, peerStates, speaking, muted, pttActive, error, notice, outgoing, ongoing, ringing, session, listening, invite, suggestions,
    start, join, leave, toggleMute, micLevel, startListening, acceptInvite, leaveListening, endListening, passHost, takeSuggestion, dropSuggestion])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useCall(): CallState {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useCall outside CallProvider')
  return ctx
}
