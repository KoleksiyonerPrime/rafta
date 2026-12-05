import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ImagePlus, Loader2, Undo2 } from 'lucide-react'
import WorkCover from './WorkCover'
import { useAuth } from '../lib/auth'
import { errorKey } from '../lib/api'
import { removeCommunityCover, uploadCommunityCover } from '../lib/library'
import type { Work } from '../lib/types'

/**
 * Eser kapağı; kapak yoksa herkes topluluk kapağı ekleyebilir.
 * Kendi eklediğin topluluk kapağını değiştirebilir ya da kaldırabilirsin.
 */
export default function CoverUpload({ work, className = '' }: { work: Work; className?: string }) {
  const { t } = useTranslation()
  const { profile } = useAuth()
  const input = useRef<HTMLInputElement>(null)
  const [cover, setCover] = useState(work.cover_url)
  const [coverBy, setCoverBy] = useState(work.cover_by ?? null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const mine = !!profile && coverBy === profile.id
  const canUpload = !cover || mine

  async function pick(file: File | undefined) {
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      setCover(await uploadCommunityCover(work.id, file))
      setCoverBy(profile?.id ?? null)
    } catch (e) {
      setError(t(errorKey(e)))
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  async function remove() {
    setBusy(true)
    try { await removeCommunityCover(work.id); setCover(null); setCoverBy(null) } catch (e) { setError(t(errorKey(e))) } finally { setBusy(false) }
  }

  return (
    <div>
      <div className="group relative">
        <WorkCover key={cover ?? 'none'} work={{ ...work, cover_url: cover }} className={className} />
        {canUpload && (
          <button type="button" disabled={busy} onClick={() => input.current?.click()}
            className={`absolute inset-0 flex flex-col items-center justify-center gap-1.5 rounded-xl text-xs font-medium transition
              ${cover ? 'bg-black/60 text-white opacity-0 group-hover:opacity-100' : 'border-2 border-dashed border-accent/50 bg-panel-2 text-accent hover:border-accent'}`}>
            {busy ? <Loader2 size={20} className="animate-spin" /> : <ImagePlus size={20} />}
            {cover ? t('cover.change') : t('cover.add')}
          </button>
        )}
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
      </div>
      {!cover && <p className="mt-1.5 text-[11px] leading-snug text-muted">{t('cover.hint')}</p>}
      {cover && coverBy && (
        <p className="mt-1.5 flex items-center gap-1 text-[11px] text-muted">
          {mine ? t('cover.byYou') : t('cover.community')}
          {mine && <button type="button" onClick={remove} disabled={busy} className="ml-auto flex items-center gap-0.5 hover:text-red-300"><Undo2 size={11} />{t('cover.remove')}</button>}
        </p>
      )}
      {error && <p className="mt-1.5 text-[11px] text-red-300">{error}</p>}
    </div>
  )
}
