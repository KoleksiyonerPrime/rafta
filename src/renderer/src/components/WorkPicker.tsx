import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'
import Modal from './Modal'
import SearchPanel from './SearchPanel'
import { useLibraryActions } from './LibraryActions'
import { errorKey } from '../lib/api'
import { ensureWork } from '../lib/library'
import type { Work } from '../lib/types'

/** Paylaşıma eser eklemek için arama penceresi (dış kaynaktan seçilirse kataloğa eklenir) */
export default function WorkPicker({ onPick, onClose }: { onPick: (w: Work) => void; onClose: () => void }) {
  const { t, i18n } = useTranslation()
  const { myEntries } = useLibraryActions()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  return (
    <Modal onClose={onClose} wide top bare>
      <div className="relative flex h-[65vh] flex-col">
        {error && <p className="bg-red-500/10 px-4 py-2 text-sm text-red-300">{error}</p>}
        <SearchPanel
          myEntries={myEntries}
          hideManual
          onManual={() => {}}
          onPick={async (w) => {
            setBusy(true)
            try { onPick(await ensureWork(w, i18n.language)) } catch (e) { setError(t(errorKey(e))); setBusy(false) }
          }}
        />
        {busy && <div className="absolute inset-0 grid place-items-center bg-panel/70"><Loader2 className="animate-spin text-accent" /></div>}
      </div>
    </Modal>
  )
}
