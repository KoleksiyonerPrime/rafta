import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link2, ListPlus, Loader2, Music2, Play, Plus, Search } from 'lucide-react'
import Modal from '../Modal'
import TrackRow from './TrackRow'
import { useMusic } from './MusicProvider'
import { looksLikeLink, resolveLink, searchMusic, type Track } from '../../lib/music'

/** YouTube'da ara ya da YouTube / YouTube Music / Spotify linki yapıştır */
export default function MusicSearchModal({ onPick, onClose }: { onPick?: (t: Track) => void; onClose: () => void }) {
  const { t } = useTranslation()
  const music = useMusic()
  const [q, setQ] = useState('')
  const [items, setItems] = useState<Track[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [added, setAdded] = useState<Set<string>>(new Set())
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { input.current?.focus() }, [])

  async function run() {
    const text = q.trim()
    if (text.length < 2) return
    setBusy(true); setError(null)
    try {
      if (looksLikeLink(text)) {
        const r = await resolveLink(text)
        if (r.track) setItems([r.track]); else { setItems([]); setError(r.error ?? 'unsupported_link') }
      } else {
        const r = await searchMusic(text)
        setItems(r.items)
        if (r.error) setError(r.error)
      }
    } finally { setBusy(false) }
  }

  const pick = (x: Track) => { onPick!(x); onClose() }
  const markAdded = (x: Track) => setAdded((s) => new Set(s).add(`${x.s}:${x.id}`))

  return (
    <Modal title={onPick ? t('music.pickTitle') : t('music.searchTitle')} onClose={onClose} wide>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); run() }}>
        <div className="relative flex-1">
          {looksLikeLink(q) ? <Link2 size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-accent" /> : <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />}
          <input ref={input} className="input pl-10" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('music.searchPlaceholder')} maxLength={500} />
        </div>
        <button className="btn btn-primary" disabled={busy || q.trim().length < 2}>{busy ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />}{t('common.search')}</button>
      </form>
      <p className="mt-2 text-xs text-muted">{t('music.searchHint')}</p>

      {error && <p className="mt-4 rounded-xl border border-amber-400/30 bg-amber-400/[.07] px-3.5 py-2.5 text-sm text-amber-100">{t(`music.errors.${error}`, { defaultValue: t('music.errors.generic') })}</p>}

      <div className="mt-4 flex flex-col gap-1">
        {items === null ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center text-muted">
            <Music2 size={28} className="text-accent" />
            <p className="text-sm">{t('music.emptySearch')}</p>
          </div>
        ) : items.length === 0 && !error ? (
          <p className="py-8 text-center text-sm text-muted">{t('music.noResults')}</p>
        ) : items.map((x) => (
          <TrackRow key={`${x.s}:${x.id}`} track={x} actions={onPick ? (
            <button className="btn btn-primary px-3 py-1.5 text-xs" onClick={() => pick(x)}><Plus size={13} />{t('music.add')}</button>
          ) : music.locked ? (
            <button className="btn btn-primary px-3 py-1.5 text-xs" disabled={added.has(`${x.s}:${x.id}`)} onClick={() => { music.enqueue(x); markAdded(x) }}>
              <ListPlus size={13} />{added.has(`${x.s}:${x.id}`) ? t('call.lt.suggestedShort') : t('call.lt.suggest')}
            </button>
          ) : (
            <>
              <button className="btn btn-ghost px-3 py-1.5 text-xs" disabled={added.has(`${x.s}:${x.id}`)} onClick={() => { music.enqueue(x); markAdded(x) }} title={t('music.enqueue')}>
                <ListPlus size={13} />{added.has(`${x.s}:${x.id}`) ? t('music.queued') : t('music.enqueue')}
              </button>
              <button className="btn btn-primary px-3 py-1.5 text-xs" onClick={() => { music.playNow(x); onClose() }}><Play size={13} />{t('music.play')}</button>
            </>
          )} />
        ))}
      </div>
    </Modal>
  )
}
