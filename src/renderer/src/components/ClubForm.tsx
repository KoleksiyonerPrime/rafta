import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Globe, Loader2, Lock } from 'lucide-react'
import Modal from './Modal'
import WorkCover from './WorkCover'
import WorkPicker from './WorkPicker'
import { errorKey } from '../lib/api'
import { createClub, updateClub, type Club } from '../lib/clubs'
import type { Work } from '../lib/types'

/** Kulüp kur / düzenle */
export default function ClubForm({ club, initialWork, onClose, onSaved }: {
  club?: Club
  initialWork?: Work
  onClose: () => void
  onSaved: (id: string) => void
}) {
  const { t } = useTranslation()
  const [name, setName] = useState(club?.name ?? '')
  const [description, setDescription] = useState(club?.description ?? '')
  const [work, setWork] = useState<Work | null>(club?.work ?? initialWork ?? null)
  const [isPublic, setIsPublic] = useState(club?.is_public ?? true)
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!work || name.trim().length < 2) return
    setBusy(true)
    setError(null)
    try {
      if (club) {
        await updateClub(club.id, name, description, work.id, isPublic)
        onSaved(club.id)
      } else {
        onSaved(await createClub(name, description, work.id, isPublic))
      }
    } catch (err) {
      setError(t(errorKey(err)))
      setBusy(false)
    }
  }

  return (
    <Modal title={club ? t('clubs.edit') : t('clubs.create')} onClose={onClose}>
      {picking && <WorkPicker onPick={(w) => { setWork(w); setPicking(false) }} onClose={() => setPicking(false)} />}
      <form onSubmit={submit} className="flex flex-col gap-4">
        <label className="block">
          <span className="mb-1 block text-sm text-muted">{t('clubs.name')}</span>
          <input className="input bidi" autoFocus maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder={t('clubs.namePlaceholder')} />
        </label>
        <div>
          <span className="mb-1 block text-sm text-muted">{t('clubs.work')}</span>
          <button type="button" onClick={() => setPicking(true)}
            className="flex w-full items-center gap-3 rounded-xl border border-dashed border-line p-2 text-left hover:border-accent">
            {work ? (
              <>
                <div className="w-12 shrink-0"><WorkCover work={work} small /></div>
                <div className="min-w-0">
                  <div className="bidi truncate font-medium">{work.title}</div>
                  <div className="truncate text-xs text-muted">{work.creators.join(', ')}</div>
                </div>
                <span className="ml-auto text-xs text-accent">{t('clubs.change')}</span>
              </>
            ) : (
              <span className="px-2 py-3 text-sm text-muted">{t('clubs.pickWork')}</span>
            )}
          </button>
          {club && work && work.id !== club.work.id && <p className="mt-1 text-xs text-amber-300">{t('clubs.workChangeWarn')}</p>}
        </div>
        <label className="block">
          <span className="mb-1 block text-sm text-muted">{t('clubs.description')}</span>
          <textarea className="input bidi min-h-20" maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t('clubs.descriptionPlaceholder')} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          {([true, false] as const).map((p) => (
            <button key={String(p)} type="button" onClick={() => setIsPublic(p)}
              className={`rounded-xl border p-3 text-left transition ${isPublic === p ? 'border-accent bg-accent/10' : 'border-line hover:border-muted'}`}>
              <div className="flex items-center gap-1.5 text-sm font-medium">{p ? <Globe size={14} /> : <Lock size={14} />}{p ? t('clubs.public') : t('clubs.private')}</div>
              <div className="mt-0.5 text-xs text-muted">{p ? t('clubs.publicHint') : t('clubs.privateHint')}</div>
            </button>
          ))}
        </div>
        {error && <p className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-ghost" onClick={onClose}>{t('common.cancel')}</button>
          <button className="btn btn-primary" disabled={busy || !work || name.trim().length < 2}>
            {busy && <Loader2 size={16} className="animate-spin" />}{club ? t('common.save') : t('clubs.create')}
          </button>
        </div>
      </form>
    </Modal>
  )
}
