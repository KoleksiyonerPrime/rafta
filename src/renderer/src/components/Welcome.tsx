import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { BookOpen, Check, Clapperboard, Gamepad2, Tv } from 'lucide-react'
import Modal from './Modal'
import SearchPanel from './SearchPanel'
import WhoToFollow from './WhoToFollow'
import { useLibraryActions } from './LibraryActions'
import { useAuth } from '../lib/auth'
import { getLibrary } from '../lib/library'
import { onLibraryChanged } from '../lib/events'
import { WORK_TYPES, type WorkType } from '../lib/types'

const ICONS: Record<WorkType, typeof BookOpen> = { book: BookOpen, movie: Clapperboard, series: Tv, game: Gamepad2 }
const doneKey = (uid: string) => `rafta.welcomed.${uid}`

function read(key: string): string | null {
  try { return localStorage.getItem(key) } catch { return null }
}
function write(key: string, v: string) {
  try { localStorage.setItem(key, v) } catch { /* gizli pencere vb. */ }
}

/**
 * İlk açılış: kütüphanesi boş yeni kullanıcıya üç kısa adım (ne takip ediyorsun → ilk eserin → kişiler).
 * Bir kez gösterilir; her adım atlanabilir.
 */
export default function Welcome() {
  const { t } = useTranslation()
  const { profile } = useAuth()
  const { openWork, openManual, myEntries } = useLibraryActions()
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState(0)
  const [kinds, setKinds] = useState<Set<WorkType>>(new Set())
  const [added, setAdded] = useState(false)

  useEffect(() => {
    if (!profile || read(doneKey(profile.id))) return
    let alive = true
    getLibrary(profile.id).then((items) => {
      if (!alive) return
      if (items.length === 0) setOpen(true)
      else write(doneKey(profile.id), '1') // eski kullanıcı: hiç gösterme
    }).catch(() => {})
    return () => { alive = false }
  }, [profile])

  // İlk eser eklenince bir sonraki adıma geç
  useEffect(() => {
    if (!open || step !== 1 || !profile) return
    return onLibraryChanged(() => {
      getLibrary(profile.id).then((items) => {
        if (items.length > 0) { setAdded(true); setTimeout(() => setStep(2), 900) }
      }).catch(() => {})
    })
  }, [open, step, profile])

  if (!open || !profile) return null

  const finish = () => { write(doneKey(profile.id), '1'); setOpen(false) }
  const toggle = (k: WorkType) => setKinds((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })
  const onlyKind = kinds.size === 1 ? [...kinds][0] : undefined

  return (
    <Modal onClose={finish} wide bare>
      <div className="flex min-h-0 flex-col" data-testid="welcome">
        <div className="flex items-center justify-between gap-4 px-6 pt-5">
          <div className="flex gap-1.5">
            {[0, 1, 2].map((i) => (
              <span key={i} className={`h-1.5 rounded-full transition-all duration-300 ${i === step ? 'w-6 bg-accent' : i < step ? 'w-3 bg-accent/50' : 'w-3 bg-line'}`} />
            ))}
          </div>
          <button onClick={finish} className="text-xs text-muted transition hover:text-text" data-testid="welcome-skip">{t('welcome.skipAll')}</button>
        </div>

        <div key={step} className="anim-rise flex min-h-0 flex-col">
          {step === 0 && (
            <div className="p-6 pt-4">
              <h2 className="font-display text-2xl font-semibold">{t('welcome.hello', { name: profile.display_name || profile.username })}</h2>
              <p className="mt-1 text-sm text-muted">{t('welcome.kindsBody')}</p>
              <div className="mt-5 grid grid-cols-4 gap-3 max-sm:grid-cols-2">
                {WORK_TYPES.map((k) => {
                  const Icon = ICONS[k]
                  const on = kinds.has(k)
                  return (
                    <button key={k} onClick={() => toggle(k)} data-testid={`welcome-kind-${k}`}
                      className={`relative flex flex-col items-center gap-2 rounded-2xl border p-5 transition ${on ? 'border-accent bg-accent/10 text-text' : 'border-line bg-panel-2/50 text-muted hover:border-line hover:text-text'}`}>
                      {on && <Check size={14} className="absolute right-3 top-3 text-accent" />}
                      <Icon size={26} strokeWidth={1.7} />
                      <span className="text-sm font-medium">{t(`type.${k}`)}</span>
                    </button>
                  )
                })}
              </div>
              <div className="mt-6 flex justify-end">
                <button className="btn btn-primary" onClick={() => setStep(1)} data-testid="welcome-next">{t('welcome.next')}</button>
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="flex min-h-0 flex-col">
              <div className="px-6 pb-3 pt-4">
                <h2 className="font-display text-2xl font-semibold">{t('welcome.firstTitle')}</h2>
                <p className="mt-1 text-sm text-muted">{t('welcome.firstBody')}</p>
              </div>
              {added ? (
                <div className="grid h-[44vh] place-items-center border-t border-line/60 text-center">
                  <div className="anim-rise">
                    <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-accent-2/15 text-accent-2"><Check size={24} /></span>
                    <p className="mt-3 font-medium">{t('welcome.added')}</p>
                  </div>
                </div>
              ) : (
                <div className="flex h-[44vh] min-h-72 flex-col border-t border-line/60">
                  <SearchPanel myEntries={myEntries} onPick={openWork} onManual={openManual} initialFilter={onlyKind} />
                </div>
              )}
              <div className="flex justify-between gap-3 border-t border-line/60 px-6 py-3">
                <button className="btn btn-ghost" onClick={() => setStep(0)}>{t('welcome.back')}</button>
                <button className="btn btn-ghost" onClick={() => setStep(2)} data-testid="welcome-later">{added ? t('welcome.next') : t('welcome.later')}</button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="p-6 pt-4">
              <h2 className="font-display text-2xl font-semibold">{t('welcome.peopleTitle')}</h2>
              <p className="mt-1 text-sm text-muted">{t('welcome.peopleBody')}</p>
              <div className="mt-5"><WhoToFollow bare /></div>
              <div className="mt-6 flex justify-between gap-3">
                <button className="btn btn-ghost" onClick={() => setStep(1)}>{t('welcome.back')}</button>
                <button className="btn btn-primary" onClick={finish} data-testid="welcome-done">{t('welcome.done')}</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
}
