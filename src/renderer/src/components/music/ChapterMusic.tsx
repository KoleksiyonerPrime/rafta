import { useTranslation } from 'react-i18next'
import { Headphones, Play, Plus, Trash2, ArrowUp } from 'lucide-react'
import TrackRow from './TrackRow'
import { useMusic } from './MusicProvider'
import type { Track } from '../../lib/music'

/** Okuyucu: bölümün "okurken dinle" müzikleri */
export function ReadAlong({ tracks }: { tracks: Track[] }) {
  const { t } = useTranslation()
  const music = useMusic()
  if (!tracks.length) return null
  return (
    <div className="card mb-10 p-4">
      <div className="mb-2 flex items-center gap-2">
        <Headphones size={16} className="text-accent-2" />
        <span className="text-sm font-medium">{t('music.readAlong')}</span>
        <button className="btn btn-primary ml-auto px-3 py-1.5 text-xs" onClick={() => music.playNow(tracks)}><Play size={13} />{t('music.playAll')}</button>
      </div>
      <div className="flex flex-col">
        {tracks.map((x, i) => <TrackRow key={`${x.s}:${x.id}`} track={x} onClick={() => music.playNow(tracks, i)} />)}
      </div>
    </div>
  )
}

/** Yazar: bölüme müzik ekle / sırala / çıkar (en fazla 10) */
export function ChapterMusicEditor({ tracks, onChange }: { tracks: Track[]; onChange: (t: Track[]) => void }) {
  const { t } = useTranslation()
  const music = useMusic()
  const add = () => music.openSearch((x) => {
    if (tracks.some((y) => y.s === x.s && y.id === x.id)) return
    onChange([...tracks, x].slice(0, 10))
  })
  const btn = 'grid h-7 w-7 place-items-center rounded-full text-muted hover:bg-panel-2 hover:text-text'
  return (
    <div>
      <div className="mb-1.5 flex items-center gap-2">
        <Headphones size={15} className="text-accent-2" />
        <span className="label !mb-0">{t('music.readAlong')}</span>
        <span className="text-xs text-muted">({tracks.length}/10)</span>
      </div>
      <p className="mb-2 text-xs text-muted">{t('music.readAlongHint')}</p>
      <div className="flex flex-col">
        {tracks.map((x, i) => (
          <TrackRow key={`${x.s}:${x.id}`} track={x} actions={
            <>
              <button className={btn} disabled={i === 0} onClick={() => { const n = [...tracks]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; onChange(n) }} title={t('writing.moveUp')}><ArrowUp size={13} /></button>
              <button className={`${btn} hover:!text-red-300`} onClick={() => onChange(tracks.filter((_, k) => k !== i))} title={t('common.remove')}><Trash2 size={13} /></button>
            </>
          } />
        ))}
      </div>
      {tracks.length < 10 && <button className="btn btn-ghost mt-2 w-full py-1.5 text-xs" onClick={add}><Plus size={13} />{t('music.addTrack')}</button>}
    </div>
  )
}
