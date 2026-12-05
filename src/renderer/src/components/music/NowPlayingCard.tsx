import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Play } from 'lucide-react'
import { getNowPlaying, thumbOf, type NowPlaying } from '../../lib/music'
import { useMusic } from './MusicProvider'
import { SourceIcon } from './SourceIcon'

/** Profilde "şu an dinliyor" */
export default function NowPlayingCard({ userId }: { userId: string }) {
  const { t } = useTranslation()
  const music = useMusic()
  const [np, setNp] = useState<NowPlaying | null>(null)

  useEffect(() => {
    let alive = true
    const load = () => getNowPlaying(userId).then((x) => alive && setNp(x)).catch(() => {})
    load()
    const timer = setInterval(load, 60_000)
    return () => { alive = false; clearInterval(timer) }
  }, [userId])

  if (!np) return null
  const thumb = thumbOf(np.track)
  return (
    <div className="card flex items-center gap-4 p-3 pr-4">
      <div className="relative h-14 w-24 shrink-0 overflow-hidden rounded-xl bg-panel-2">
        {thumb ? <img src={thumb} alt="" className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center"><SourceIcon source={np.track.s} size={22} /></div>}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-accent-2">
          <span className="eq" aria-hidden><i /><i /><i /></span>{t('music.listeningNow')}
        </div>
        <div className="bidi mt-0.5 truncate font-medium">{np.track.t}</div>
        <div className="flex items-center gap-1.5 truncate text-xs text-muted"><SourceIcon source={np.track.s} size={11} />{np.track.a}</div>
      </div>
      <button className="btn btn-ghost shrink-0 px-3.5 py-1.5 text-xs" onClick={() => music.playNow(np.track)}><Play size={13} />{t('music.listenToo')}</button>
    </div>
  )
}
