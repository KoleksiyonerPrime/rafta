import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { errorKey } from '../../lib/api'
import { isBlockedLocally } from '../../lib/safety'
import { callHeartbeat, ICE_SERVERS, joinCall, leaveCall, myActiveCalls, startCall, subscribeCalls, type ActiveCall } from '../../lib/calls'
import { useChat } from '../chat/ChatProvider'
import { useMusic, type MusicSync } from '../music/MusicProvider'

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

interface CallState {
  /** İçinde bulunduğum arama */
  call: { id: string; conversationId: string; startedAt: number } | null
  joining: boolean
  /** Aramada şu an bulunanlar (ben dahil) */
  participants: string[]
  peerStates: Record<string, PeerState>
  speaking: Set<string>
  muted: boolean
  error: string | null
  /** Sohbetlerimdeki süren aramalar (sohbet kimliğine göre) */
  ongoing: Map<string, ActiveCall>
  /** Gelen arama (çalıyor) */
  ringing: ActiveCall | null
  listenTogether: boolean
  start: (conversationId: string) => Promise<void>
  join: (call: ActiveCall) => Promise<void>
  leave: () => void
  toggleMute: () => void
  dismissRinging: () => void
  setListenTogether: (v: boolean) => void
  clearError: () => void
}

const Ctx = createContext<CallState | null>(null)

type Signal =
  | { from: string; to: string; type: 'offer' | 'answer'; sdp: RTCSessionDescriptionInit }
  | { from: string; to: string; type: 'ice'; candidate: RTCIceCandidateInit }

/** Kısa, yumuşak bir zil sesi (dosya gerektirmez) */
function ring(): () => void {
  let ctx: AudioContext | null = null
  try { ctx = new AudioContext() } catch { return () => {} }
  const c = ctx
  const beep = () => {
    const now = c.currentTime
    for (const [i, f] of [660, 880].entries()) {
      const o = c.createOscillator(); const g = c.createGain()
      o.frequency.value = f; o.type = 'sine'
      g.gain.setValueAtTime(0, now + i * 0.22)
      g.gain.linearRampToValueAtTime(0.08, now + i * 0.22 + 0.03)
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.22 + 0.2)
      o.connect(g).connect(c.destination); o.start(now + i * 0.22); o.stop(now + i * 0.22 + 0.22)
    }
  }
  beep()
  const timer = setInterval(beep, 2200)
  return () => { clearInterval(timer); c.close().catch(() => {}) }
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

  const [call, setCall] = useState<CallState['call']>(null)
  const [joining, setJoining] = useState(false)
  const [participants, setParticipants] = useState<string[]>([])
  const [peerStates, setPeerStates] = useState<Record<string, PeerState>>({})
  const [speaking, setSpeaking] = useState<Set<string>>(new Set())
  const [muted, setMuted] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ongoing, setOngoing] = useState<Map<string, ActiveCall>>(new Map())
  const [ringing, setRinging] = useState<ActiveCall | null>(null)
  const [listenTogether, setListenTogetherState] = useState(false)

  const local = useRef<MediaStream | null>(null)
  const peers = useRef(new Map<string, Peer>())
  const channel = useRef<RealtimeChannel | null>(null)
  const callRef = useRef(call)
  callRef.current = call
  const audioCtx = useRef<AudioContext | null>(null)
  const localAnalyser = useRef<AnalyserNode | null>(null)
  const listenRef = useRef(listenTogether)
  listenRef.current = listenTogether
  const convRef = useRef(conversations)
  convRef.current = conversations

  // ------------------------------------------------------------ Süren aramalar
  const refreshOngoing = useCallback(() => {
    myActiveCalls().then((list) => setOngoing(new Map(list.map((c) => [c.conversation_id, c])))).catch(() => {})
  }, [])

  useEffect(() => {
    if (!me) return
    refreshOngoing()
    const off = subscribeCalls((event, row) => {
      if (event === 'UPDATE' && row.ended_at) {
        setOngoing((m) => { const n = new Map(m); n.delete(row.conversation_id); return n })
        setRinging((r) => (r?.id === row.id ? null : r))
        return
      }
      if (event !== 'INSERT') return
      const ac: ActiveCall = { ...row, participants: [row.started_by] }
      setOngoing((m) => new Map(m).set(row.conversation_id, ac))
      if (row.started_by === me || callRef.current || isBlockedLocally(row.started_by)) return
      const conv = convRef.current?.find((c) => c.id === row.conversation_id)
      if (!conv || conv.muted || conv.my_status !== 'active') return
      setRinging(ac)
      const caller = conv.members.find((x) => x.id === row.started_by)
      window.desktop?.notifyMessage({
        title: conv.kind === 'group' ? conv.title ?? t('call.groupCall') : caller?.display_name ?? t('call.incoming'),
        body: conv.kind === 'group' ? t('call.groupCallFrom', { name: caller?.display_name ?? '?' }) : t('call.incomingBody'),
        conversationId: conv.id
      })
    })
    // Katılımcı sayıları gerçek zamanlı gelmez; ara sıra tazele
    const timer = setInterval(refreshOngoing, 30_000)
    return () => { off(); clearInterval(timer) }
  }, [me, refreshOngoing, t])

  // Zil 30 sn çalar
  useEffect(() => {
    if (!ringing) return
    const stop = ring()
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
    const peer: Peer = { pc, audio, pendingIce: [] }
    peers.current.set(id, peer)
    setPeerState(id, 'connecting')

    for (const track of local.current?.getTracks() ?? []) pc.addTrack(track, local.current!)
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
  }, [closePeer, me, send, setPeerState])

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

  // ------------------------------------------------------------ Aramaya gir / çık
  const teardown = useCallback(() => {
    for (const id of [...peers.current.keys()]) closePeer(id)
    if (channel.current) { supabase.removeChannel(channel.current); channel.current = null }
    for (const tr of local.current?.getTracks() ?? []) tr.stop()
    local.current = null
    localAnalyser.current = null
    audioCtx.current?.close().catch(() => {})
    audioCtx.current = null
    setCall(null); setParticipants([]); setPeerStates({}); setSpeaking(new Set()); setMuted(false)
    setListenTogetherState(false)
  }, [closePeer])

  const enter = useCallback(async (callId: string, conversationId: string) => {
    if (!me) return
    const stream = local.current
    if (!stream) return
    setCall({ id: callId, conversationId, startedAt: Date.now() })
    setRinging(null)
    try {
      const ctx = audioCtx.current ?? (audioCtx.current = new AudioContext())
      const an = ctx.createAnalyser(); an.fftSize = 512
      ctx.createMediaStreamSource(stream).connect(an)
      localAnalyser.current = an
    } catch { /* yok say */ }

    const ch = supabase.channel(`call:${callId}`, {
      config: { private: true, broadcast: { self: false }, presence: { key: me, enabled: true } }
    })
    channel.current = ch
    ch.on('broadcast', { event: 'signal' }, ({ payload }) => { void onSignal(payload as Signal) })
      .on('broadcast', { event: 'music' }, ({ payload }) => {
        if (listenRef.current && payload && typeof payload === 'object') musicRef.current.applyRemote(payload as MusicSync)
      })
      .on('broadcast', { event: 'music-req' }, () => {
        const snap = musicRef.current.snapshot()
        if (listenRef.current && snap.queue.length) ch.send({ type: 'broadcast', event: 'music', payload: snap }).catch(() => {})
      })
      .on('presence', { event: 'sync' }, () => syncPeers(Object.keys(ch.presenceState())))
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') ch.track({ at: Date.now() }).catch(() => {})
        else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') setError('call.errors.connection')
      })
  }, [me, onSignal, syncPeers])

  const getMic = useCallback(async (): Promise<boolean> => {
    try {
      local.current = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false
      })
      return true
    } catch {
      setError('call.errors.mic')
      return false
    }
  }, [])

  const start = useCallback(async (conversationId: string) => {
    if (callRef.current || joining) return
    setJoining(true); setError(null)
    try {
      if (!(await getMic())) return
      const id = await startCall(conversationId)
      await enter(id, conversationId)
      refreshOngoing()
    } catch (e) {
      for (const tr of local.current?.getTracks() ?? []) tr.stop()
      local.current = null
      setError(errorKey(e))
    } finally { setJoining(false) }
  }, [joining, getMic, enter, refreshOngoing])

  const join = useCallback(async (ac: ActiveCall) => {
    if (callRef.current?.id === ac.id || joining) return
    if (callRef.current) return
    setJoining(true); setError(null)
    try {
      if (!(await getMic())) return
      await joinCall(ac.id)
      await enter(ac.id, ac.conversation_id)
    } catch (e) {
      for (const tr of local.current?.getTracks() ?? []) tr.stop()
      local.current = null
      setError(errorKey(e))
      refreshOngoing()
    } finally { setJoining(false) }
  }, [joining, getMic, enter, refreshOngoing])

  const leave = useCallback(() => {
    const c = callRef.current
    teardown()
    if (c) leaveCall(c.id).catch(() => {}).finally(refreshOngoing)
  }, [teardown, refreshOngoing])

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

  // Konuşma göstergesi
  useEffect(() => {
    if (!call) return
    const buf = new Uint8Array(256)
    const level = (an?: AnalyserNode | null) => {
      if (!an) return 0
      an.getByteTimeDomainData(buf)
      let sum = 0
      for (const v of buf) { const d = v - 128; sum += d * d }
      return Math.sqrt(sum / buf.length)
    }
    const timer = setInterval(() => {
      const s = new Set<string>()
      if (me && !muted && level(localAnalyser.current) > 6) s.add(me)
      for (const [id, p] of peers.current) if (level(p.analyser) > 6) s.add(id)
      setSpeaking((cur) => (cur.size === s.size && [...s].every((x) => cur.has(x)) ? cur : s))
    }, 200)
    return () => clearInterval(timer)
  }, [call, me, muted])

  const toggleMute = useCallback(() => {
    setMuted((m) => {
      for (const tr of local.current?.getAudioTracks() ?? []) tr.enabled = m
      return !m
    })
  }, [])

  // ------------------------------------------------------------ Birlikte dinle
  useEffect(() => {
    if (!listenTogether || !call) return
    const ch = channel.current
    const m = musicRef.current
    const off = m.onLocalChange((s) => { ch?.send({ type: 'broadcast', event: 'music', payload: s }).catch(() => {}) })
    // Açınca: çalan bir şey varsa paylaş, yoksa diğerlerinden iste
    const snap = m.snapshot()
    if (snap.queue.length) ch?.send({ type: 'broadcast', event: 'music', payload: snap }).catch(() => {})
    else ch?.send({ type: 'broadcast', event: 'music-req', payload: {} }).catch(() => {})
    return off
  }, [listenTogether, call])

  const value = useMemo<CallState>(() => ({
    call, joining, participants, peerStates, speaking, muted, error, ongoing, ringing, listenTogether,
    start, join, leave, toggleMute,
    dismissRinging: () => setRinging(null),
    setListenTogether: setListenTogetherState,
    clearError: () => setError(null)
  }), [call, joining, participants, peerStates, speaking, muted, error, ongoing, ringing, listenTogether, start, join, leave, toggleMute])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useCall(): CallState {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useCall outside CallProvider')
  return ctx
}
