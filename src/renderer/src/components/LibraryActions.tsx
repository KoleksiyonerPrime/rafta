import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'
import Modal from './Modal'
import SearchPanel from './SearchPanel'
import EntryEditor from './EntryEditor'
import ManualWorkForm from './ManualWorkForm'
import ImportModal from './ImportModal'
import { useAuth } from '../lib/auth'
import { errorKey } from '../lib/api'
import { onLibraryChanged } from '../lib/events'
import type { ExternalWork } from '../lib/external'
import { ensureWork, getLibrary, getShelves, isExternal } from '../lib/library'
import type { EntryStatus, LibraryItem, Shelf, Work, WorkType } from '../lib/types'

interface Actions {
  /** Ctrl+K paleti */
  openSearch: () => void
  /** Eseri kendi kütüphanemde aç (dış kaynaktansa önce kataloğa ekler) */
  openWork: (w: Work | ExternalWork) => void
  /** Bitirdim/İzledim: düzenleyici "tamamlandı" seçili açılır (puan + paylaşım) */
  finishWork: (w: Work) => void
  /** Başkasının kaydını salt okunur göster */
  viewEntry: (item: LibraryItem, ownerName: string, ownerShelves: Shelf[]) => void
  openManual: (title?: string, type?: WorkType) => void
  openImport: () => void
  myEntries: Map<string, LibraryItem>
  myShelves: Shelf[]
}

type Dialog =
  | { kind: 'search' }
  | { kind: 'resolving' }
  | { kind: 'editor'; work: Work; initialStatus?: EntryStatus }
  | { kind: 'view'; item: LibraryItem; ownerName: string; shelves: Shelf[] }
  | { kind: 'manual'; title?: string; type?: WorkType }
  | { kind: 'import' }

const Ctx = createContext<Actions | null>(null)

export function LibraryActionsProvider({ children }: { children: ReactNode }) {
  const { t, i18n } = useTranslation()
  const { profile } = useAuth()
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [myEntries, setMyEntries] = useState<Map<string, LibraryItem>>(new Map())
  const [myShelves, setMyShelves] = useState<Shelf[]>([])
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(() => {
    if (!profile) return
    getLibrary(profile.id).then((items) => setMyEntries(new Map(items.map((e) => [e.work_id, e])))).catch(() => {})
    getShelves(profile.id).then(setMyShelves).catch(() => {})
  }, [profile])

  useEffect(() => { reload(); return onLibraryChanged(reload) }, [reload])

  // Ctrl+K: her yerden hızlı arama
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setDialog((d) => (d?.kind === 'search' ? null : { kind: 'search' }))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const openWork = useCallback((w: Work | ExternalWork) => {
    setError(null)
    if (!isExternal(w)) return setDialog({ kind: 'editor', work: w })
    setDialog({ kind: 'resolving' })
    ensureWork(w, i18n.language)
      .then((work) => setDialog({ kind: 'editor', work }))
      .catch((e) => { setError(t(errorKey(e))); setDialog({ kind: 'search' }) })
  }, [i18n.language, t])

  const actions: Actions = {
    openSearch: () => setDialog({ kind: 'search' }),
    openWork,
    finishWork: (w) => { setError(null); setDialog({ kind: 'editor', work: w, initialStatus: 'completed' }) },
    viewEntry: (item, ownerName, shelves) => setDialog({ kind: 'view', item, ownerName, shelves }),
    openManual: (title, type) => setDialog({ kind: 'manual', title, type }),
    openImport: () => setDialog({ kind: 'import' }),
    myEntries,
    myShelves
  }
  const close = () => setDialog(null)

  return (
    <Ctx.Provider value={actions}>
      {children}

      {dialog?.kind === 'search' && (
        <Modal onClose={close} wide top bare>
          <div className="flex h-[70vh] flex-col">
            {error && <p className="bg-red-500/10 px-4 py-2 text-sm text-red-300">{error}</p>}
            <SearchPanel myEntries={myEntries} onPick={openWork} onManual={(title, type) => setDialog({ kind: 'manual', title, type })} />
          </div>
        </Modal>
      )}
      {dialog?.kind === 'resolving' && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 backdrop-blur-sm">
          <Loader2 className="animate-spin text-accent" size={32} />
        </div>
      )}
      {dialog?.kind === 'editor' && (
        <EntryEditor
          key={dialog.work.id}
          work={dialog.work}
          entry={myEntries.get(dialog.work.id) ?? null}
          shelves={myShelves}
          onClose={close}
          onShelvesChanged={reload}
          initialStatus={dialog.initialStatus}
        />
      )}
      {dialog?.kind === 'view' && (
        <EntryEditor
          work={dialog.item.work}
          entry={dialog.item}
          shelves={dialog.shelves}
          readOnly
          ownerName={dialog.ownerName}
          onClose={close}
          onAddToMine={() => setDialog({ kind: 'editor', work: dialog.item.work })}
        />
      )}
      {dialog?.kind === 'manual' && (
        <ManualWorkForm
          initialTitle={dialog.title}
          initialType={dialog.type}
          onClose={close}
          onCreated={(work) => setDialog({ kind: 'editor', work })}
          onPickExisting={(work) => setDialog({ kind: 'editor', work })}
        />
      )}
      {dialog?.kind === 'import' && <ImportModal onClose={close} />}
    </Ctx.Provider>
  )
}

export function useLibraryActions(): Actions {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useLibraryActions outside provider')
  return ctx
}
