import type { ReactNode } from 'react'
import { formatTime, thumbOf, type Track } from '../../lib/music'
import { SourceIcon } from './SourceIcon'

/** Tek satır parça: kapak, başlık, sanatçı, kaynak ve süre */
export default function TrackRow({ track, actions, active = false, onClick }: {
  track: Track; actions?: ReactNode; active?: boolean; onClick?: () => void
}) {
  const thumb = thumbOf(track)
  return (
    <div className={`group flex items-center gap-3 rounded-xl px-2.5 py-2 transition ${active ? 'bg-accent/12' : 'hover:bg-panel-2/70'}`}>
      <button type="button" onClick={onClick} disabled={!onClick} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <div className="relative h-10 w-16 shrink-0 overflow-hidden rounded-lg bg-panel-2">
          {thumb ? <img src={thumb} alt="" className="h-full w-full object-cover" loading="lazy" /> : (
            <div className="grid h-full w-full place-items-center bg-[#1db954]/15 text-[#1db954]"><SourceIcon source={track.s} size={18} /></div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className={`bidi truncate text-sm font-medium ${active ? 'text-accent' : ''}`}>{track.t}</div>
          <div className="flex items-center gap-1.5 truncate text-xs text-muted">
            <SourceIcon source={track.s} size={11} />
            {track.a && <span className="bidi truncate">{track.a}</span>}
            {track.d ? <span className="tabular-nums">· {formatTime(track.d)}</span> : null}
          </div>
        </div>
      </button>
      {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
    </div>
  )
}
