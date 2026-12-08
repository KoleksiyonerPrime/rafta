import { useTranslation } from 'react-i18next'
import { Plus, Upload } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { useLibraryActions } from '../components/LibraryActions'
import LibraryBrowser from '../components/LibraryBrowser'

export default function LibraryPage() {
  const { t } = useTranslation()
  const { profile } = useAuth()
  const { openSearch, openImport, myEntries } = useLibraryActions()
  if (!profile) return null

  return (
    <div className="mx-auto max-w-7xl p-8">
      <div className="mb-6 flex items-end gap-4">
        <div className="flex-1">
          <h1 className="text-3xl font-semibold tracking-tight">{t('library.title')}</h1>
          <p className="mt-1 text-sm text-muted">{t('library.items', { count: myEntries.size })}</p>
        </div>
        <button className="btn btn-ghost max-md:hidden" onClick={openImport}><Upload size={16} />{t('library.import')}</button>
        <button className="btn btn-primary" onClick={openSearch}>
          <Plus size={16} />{t('library.add')}<kbd className="ml-1 rounded bg-white/20 px-1.5 text-[10px] max-md:hidden">Ctrl K</kbd>
        </button>
      </div>
      <LibraryBrowser userId={profile.id} ownerName={profile.display_name ?? profile.username} editable />
    </div>
  )
}
