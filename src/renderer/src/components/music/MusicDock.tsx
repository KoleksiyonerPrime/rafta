import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ChevronDown, ExternalLink, ListMusic, Maximize2, Music2, Pause, Play, Plus, SkipBack, SkipForward, Trash2, Volume1, Volume2, VolumeX, X
} from 'lucide-react'
import { useMusic } from './MusicProvider'
import TrackRow from './TrackRow'
import { SourceIcon } from './SourceIcon'
import { externalUrl, formatTime, spotifyEmbed } from '../../lib/music'
import { ytEmbedSrc } from '../../lib/ytBridge'

/** Sayfalar arasında çalmaya devam eden mini oynatıcı (sağ alt köşe) */
export default function MusicDock({ extra }: { extra?: React.ReactNode }) {
  const { t } = useTranslation()
  const m = useMusic()
  const [showQueue, setShowQueue] = useState(false)
  const bridge = m.bridge
  const frameRef = useCallback((el: HTMLIFrameElement | null) => bridge.attach(el), [bridge])
  const c = m.current
  if (!c) return null

  const isYt = c.s === 'yt'
  const lock = m.locked
  const VolIcon = m.volume === 0 ? VolumeX : m.volume < 50 ? Volume1 : Volume2
  const iconBtn = 'grid h-8 w-8 place-items-center rounded-full text-muted transition hover:bg-panel-2 hover:text-text disabled:opacity-40'

  return (
    <div className="fixed bottom-4 right-4 z-40 flex flex-col items-end gap-2">
      {/* Küçültülmüş hali */}
      {!m.expanded && (
        <button onClick={() => m.setExpanded(true)}
          className="modal-panel flex max-w-[320px] items-center gap-2.5 rounded-full border border-line/70 bg-panel/95 py-1.5 pl-1.5 pr-4 backdrop-blur"
          style={{ boxShadow: 'var(--shadow-lift)' }} title={t('music.expand')}>
          <span className="grid h-8 w-8 place-items-center rounded-full text-white" style={{ background: 'linear-gradient(135deg, var(--color-accent), var(--color-accent-2))' }}><Music2 size={15} /></span>
          <span className="min-w-0 text-left">
            <span className="bidi block truncate text-sm font-medium">{c.t}</span>
            <span className="block text-[11px] text-muted">{t('music.pausedWhileHidden')}</span>
          </span>
          <Maximize2 size={14} className="shrink-0 text-muted" />
        </button>
      )}

      <div className={`modal-panel w-[356px] overflow-hidden rounded-[1.25rem] border border-line/70 bg-panel/95 backdrop-blur ${m.expanded ? '' : 'hidden'}`}
        style={{ boxShadow: 'var(--shadow-lift)' }}>
        <div className="flex items-center gap-2 px-3.5 pb-2 pt-2.5">
          <SourceIcon source={c.s} size={14} />
          <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{t('music.nowPlaying')}</span>
          {extra}
          <div className="ml-auto flex items-center">
            <button className={`${iconBtn} ${showQueue ? '!text-accent' : ''}`} onClick={() => setShowQueue((s) => !s)} title={t('music.queue')}><ListMusic size={15} /></button>
            <button className={iconBtn} onClick={() => m.setExpanded(false)} title={t('music.minimize')}><ChevronDown size={16} /></button>
            {!lock && <button className={iconBtn} onClick={m.clear} title={t('music.close')}><X size={15} /></button>}
          </div>
        </div>

        {/* Oynatıcı: YouTube kuralı gereği görünür tutulur */}
        {isYt && m.ytMount && (
          <iframe key={`${m.ytMount.id}`} ref={frameRef} title="YouTube"
            src={ytEmbedSrc(m.ytMount.id, m.ytMount.start, m.ytMount.autoplay)}
            width={356} height={200} className="block bg-black" allow="autoplay; encrypted-media; picture-in-picture" />
        )}
        {c.s === 'sp' && (
          <iframe key={`sp:${c.k}:${c.id}`} title="Spotify" src={spotifyEmbed(c)} width={356} height={152}
            className="block" allow="autoplay; clipboard-write; encrypted-media" />
        )}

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

        {showQueue && (
          <div className="max-h-64 overflow-y-auto border-t border-line/60 px-1.5 py-2">
            <div className="mb-1 flex items-center justify-between px-2.5 text-xs text-muted">
              <span>{t('music.queueCount', { count: m.queue.length })}</span>
            </div>
            {m.queue.map((x, i) => (
              <TrackRow key={`${x.s}:${x.id}:${i}`} track={x} active={i === m.index} onClick={lock ? undefined : () => m.jump(i)}
                actions={lock ? undefined : <button className={`${iconBtn} opacity-0 group-hover:opacity-100`} onClick={() => m.remove(i)} title={t('common.remove')}><Trash2 size={13} /></button>} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
