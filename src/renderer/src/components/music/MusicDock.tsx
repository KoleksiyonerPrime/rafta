import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ChevronDown, ExternalLink, ListMusic, Maximize2, Pause, Play, Plus, SkipBack, SkipForward, Trash2, Volume1, Volume2, VolumeX, X
} from 'lucide-react'
import { useMusic } from './MusicProvider'
import TrackRow from './TrackRow'
import { SourceIcon } from './SourceIcon'
import { externalUrl, formatTime, spotifyEmbed } from '../../lib/music'
import { ytEmbedSrc } from '../../lib/ytBridge'

type Corner = 'tl' | 'tr' | 'bl' | 'br'
interface DockPos { w: number; corner: Corner | null; x: number; y: number }

const STORE = 'musicDock'
const MARGIN = 16
const MIN_W = 320
const BIG_W = 480 // bu genişlikten sonra kontroller videonun dışına taşınır
const SNAP = 56
const SPOTIFY_W = 356
const MINI_W = 356 // küçük hal: YouTube'un en küçük oynatıcı boyutu (200 px yükseklik)
const DEFAULT_POS: DockPos = { w: 356, corner: 'br', x: 0, y: 0 }

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi))
const maxW = () => Math.max(MIN_W, Math.min(window.innerWidth - 2 * MARGIN, ((window.innerHeight - 2 * MARGIN - 56) * 16) / 9))

function loadPos(): DockPos {
  try {
    const p = JSON.parse(localStorage.getItem(STORE) ?? 'null')
    if (p && typeof p.w === 'number') {
      const corner = ['tl', 'tr', 'bl', 'br'].includes(p.corner) ? (p.corner as Corner) : null
      return { w: clamp(p.w, MIN_W, maxW()), corner, x: Number(p.x) || 0, y: Number(p.y) || 0 }
    }
  } catch { /* yok say */ }
  return DEFAULT_POS
}

/** Bırakınca: köşeye yakınsa oraya otur, değilse ekranda kalacak şekilde sınırla */
function settle(r: DOMRect, w: number): DockPos {
  const vw = window.innerWidth, vh = window.innerHeight
  const nearL = r.left <= SNAP, nearR = vw - r.right <= SNAP, nearT = r.top <= SNAP, nearB = vh - r.bottom <= SNAP
  if ((nearL || nearR) && (nearT || nearB)) return { w, corner: `${nearT && !nearB ? 't' : 'b'}${nearL && !nearR ? 'l' : 'r'}` as Corner, x: 0, y: 0 }
  return { w, corner: null, x: clamp(r.left, MARGIN, vw - r.width - MARGIN), y: clamp(r.top, MARGIN, vh - r.height - MARGIN) }
}

/** Sayfalar arasında çalmaya devam eden oynatıcı: sürüklenip köşelere oturur, köşelerinden boyutlanır */
export default function MusicDock({ extra }: { extra?: React.ReactNode }) {
  const { t } = useTranslation()
  const m = useMusic()
  const [showQueue, setShowQueue] = useState(false)
  const [pos, setPosState] = useState<DockPos>(loadPos)
  const [busy, setBusy] = useState<null | 'move' | 'resize'>(null)
  const [hover, setHover] = useState(false)
  const [barAbove, setBarAbove] = useState(false)
  const boxRef = useRef<HTMLDivElement>(null)

  const setPos = useCallback((p: DockPos, persist = false) => {
    setPosState(p)
    if (persist) try { localStorage.setItem(STORE, JSON.stringify(p)) } catch { /* yok say */ }
  }, [])

  // Kontrol şeridi altta yer yoksa üstte açılsın
  const measureBar = useCallback(() => {
    const r = boxRef.current?.getBoundingClientRect()
    if (r) setBarAbove(r.bottom + 150 > window.innerHeight && r.top > 150)
  }, [])

  const drag = useCallback((e: React.PointerEvent, kind: 'move' | 'resize', onMove: (dx: number, dy: number, r0: DOMRect) => DockPos) => {
    const el = boxRef.current
    if (!el || e.button !== 0) return
    e.preventDefault()
    const r0 = el.getBoundingClientRect()
    const sx = e.clientX, sy = e.clientY
    let last: DockPos | null = null
    setBusy(kind)
    const move = (ev: PointerEvent) => { last = onMove(ev.clientX - sx, ev.clientY - sy, r0); setPos(last) }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      setBusy(null)
      // Bir sonraki karede yeni boyutu ölçüp yerleştir
      requestAnimationFrame(() => {
        const r = boxRef.current?.getBoundingClientRect()
        if (r && last) setPos(settle(r, last.w), true)
        measureBar()
      })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }, [setPos, measureBar])

  const startMove = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button, a, input')) return
    const w = pos.w
    drag(e, 'move', (dx, dy, r0) => ({
      w, corner: null,
      x: clamp(r0.left + dx, 0, window.innerWidth - Math.min(r0.width, 120)),
      y: clamp(r0.top + dy, 0, window.innerHeight - 48)
    }))
  }

  const startResize = (e: React.PointerEvent, h: Corner) => {
    e.stopPropagation()
    const fx = h[1] === 'r' ? 1 : -1
    const fy = h[0] === 'b' ? 1 : -1
    drag(e, 'resize', (dx, dy, r0) => {
      const byX = dx * fx, byY = (dy * fy * 16) / 9
      const w = Math.round(clamp(r0.width + (Math.abs(byX) > Math.abs(byY) ? byX : byY), MIN_W, maxW()))
      const h2 = r0.height + ((w - r0.width) * 9) / 16
      return { w, corner: null, x: h[1] === 'l' ? r0.right - w : r0.left, y: h[0] === 't' ? r0.bottom - h2 : r0.top }
    })
  }

  const resetPos = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button, a, input')) return
    setPos(DEFAULT_POS, true)
  }

  // Pencere küçülünce oynatıcı ekranda kalsın
  useEffect(() => {
    const onResize = () => setPosState((p) => {
      const w = clamp(p.w, MIN_W, maxW())
      if (p.corner) return w === p.w ? p : { ...p, w }
      const r = boxRef.current?.getBoundingClientRect()
      const bw = r?.width ?? w, bh = r?.height ?? 300
      return { w, corner: null, x: clamp(p.x, MARGIN, window.innerWidth - bw - MARGIN), y: clamp(p.y, MARGIN, window.innerHeight - bh - MARGIN) }
    })
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  const bridge = m.bridge
  const frameRef = useCallback((el: HTMLIFrameElement | null) => bridge.attach(el), [bridge])
  const c = m.current
  if (!c || m.remote) return null // tepsideyken oynatıcı mini panelde

  const isYt = c.s === 'yt'
  const lock = m.locked
  const VolIcon = m.volume === 0 ? VolumeX : m.volume < 50 ? Volume1 : Volume2
  const iconBtn = 'grid h-8 w-8 place-items-center rounded-full text-muted transition hover:bg-panel-2 hover:text-text disabled:opacity-40'

  // Küçük hal: video görünür kalır (YouTube kuralı), yanında yalnızca temel düğmeler
  const mini = !m.expanded
  const big = isYt && !mini && pos.w >= BIG_W
  const barShown = big && (hover || !m.playing || showQueue || !!busy)
  const posStyle: React.CSSProperties = pos.corner
    ? { [pos.corner[0] === 't' ? 'top' : 'bottom']: MARGIN, [pos.corner[1] === 'l' ? 'left' : 'right']: MARGIN }
    : { left: pos.x, top: pos.y }
  const width = mini ? MINI_W : isYt ? pos.w : SPOTIFY_W
  const videoW = mini ? MINI_W : pos.w
  // Boyut tutamacı ekranın ortasına bakan köşede görünsün
  const grip: Corner = pos.corner ? (`${pos.corner[0] === 't' ? 'b' : 't'}${pos.corner[1] === 'l' ? 'r' : 'l'}` as Corner) : 'br'

  const controls = (
    <div className="px-4 pb-3 pt-3">
      <div className="bidi truncate font-medium">{c.t}</div>
      <div className="flex items-center gap-2 text-xs text-muted">
        <span className="bidi truncate">{c.a ?? (isYt ? 'YouTube' : 'Spotify')}</span>
        <a href={externalUrl(c)} target="_blank" rel="noreferrer" className="ml-auto flex shrink-0 items-center gap-1 hover:text-text">
          {isYt ? t('music.openYouTube') : t('music.openSpotify')}<ExternalLink size={11} />
        </a>
      </div>
      {m.error && <p className="mt-2 text-xs text-amber-200">{t(`music.playErrors.${m.error}`)}</p>}
      {c.s === 'sp' && <p className="mt-2 text-[11px] leading-snug text-muted">{t('music.spotifyNote')}</p>}
      {lock && <p className="mt-2 rounded-lg bg-accent/10 px-2.5 py-1.5 text-[11px] leading-snug text-accent">{t('music.lockedNote')}</p>}

      {isYt && (
        <div className="mt-3 flex items-center gap-2 text-[11px] tabular-nums text-muted">
          <span className="w-9 text-right">{formatTime(m.position)}</span>
          <input type="range" min={0} max={Math.max(1, m.duration)} step={1} value={Math.min(m.position, m.duration || 0)}
            onChange={(e) => m.seek(Number(e.target.value))} disabled={lock} className="range flex-1 disabled:cursor-default" aria-label={t('music.seek')} />
          <span className="w-9">{formatTime(m.duration)}</span>
        </div>
      )}

      <div className="mt-2 flex items-center gap-1">
        <button className={iconBtn} onClick={m.prev} disabled={lock || (m.index === 0 && !(isYt && m.position > 5))} title={t('music.prev')}><SkipBack size={16} /></button>
        {isYt ? (
          <button onClick={m.toggle} disabled={lock} className="grid h-10 w-10 place-items-center rounded-full text-white shadow-lg shadow-accent/25 transition active:scale-95 disabled:opacity-50"
            style={{ background: 'linear-gradient(135deg, var(--color-accent), var(--color-accent-2))' }} title={m.playing ? t('music.pause') : t('music.play')}>
            {m.playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" className="translate-x-px" />}
          </button>
        ) : <span className="w-2" />}
        <button className={iconBtn} onClick={m.next} disabled={lock || m.index >= m.queue.length - 1} title={t('music.next')}><SkipForward size={16} /></button>
        {isYt && (
          <div className="ml-2 flex items-center gap-1.5">
            <button className={iconBtn} onClick={() => m.setVolume(m.volume === 0 ? 70 : 0)} title={t('music.volume')}><VolIcon size={15} /></button>
            <input type="range" min={0} max={100} value={m.volume} onChange={(e) => m.setVolume(Number(e.target.value))} className="range w-20" aria-label={t('music.volume')} />
          </div>
        )}
        <button className={`${iconBtn} ml-auto`} onClick={() => m.openSearch()} title={lock ? t('call.lt.suggest') : t('music.addMore')}><Plus size={16} /></button>
      </div>
    </div>
  )

  const queue = showQueue && (
    <div className="max-h-64 overflow-y-auto border-t border-line/60 px-1.5 py-2">
      <div className="mb-1 flex items-center justify-between px-2.5 text-xs text-muted">
        <span>{t('music.queueCount', { count: m.queue.length })}</span>
      </div>
      {m.queue.map((x, i) => (
        <TrackRow key={`${x.s}:${x.id}:${i}`} track={x} active={i === m.index} onClick={lock ? undefined : () => m.jump(i)}
          actions={lock ? undefined : <button className={`${iconBtn} opacity-0 group-hover:opacity-100`} onClick={() => m.remove(i)} title={t('common.remove')}><Trash2 size={13} /></button>} />
      ))}
    </div>
  )

  return (
    <>
      <div ref={boxRef} data-testid="music-dock" className="group/dock fixed z-40" style={{ ...posStyle, width }}
        onMouseEnter={() => { measureBar(); setHover(true) }} onMouseLeave={() => setHover(false)}>
        <div className="modal-panel overflow-hidden rounded-[1.25rem] border border-line/70 bg-panel/95 backdrop-blur" style={{ boxShadow: 'var(--shadow-lift)' }}>
          {/* Başlık: tutup taşı */}
          {!mini && <div className={`flex select-none items-center gap-2 px-3.5 pb-2 pt-2.5 ${busy === 'move' ? 'cursor-grabbing' : 'cursor-grab'}`}
            onPointerDown={startMove} onDoubleClick={resetPos} title={t('music.dragHint')}>
            <SourceIcon source={c.s} size={14} />
            <span className="truncate text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{big ? c.t : t('music.nowPlaying')}</span>
            {extra}
            <div className="ml-auto flex shrink-0 items-center">
              <button className={`${iconBtn} ${showQueue ? '!text-accent' : ''}`} onClick={() => setShowQueue((s) => !s)} title={t('music.queue')}><ListMusic size={15} /></button>
              <button className={iconBtn} onClick={() => m.setExpanded(false)} title={t('music.minimize')}><ChevronDown size={16} /></button>
              {!lock && <button className={iconBtn} onClick={m.clear} title={t('music.close')}><X size={15} /></button>}
            </div>
          </div>}

          {/* Oynatıcı: YouTube kuralı gereği görünür ve üstü açık tutulur */}
          {isYt && m.ytMount && (
            <iframe key={`${m.ytMount.id}`} ref={frameRef} title="YouTube"
              src={ytEmbedSrc(m.ytMount.id, m.ytMount.start, m.ytMount.autoplay)}
              width={videoW} height={Math.round(videoW * 9 / 16)} className="block bg-black" style={busy ? { pointerEvents: 'none' } : undefined}
              allow="autoplay; encrypted-media; picture-in-picture" />
          )}
          {c.s === 'sp' && (
            <iframe key={`sp:${c.k}:${c.id}`} title="Spotify" src={spotifyEmbed(c)} width={SPOTIFY_W} height={mini ? 80 : 152}
              className="block" style={busy ? { pointerEvents: 'none' } : undefined} allow="autoplay; clipboard-write; encrypted-media" />
          )}

          {mini && (
            <div className={`flex select-none items-center gap-0.5 py-1.5 pl-3 pr-1.5 ${busy === 'move' ? 'cursor-grabbing' : 'cursor-grab'}`}
              onPointerDown={startMove} title={t('music.dragHint')}>
              <SourceIcon source={c.s} size={13} />
              <span className="bidi ml-1.5 min-w-0 flex-1 truncate text-xs font-medium">{c.t}</span>
              {extra}
              <button className={iconBtn} onClick={m.prev} disabled={lock || (m.index === 0 && !(isYt && m.position > 5))} title={t('music.prev')}><SkipBack size={14} /></button>
              {isYt && (
                <button className={iconBtn} onClick={m.toggle} disabled={lock} title={m.playing ? t('music.pause') : t('music.play')}>
                  {m.playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" className="translate-x-px" />}
                </button>
              )}
              <button className={iconBtn} onClick={m.next} disabled={lock || m.index >= m.queue.length - 1} title={t('music.next')}><SkipForward size={14} /></button>
              <button className={iconBtn} onClick={() => m.setExpanded(true)} title={t('music.expand')}><Maximize2 size={13} /></button>
            </div>
          )}
          {!big && !mini && controls}
          {!big && !mini && queue}
        </div>

        {/* Büyükken kontroller videonun altına (yer yoksa üstüne) yapışık şerit olarak çıkar; video örtülmez */}
        {big && (
          <div className={`absolute left-1/2 w-[min(100%,560px)] -translate-x-1/2 transition duration-150 ${barAbove ? 'bottom-full pb-1.5' : 'top-full pt-1.5'} ${barShown ? 'opacity-100' : 'pointer-events-none opacity-0'}`}>
            <div className="modal-panel overflow-hidden rounded-[1.25rem] border border-line/70 bg-panel/95 backdrop-blur" style={{ boxShadow: 'var(--shadow-lift)' }}>
              {barAbove && queue}
              {controls}
              {!barAbove && queue}
            </div>
          </div>
        )}

        {/* Köşelerden boyutlandır (YouTube) */}
        {isYt && !mini && (['tl', 'tr', 'bl', 'br'] as Corner[]).map((h) => (
          <div key={h} onPointerDown={(e) => startResize(e, h)} title={t('music.resize')} data-handle={h}
            className={`absolute z-10 h-3.5 w-3.5 ${h[0] === 't' ? '-top-1' : '-bottom-1'} ${h[1] === 'l' ? '-left-1' : '-right-1'} ${h === 'tl' || h === 'br' ? 'cursor-nwse-resize' : 'cursor-nesw-resize'}`}>
            {h === grip && (
              <span className={`pointer-events-none absolute h-2.5 w-2.5 border-accent/80 opacity-0 transition group-hover/dock:opacity-100 ${h[0] === 't' ? 'top-1 border-t-2' : 'bottom-1 border-b-2'} ${h[1] === 'l' ? 'left-1 border-l-2 rounded-tl-sm' : 'right-1 border-r-2 rounded-br-sm'}`} />
            )}
          </div>
        ))}
      </div>
    </>
  )
}
