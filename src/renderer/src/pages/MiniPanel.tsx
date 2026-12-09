import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { ExternalLink, Mic, MicOff, Pause, PhoneOff, Play, SkipBack, SkipForward, Square, Timer, X } from 'lucide-react'
import type { MiniCommand, MiniState } from '../lib/miniPanel'
import { REMOTE_LOADED, ytEmbedSrc } from '../lib/ytBridge'

const drag = { WebkitAppRegion: 'drag' } as CSSProperties
const noDrag = { WebkitAppRegion: 'no-drag' } as CSSProperties
const YT_ORIGIN = /^https:\/\/www\.youtube(-nocookie)?\.com$/

function elapsedText(since: number | null, now: number): string {
  if (!since) return ''
  const s = Math.max(0, Math.floor((now - since) / 1000))
  const h = Math.floor(s / 3600)
  const mm = String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, '0')
  return `${h ? `${h}:` : ''}${mm}:${String(s % 60).padStart(2, '0')}`
}

/** Tepsi mini paneli (ayrı küçük pencere): müzik ve sesli arama */
export default function MiniPanel() {
  const { t } = useTranslation()
  const bridge = window.desktop?.mini
  const [state, setState] = useState<MiniState | null>(null)
  const [now, setNow] = useState(Date.now())
  const boxRef = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement | null>(null)

  useEffect(() => {
    document.documentElement.classList.add('mini-panel')
    if (!bridge) return
    const off = bridge.onState((s) => setState(s && typeof s === 'object' ? (s as MiniState) : null))
    bridge.hello()
    return off
  }, [bridge])

  // YouTube oynatıcı <-> ana pencere
  useEffect(() => {
    if (!bridge) return
    const onMsg = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow || !YT_ORIGIN.test(e.origin)) return
      bridge.ytIn(typeof e.data === 'string' ? e.data : JSON.stringify(e.data))
    }
    window.addEventListener('message', onMsg)
    const off = bridge.onYtOut((msg) => {
      if (typeof msg === 'string') frame.current?.contentWindow?.postMessage(msg, 'https://www.youtube-nocookie.com')
    })
    return () => { window.removeEventListener('message', onMsg); off() }
  }, [bridge])
  const frameRef = useCallback((el: HTMLIFrameElement | null) => {
    frame.current = el
    if (el) el.addEventListener('load', () => bridge?.ytIn(REMOTE_LOADED))
  }, [bridge])

  // Arama süresi
  const callStart = state?.call?.startedAt ?? null
  const readStart = state?.reading?.startedAt ?? null
  useEffect(() => {
    if (!callStart && !readStart) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [callStart, readStart])

  // Pencere içeriğe göre boyutlansın
  useEffect(() => {
    const el = boxRef.current
    if (!el || !bridge) return
    const ro = new ResizeObserver(() => bridge.size(el.getBoundingClientRect().height))
    ro.observe(el)
    return () => ro.disconnect()
  }, [bridge, !!state]) // eslint-disable-line react-hooks/exhaustive-deps

  const cmd = (c: MiniCommand) => bridge?.cmd(c)
  if (!state || (!state.music && !state.call && !state.reading)) return <div ref={boxRef} />
  const { music, call, reading } = state
  const btn = 'grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted transition hover:bg-panel-2 hover:text-text disabled:opacity-40'

  return (
    <div ref={boxRef} className="p-2">
      <div className="overflow-hidden rounded-[1.1rem] border border-line/70 bg-panel text-text" style={{ boxShadow: '0 8px 28px rgba(0,0,0,.45)' }}>
        {/* Başlık: tutup taşı */}
        <div className="flex h-9 items-center gap-2 pl-3.5 pr-1.5" style={drag}>
          <span className="font-display text-sm font-semibold tracking-tight">Rafta</span>
          <span className="flex-1" />
          <button className={btn} style={noDrag} onClick={() => cmd('open')} title={t('mini.open')}><ExternalLink size={14} /></button>
          <button className={btn} style={noDrag} onClick={() => cmd('close')} title={t('mini.close')}><X size={15} /></button>
        </div>

        {music && (
          <div>
            {music.yt && (
              <iframe key={music.yt.n} ref={frameRef} title="YouTube" width={356} height={200} className="mx-auto block bg-black"
                src={ytEmbedSrc(music.yt.id, music.yt.start, music.yt.autoplay)} allow="autoplay; encrypted-media" style={noDrag} />
            )}
            {music.spotify && (
              <iframe key={music.spotify} title="Spotify" width={356} height={80} className="mx-auto block" src={music.spotify}
                allow="autoplay; clipboard-write; encrypted-media" style={noDrag} />
            )}
            <div className="flex items-center gap-0.5 py-1.5 pl-3.5 pr-1.5">
              <div className="min-w-0 flex-1">
                <div className="bidi truncate text-xs font-medium">{music.title}</div>
                {music.artist && <div className="bidi truncate text-[11px] text-muted">{music.artist}</div>}
              </div>
              <button className={btn} style={noDrag} onClick={() => cmd('prev')} disabled={music.locked || !music.canPrev} title={t('music.prev')}><SkipBack size={14} /></button>
              {music.source === 'yt' && (
                <button className={btn} style={noDrag} onClick={() => cmd('toggle')} disabled={music.locked} title={music.playing ? t('music.pause') : t('music.play')}>
                  {music.playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" className="translate-x-px" />}
                </button>
              )}
              <button className={btn} style={noDrag} onClick={() => cmd('next')} disabled={music.locked || !music.canNext} title={t('music.next')}><SkipForward size={14} /></button>
            </div>
          </div>
        )}

        {call && (
          <div className={`px-3.5 pb-3 pt-2 ${music ? 'border-t border-line/60' : ''}`}>
            <div className="flex items-center gap-2">
              <span className="relative grid h-2.5 w-2.5 shrink-0 place-items-center"><span className="absolute h-full w-full animate-ping rounded-full bg-emerald-400/60" /><span className="h-2 w-2 rounded-full bg-emerald-400" /></span>
              <span className="bidi min-w-0 flex-1 truncate text-sm font-medium">{call.title}</span>
              <span className="text-xs tabular-nums text-muted">{elapsedText(callStart, now)}</span>
            </div>
            <div className="mt-2.5 flex items-center gap-2">
              <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
                {call.people.map((p) => (
                  <span key={p.id} title={p.name} className={`relative rounded-full p-[2px] transition ${p.speaking ? 'bg-emerald-400' : 'bg-transparent'}`}>
                    {p.avatar
                      ? <img src={p.avatar} alt="" referrerPolicy="no-referrer" className="h-7 w-7 rounded-full object-cover" />
                      : <span className="grid h-7 w-7 place-items-center rounded-full bg-panel-2 text-[11px] font-semibold">{p.name.slice(0, 1).toUpperCase()}</span>}
                    {p.muted && <span className="absolute -bottom-0.5 -right-0.5 grid h-3.5 w-3.5 place-items-center rounded-full bg-red-500 text-white ring-2 ring-panel"><MicOff size={8} /></span>}
                  </span>
                ))}
              </div>
              <button onClick={() => cmd('mute')} style={noDrag} title={call.muted ? t('call.unmute') : t('call.mute')}
                className={`grid h-9 w-9 shrink-0 place-items-center rounded-full transition ${call.muted ? 'bg-red-500/15 text-red-300' : 'bg-panel-2 text-text hover:bg-line/60'}`}>
                {call.muted ? <MicOff size={16} /> : <Mic size={16} />}
              </button>
              <button onClick={() => cmd('leave')} style={noDrag} title={t('call.leave')}
                className="grid h-9 w-11 shrink-0 place-items-center rounded-full bg-red-500/90 text-white transition hover:bg-red-500"><PhoneOff size={16} /></button>
            </div>
          </div>
        )}

        {reading && (
          <div className={`flex items-center gap-2.5 py-2 pl-3.5 pr-2 ${music || call ? 'border-t border-line/60' : ''}`} data-testid="mini-reading">
            <Timer size={16} className="shrink-0 text-accent" />
            <div className="min-w-0 flex-1">
              <div className="bidi truncate text-xs font-medium">{reading.title || reading.label}</div>
              <div className="text-[11px] text-muted">{reading.label}</div>
            </div>
            <span className="font-display text-base font-semibold tabular-nums">{elapsedText(readStart, now)}</span>
            <button onClick={() => cmd('readstop')} style={noDrag} title={reading.stopLabel}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-accent text-white transition hover:brightness-110"><Square size={11} fill="currentColor" /></button>
          </div>
        )}
      </div>
    </div>
  )
}
