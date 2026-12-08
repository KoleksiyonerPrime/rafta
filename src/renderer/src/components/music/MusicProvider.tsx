import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { YTBridge, YT_STATE, type YTEvent } from '../../lib/ytBridge'
import { clearNowPlaying, cleanTrack, sameTrack, setNowPlaying, shareNowPlaying, type Track } from '../../lib/music'
import MusicSearchModal from './MusicSearchModal'

/** "Birlikte dinle" için paylaşılan durum */
export interface MusicSync {
  queue: Track[]
  index: number
  playing: boolean
  position: number
  /** gönderenin saatine göre (ms) */
  at: number
}

interface MusicState {
  queue: Track[]
  index: number
  current: Track | null
  playing: boolean
  position: number
  duration: number
  volume: number
  expanded: boolean
  error: string | null
  /** YouTube iframe'i bu anahtar değişince yeniden kurulur */
  ytMount: { id: string; start: number; autoplay: boolean } | null
  bridge: YTBridge
  playNow: (tracks: Track | Track[], start?: number) => void
  enqueue: (t: Track) => void
  remove: (i: number) => void
  clear: () => void
  jump: (i: number) => void
  toggle: () => void
  next: () => void
  prev: () => void
  seek: (sec: number) => void
  setVolume: (v: number) => void
  setExpanded: (v: boolean) => void
  /** Müzik arama penceresi; onPick verilirse seçilen parça çalınmaz, geri verilir */
  openSearch: (onPick?: (t: Track) => void) => void
  /** Yerel değişiklikleri dinle (birlikte dinle) */
  onLocalChange: (cb: (s: MusicSync) => void) => () => void
  /** Uzaktan gelen durumu uygula */
  applyRemote: (s: MusicSync) => void
  snapshot: () => MusicSync
  /** Birlikte dinlemede DJ başkasıyken: denetimler kapalı, eklenenler öneri olarak gider */
  locked: boolean
  setLock: (lock: { onSuggest: (t: Track) => void } | null) => void
  /** Biri konuşurken müziği kıs (1 = tam ses) */
  setDuck: (factor: number) => void
  /** Pencere tepsideyken oynatıcı mini panelde: send o paneldeki YouTube'a mesaj iletir (null: geri al) */
  remote: boolean
  remoteMount: { id: string; start: number; autoplay: boolean; n: number } | null
  setRemote: (send: ((msg: string) => void) | null) => void
}

const Ctx = createContext<MusicState | null>(null)

function loadSaved(): { queue: Track[]; index: number } {
  try {
    const s = JSON.parse(localStorage.getItem('musicQueue') ?? 'null')
    if (s && Array.isArray(s.queue)) return { queue: s.queue.slice(0, 200), index: Math.max(0, Math.min(s.index | 0, s.queue.length - 1)) }
  } catch { /* yok say */ }
  return { queue: [], index: 0 }
}

export function MusicProvider({ children }: { children: ReactNode }) {
  const saved = useMemo(loadSaved, [])
  const [queue, setQueue] = useState<Track[]>(saved.queue)
  const [index, setIndex] = useState(saved.index)
  const [playing, setPlaying] = useState(false)
  const [position, setPosition] = useState(0)
  const [duration, setDuration] = useState(0)
  const [volume, setVolumeState] = useState(() => { try { return Number(localStorage.getItem('musicVolume') ?? 80) } catch { return 80 } })
  const [expanded, setExpanded] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [ytMount, setYtMount] = useState<MusicState['ytMount']>(null)
  const [remote, setRemoteState] = useState(false)
  const [remoteMount, setRemoteMount] = useState<MusicState['remoteMount']>(null)
  const remoteRef = useRef(false)
  const remoteSeq = useRef(0)
  const [search, setSearch] = useState<{ onPick?: (t: Track) => void } | null>(null)
  const [locked, setLocked] = useState(false)
  const lockRef = useRef<{ onSuggest: (t: Track) => void } | null>(null)
  const duckRef = useRef(1)
  const volRef = useRef(volume)
  volRef.current = volume
  const effVol = () => Math.round(volRef.current * duckRef.current)

  const current = queue[index] ?? null
  const st = useRef({ queue, index, playing, position, current })
  st.current = { queue, index, playing, position, current }

  // ---------------------------------------------------------------- YouTube köprüsü
  const nextRef = useRef<() => void>(() => {})
  const bridge = useMemo(() => new YTBridge((e: YTEvent) => {
    if (e.type === 'info') {
      if (typeof e.info.currentTime === 'number') setPosition(e.info.currentTime)
      if (typeof e.info.duration === 'number' && e.info.duration > 0) setDuration(e.info.duration)
      if (typeof e.info.playerState === 'number') onState(e.info.playerState)
    } else if (e.type === 'ready') {
      // Oynatıcı hazır: kayıtlı ses düzeyini uygula
      setTimeout(() => bridgeRef.current?.command('setVolume', [effVol()]), 0)
    } else if (e.type === 'state') {
      onState(e.state)
    } else if (e.type === 'error') {
      setError(e.code === 101 || e.code === 150 || e.code === 153 ? 'embedBlocked' : e.code === 100 ? 'notFound' : 'playback')
      setPlaying(false)
      // Gömülmeye kapalı ya da silinmiş video: kısa bir uyarıdan sonra sıradakine geç
      setTimeout(() => nextRef.current(), 2500)
    }
  }), [])
  function onState(s: number) {
    if (s === YT_STATE.PLAYING) { setPlaying(true); setError(null) }
    else if (s === YT_STATE.PAUSED || s === YT_STATE.CUED) setPlaying(false)
    else if (s === YT_STATE.ENDED) { setPlaying(false); nextRef.current() }
  }
  const bridgeRef = useRef<YTBridge | null>(null)
  bridgeRef.current = bridge
  useEffect(() => () => bridge.destroy(), [bridge])

  // Kuyruğu sakla (uygulama yeniden açılınca kaldığı yerden; kendiliğinden çalmaz)
  useEffect(() => {
    try { localStorage.setItem('musicQueue', JSON.stringify({ queue: queue.slice(0, 200), index })) } catch { /* yok say */ }
  }, [queue, index])

  // Çalan parçayı oynatıcıya yükle
  const startTrack = useCallback((t: Track | null, start = 0, autoplay = true) => {
    setError(null); setPosition(start); setDuration(t?.d ?? 0)
    if (!t) { setYtMount(null); setPlaying(false); return }
    if (t.s === 'yt') {
      // Mini paneldeyken yeni parça orada yeni bir oynatıcıyla açılır
      if (remoteRef.current) { setRemoteMount({ id: t.id, start, autoplay, n: ++remoteSeq.current }); setPlaying(autoplay) }
      else if (bridge.isAttached) { bridge.load(t.id, start, autoplay); setPlaying(autoplay) }
      else setYtMount({ id: t.id, start, autoplay })
    } else {
      setYtMount(null)          // Spotify kendi oynatıcısında; YouTube durur
      if (remoteRef.current) setRemoteMount(null)
      setPlaying(false)
    }
  }, [bridge])

  // ---------------------------------------------------------------- Birlikte dinle
  const listeners = useRef(new Set<(s: MusicSync) => void>())
  const snapshot = useCallback((): MusicSync => ({
    queue: st.current.queue, index: st.current.index, playing: st.current.playing, position: st.current.position, at: Date.now()
  }), [])
  const pendingEmit = useRef<Partial<MusicSync> | null>(null)
  const emitLocal = useCallback((patch: Partial<MusicSync> = {}) => {
    pendingEmit.current = { ...(pendingEmit.current ?? {}), ...patch }
    // Durum güncellendikten sonra gönder
    queueMicrotask(() => setTimeout(() => {
      const p = pendingEmit.current
      pendingEmit.current = null
      if (!p || listeners.current.size === 0) return
      const s = { ...snapshot(), ...p, at: Date.now() }
      for (const l of listeners.current) l(s)
    }, 0))
  }, [snapshot])

  const onLocalChange = useCallback((cb: (s: MusicSync) => void) => {
    listeners.current.add(cb)
    return () => { listeners.current.delete(cb) }
  }, [])

  const applyRemote = useCallback((s: MusicSync) => {
    const q = (Array.isArray(s.queue) ? s.queue : []).slice(0, 200).map(cleanTrack)
    const i = Math.max(0, Math.min(s.index | 0, q.length - 1))
    const pos = Math.max(0, s.position + (s.playing ? (Date.now() - s.at) / 1000 : 0))
    const prev = st.current.current
    setQueue(q); setIndex(i)
    const t = q[i] ?? null
    const play = s.playing
    if (!sameTrack(prev, t)) { startTrack(t, pos, play); return }
    if (t?.s === 'yt') {
      if (Math.abs(st.current.position - pos) > 2.5) bridge.command('seekTo', [pos, true])
      if (play !== st.current.playing) bridge.command(play ? 'playVideo' : 'pauseVideo')
      setPlaying(play)
    }
  }, [bridge, startTrack])

  // ---------------------------------------------------------------- Komutlar
  const playNow = useCallback((tracks: Track | Track[], start = 0) => {
    const list = (Array.isArray(tracks) ? tracks : [tracks]).map(cleanTrack)
    if (!list.length) return
    const i = Math.max(0, Math.min(start, list.length - 1))
    if (lockRef.current) { lockRef.current.onSuggest(list[i]); return }
    setQueue(list); setIndex(i); setExpanded(true)
    startTrack(list[i], 0, true)
    emitLocal({ queue: list, index: i, playing: list[i].s === 'yt', position: 0 })
  }, [startTrack, emitLocal])

  const enqueue = useCallback((t: Track) => {
    const clean = cleanTrack(t)
    if (lockRef.current) { lockRef.current.onSuggest(clean); return }
    const q = [...st.current.queue, clean].slice(-200)
    setQueue(q)
    if (!st.current.current) { setIndex(q.length - 1); startTrack(clean, 0, true) }
    emitLocal({ queue: q, index: st.current.current ? st.current.index : q.length - 1 })
  }, [startTrack, emitLocal])

  const jump = useCallback((i: number) => {
    const q = st.current.queue
    if (lockRef.current || i < 0 || i >= q.length) return
    setIndex(i); startTrack(q[i], 0, true)
    emitLocal({ index: i, playing: q[i].s === 'yt', position: 0 })
  }, [startTrack, emitLocal])

  const next = useCallback(() => {
    if (lockRef.current) return
    const { queue: q, index: i } = st.current
    if (i < q.length - 1) jump(i + 1)
    else { setPlaying(false); bridge.command('pauseVideo'); emitLocal({ playing: false }) }
  }, [jump, bridge, emitLocal])
  nextRef.current = next

  const prev = useCallback(() => {
    if (lockRef.current) return
    if (st.current.position > 5 && st.current.current?.s === 'yt') { bridge.command('seekTo', [0, true]); emitLocal({ position: 0 }); return }
    if (st.current.index > 0) jump(st.current.index - 1)
  }, [jump, bridge, emitLocal])

  const remove = useCallback((i: number) => {
    const { queue: q, index: cur } = st.current
    if (lockRef.current || i < 0 || i >= q.length) return
    const nq = q.filter((_, k) => k !== i)
    setQueue(nq)
    let ni = cur
    if (i < cur) ni = cur - 1
    else if (i === cur) { ni = Math.min(cur, nq.length - 1); startTrack(nq[ni] ?? null, 0, st.current.playing) }
    setIndex(Math.max(0, ni))
    emitLocal({ queue: nq, index: Math.max(0, ni) })
  }, [startTrack, emitLocal])

  const clear = useCallback(() => {
    if (lockRef.current) return
    setQueue([]); setIndex(0); startTrack(null)
    emitLocal({ queue: [], index: 0, playing: false, position: 0 })
  }, [startTrack, emitLocal])

  const toggle = useCallback(() => {
    const c = st.current.current
    if (lockRef.current || !c || c.s !== 'yt') return
    if (!bridge.isAttached) { startTrack(c, st.current.position, true); emitLocal({ playing: true }); return }
    const willPlay = !st.current.playing
    bridge.command(willPlay ? 'playVideo' : 'pauseVideo')
    setPlaying(willPlay)
    emitLocal({ playing: willPlay })
  }, [bridge, startTrack, emitLocal])

  const seek = useCallback((sec: number) => {
    if (lockRef.current) return
    bridge.command('seekTo', [Math.max(0, sec), true]); setPosition(sec)
    emitLocal({ position: sec })
  }, [bridge, emitLocal])

  const setVolume = useCallback((v: number) => {
    const n = Math.max(0, Math.min(100, Math.round(v)))
    setVolumeState(n); volRef.current = n; bridge.command('setVolume', [effVol()])
    try { localStorage.setItem('musicVolume', String(n)) } catch { /* yok say */ }
  }, [bridge])
  // Oynatıcı hazır olunca ses düzeyini uygula
  useEffect(() => { if (ytMount) bridge.command('setVolume', [effVol()]) }, [ytMount, bridge]) // eslint-disable-line react-hooks/exhaustive-deps

  const setLock = useCallback((lock: { onSuggest: (t: Track) => void } | null) => {
    lockRef.current = lock
    setLocked(!!lock)
  }, [])
  const setDuck = useCallback((factor: number) => {
    const f = Math.max(0, Math.min(1, factor))
    if (Math.abs(f - duckRef.current) < 0.01) return
    duckRef.current = f
    bridge.command('setVolume', [effVol()])
  }, [bridge]) // eslint-disable-line react-hooks/exhaustive-deps

  // Küçük halde de video görünür kalır (YouTube kuralı), bu yüzden müzik durmaz
  const setExpandedSafe = useCallback((v: boolean) => { setExpanded(v) }, [])

  // ---------------------------------------------------------------- Tepsi mini paneli
  const setRemote = useCallback((send: ((msg: string) => void) | null) => {
    const c = st.current.current
    if (send) {
      if (remoteRef.current) return
      remoteRef.current = true
      setRemoteState(true)
      setRemoteMount(c?.s === 'yt' ? { id: c.id, start: st.current.position, autoplay: st.current.playing, n: ++remoteSeq.current } : null)
      bridge.attachRemote(send)
    } else {
      if (!remoteRef.current) return
      remoteRef.current = false
      bridge.attachRemote(null)
      setRemoteState(false); setRemoteMount(null)
      // Uygulamaya dönünce kaldığı saniyeden devam eder
      if (c?.s === 'yt') setYtMount({ id: c.id, start: st.current.position, autoplay: st.current.playing })
    }
  }, [bridge])

  // ---------------------------------------------------------------- Şu an dinliyor
  const lastShared = useRef<{ key: string; at: number } | null>(null)
  useEffect(() => {
    if (!shareNowPlaying()) return
    const c = current
    if (c && (playing || c.s === 'sp')) {
      const key = `${c.s}:${c.id}`
      const now = Date.now()
      if (lastShared.current?.key === key && now - lastShared.current.at < 4 * 60_000) return
      lastShared.current = { key, at: now }
      const remaining = duration > 0 ? duration - position + 30 : c.d ? c.d + 30 : 600
      setNowPlaying(c, Math.min(remaining, 4 * 60 + 60)).catch(() => {})
      return
    }
    // Durdurulunca bir dakika sonra kaldır
    const timer = setTimeout(() => { if (lastShared.current) { lastShared.current = null; clearNowPlaying().catch(() => {}) } }, 60_000)
    return () => clearTimeout(timer)
  }, [current, playing, duration, position])

  const value: MusicState = {
    queue, index, current, playing, position, duration, volume, expanded, error, ytMount, bridge,
    playNow, enqueue, remove, clear, jump, toggle, next, prev, seek, setVolume,
    setExpanded: setExpandedSafe,
    openSearch: (onPick) => setSearch({ onPick }),
    onLocalChange, applyRemote, snapshot, locked, setLock, setDuck,
    remote, remoteMount, setRemote
  }

  return (
    <Ctx.Provider value={value}>
      {children}
      {search && <MusicSearchModal onPick={search.onPick} onClose={() => setSearch(null)} />}
    </Ctx.Provider>
  )
}

export function useMusic(): MusicState {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useMusic outside MusicProvider')
  return ctx
}
