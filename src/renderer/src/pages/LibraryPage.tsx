import { Navigate, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Plus, Upload } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { useLibraryActions } from '../components/LibraryActions'
import LibraryBrowser from '../components/LibraryBrowser'
import StatusList from '../components/StatusList'
import { ListChips } from '../components/ListNav'
import { listDef } from '../lib/lists'
import { useIsPhone } from '../lib/useIsPhone'

export default function LibraryPage() {
  const { t } = useTranslation()
  const { profile } = useAuth()
  const { list } = useParams()
  const phone = useIsPhone()
  const { openSearch, openImport, myEntries } = useLibraryActions()
  if (!profile) return null
  const def = listDef(list)
  if (list && !def) return <Navigate to="/library" replace />

  // Telefonda kenar çubuğu yok: sayfalar üstte sekme
  const chips = phone && (
    <ListChips active={def?.key ?? null} items={myEntries.values()} who="mine" allLabel={t('lists.allLibrary')}
      to={(k) => (k ? `/library/${k}` : '/library')} />
  )

  if (def) {
    return (
      <div className="mx-auto max-w-5xl p-8 max-md:p-4">
        {chips}
        <StatusList key={def.key} def={def} userId={profile.id} editable ownerName={profile.display_name ?? profile.username} />
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-7xl p-8">
      {chips}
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
