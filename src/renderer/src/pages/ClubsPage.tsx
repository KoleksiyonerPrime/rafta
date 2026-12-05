import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { KeyRound, Loader2, Lock, Plus, UsersRound } from 'lucide-react'
import WorkCover from '../components/WorkCover'
import ClubForm from '../components/ClubForm'
import { errorKey } from '../lib/api'
import { clubByCode, joinClub, listClubs, parseCode, workTotal, type Club } from '../lib/clubs'

export default function ClubsPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [mine, setMine] = useState<Club[] | null>(null)
  const [discover, setDiscover] = useState<Club[]>([])
  const [creating, setCreating] = useState(false)
  const [code, setCode] = useState('')
  const [codeBusy, setCodeBusy] = useState(false)
  const [codeError, setCodeError] = useState<string | null>(null)

  const load = useCallback(() => {
    listClubs('mine').then(setMine).catch(() => setMine([]))
    listClubs('discover').then(setDiscover).catch(() => {})
  }, [])
  useEffect(load, [load])

  async function joinByCode() {
    const c = parseCode(code)
    if (!c) return
    setCodeBusy(true)
    setCodeError(null)
    try {
      const club = await clubByCode(c)
      if (!club) { setCodeError(t('clubs.badCode')); return }
      if (!club.me) await joinClub(club.id, c)
      navigate(`/clubs/${club.id}`)
    } catch (e) {
      setCodeError(t(errorKey(e)))
    } finally {
      setCodeBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-6xl p-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{t('clubs.title')}</h1>
          <p className="mt-1 text-sm text-muted">{t('clubs.subtitle')}</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl border border-line bg-panel p-1">
            <KeyRound size={15} className="ml-2 text-muted" />
            <input className="w-36 bg-transparent px-1 py-1 text-sm uppercase outline-none placeholder:normal-case" placeholder={t('clubs.codePlaceholder')}
              value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') joinByCode() }} />
            <button className="btn btn-ghost py-1 text-sm" disabled={codeBusy || !parseCode(code)} onClick={joinByCode}>
              {codeBusy && <Loader2 size={14} className="animate-spin" />}{t('clubs.join')}
            </button>
          </div>
          <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={16} />{t('clubs.create')}</button>
        </div>
      </div>
      {codeError && <p className="mb-4 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{codeError}</p>}

      <h2 className="mb-4 font-semibold">{t('clubs.mine')}</h2>
      {mine === null ? (
        <Loader2 className="animate-spin text-accent" />
      ) : mine.length === 0 ? (
        <div className="card mb-10 py-10 text-center">
          <UsersRound className="mx-auto text-muted" />
          <p className="mt-2 font-medium">{t('clubs.noneYet')}</p>
          <p className="mt-1 text-sm text-muted">{t('clubs.noneYetHint')}</p>
        </div>
      ) : (
        <div className="mb-10 grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-4">
          {mine.map((c) => <ClubCard key={c.id} club={c} />)}
        </div>
      )}

      {discover.length > 0 && (
        <>
          <h2 className="mb-4 font-semibold">{t('clubs.discover')}</h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-4">
            {discover.map((c) => <ClubCard key={c.id} club={c} />)}
          </div>
        </>
      )}

      {creating && <ClubForm onClose={() => setCreating(false)} onSaved={(id) => navigate(`/clubs/${id}`)} />}
    </div>
  )
}

export function ClubCard({ club }: { club: Club }) {
  const { t } = useTranslation()
  const total = workTotal(club.work)
  const pct = club.me ? (club.me.finished ? 100 : total ? Math.min(100, Math.round((club.me.progress / total) * 100)) : 0) : null
  return (
    <Link to={`/clubs/${club.id}`} className="card flex gap-4 p-4 transition hover:-translate-y-0.5 hover:border-accent/60">
      <div className="w-16 shrink-0"><WorkCover work={club.work} small className="shadow-md shadow-black/40" /></div>
      <div className="min-w-0 flex-1">
        <div className="bidi flex items-center gap-1.5 truncate font-semibold">{!club.is_public && <Lock size={13} className="shrink-0 text-muted" />}{club.name}</div>
        <div className="bidi truncate text-sm text-muted">{club.work.title}</div>
        <div className="mt-1 text-xs text-muted">{t('clubs.members', { count: club.member_count })}</div>
        {pct !== null && (
          <div className="mt-2">
            <div className="h-1.5 overflow-hidden rounded-full bg-line">
              <div className="h-full rounded-full bg-gradient-to-r from-accent to-accent-2" style={{ width: `${pct}%` }} />
            </div>
            <div className="mt-1 text-[11px] text-muted">{club.me!.finished ? t('clubs.finished') : t('clubs.yourProgress', { pct })}</div>
          </div>
        )}
      </div>
    </Link>
  )
}
