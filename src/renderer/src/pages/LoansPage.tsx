import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { AlertCircle, ArrowDownLeft, ArrowUpRight, Check, Handshake, Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import Avatar from '../components/Avatar'
import Modal from '../components/Modal'
import WorkCover from '../components/WorkCover'
import WorkPicker from '../components/WorkPicker'
import FriendPicker, { type Friend } from '../components/FriendPicker'
import { useAuth } from '../lib/auth'
import { errorKey } from '../lib/api'
import { localDay } from '../lib/reading'
import { addLoan, getLoans, isOverdue, markReturned, removeLoan, updateLoan, type Loan } from '../lib/loans'
import type { Work } from '../lib/types'

const dateText = (d: string, lang: string) => new Date(`${d}T12:00:00`).toLocaleDateString(lang, { day: 'numeric', month: 'short', year: 'numeric' })

export default function LoansPage() {
  const { t } = useTranslation()
  const { profile } = useAuth()
  const [loans, setLoans] = useState<Loan[] | null>(null)
  const [tab, setTab] = useState<'lent' | 'borrowed'>('lent')
  const [adding, setAdding] = useState(false)
  const load = useCallback(() => { getLoans().then(setLoans).catch(() => setLoans([])) }, [])
  useEffect(load, [load])

  const me = profile?.id
  const mine = (loans ?? []).filter((l) => (tab === 'lent' ? l.lender_id === me : l.borrower_id === me))
  const open = mine.filter((l) => l.status !== 'returned')
  const past = mine.filter((l) => l.status === 'returned')
  const count = (d: 'lent' | 'borrowed') => (loans ?? []).filter((l) => l.status !== 'returned' && (d === 'lent' ? l.lender_id === me : l.borrower_id === me)).length

  return (
    <div className="mx-auto max-w-3xl p-8 max-md:p-4">
      <div className="mb-6 flex flex-wrap items-end gap-3">
        <div className="flex-1">
          <h1 className="text-3xl font-semibold tracking-tight">{t('loans.title')}</h1>
          <p className="mt-1 text-sm text-muted">{t('loans.subtitle')}</p>
        </div>
        <button className="btn btn-primary" onClick={() => setAdding(true)}><Plus size={16} />{t('loans.add')}</button>
      </div>
      <div className="mb-5 flex w-fit gap-1 rounded-xl bg-panel p-1">
        {(['lent', 'borrowed'] as const).map((x) => (
          <button key={x} onClick={() => setTab(x)}
            className={`flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm transition ${tab === x ? 'bg-panel-2 text-text' : 'text-muted hover:text-text'}`}>
            {x === 'lent' ? <ArrowUpRight size={15} /> : <ArrowDownLeft size={15} />}{t(`loans.tabs.${x}`)}
            <span className="text-xs text-muted">{count(x)}</span>
          </button>
        ))}
      </div>

      {loans === null ? (
        <div className="flex flex-col gap-2.5">{[0, 1].map((i) => <div key={i} className="h-24 animate-pulse rounded-2xl bg-panel" />)}</div>
      ) : open.length === 0 && past.length === 0 ? (
        <div className="card flex flex-col items-center gap-2 py-12 text-center">
          <Handshake size={28} className="text-accent" />
          <p className="font-medium">{t(`loans.empty.${tab}`)}</p>
          <p className="max-w-md text-sm text-muted">{t('loans.emptyHint')}</p>
        </div>
      ) : (
        <div className="flex flex-col gap-7">
          {open.length > 0 && <div className="flex flex-col gap-2.5">{open.map((l) => <LoanRow key={l.id} loan={l} onChanged={load} />)}</div>}
          {past.length > 0 && (
            <section>
              <h2 className="mb-2.5 text-sm font-semibold text-muted">{t('loans.history')}</h2>
              <div className="flex flex-col gap-2 opacity-80">{past.map((l) => <LoanRow key={l.id} loan={l} onChanged={load} />)}</div>
            </section>
          )}
        </div>
      )}
      {adding && <AddLoanDialog onClose={() => setAdding(false)} onSaved={() => { setAdding(false); load() }} defaultDirection={tab} />}
    </div>
  )
}

export function LoanRow({ loan: l, onChanged, compact = false }: { loan: Loan; onChanged: () => void; compact?: boolean }) {
  const { t, i18n } = useTranslation()
  const { profile } = useAuth()
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)
  const me = profile?.id
  const iLent = l.lender_id === me
  const other = iLent ? l.borrower : l.lender
  const otherName = iLent ? l.borrower_name : l.lender_name
  const today = localDay()
  const late = isOverdue(l, today)
  const mineToEdit = l.created_by === me

  async function act(fn: () => Promise<unknown>) {
    setBusy(true)
    try { await fn() } catch { /* yenilenir */ }
    setBusy(false)
    onChanged()
  }

  return (
    <div className={`card flex gap-3 p-3.5 ${late ? 'border-red-400/40' : ''}`}>
      {!compact && <div className="w-12 shrink-0"><WorkCover work={l.work} small /></div>}
      <div className="min-w-0 flex-1">
        {!compact && <div className="bidi truncate font-medium">{l.work.title}</div>}
        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-sm">
          <span className="text-muted">{iLent ? t('loans.lentTo') : t('loans.borrowedFrom')}</span>
          {other ? (
            <Link to={`/u/${other.username}`} className="flex items-center gap-1.5 font-medium hover:underline">
              <Avatar profile={other} size="sm" className="!h-5 !w-5" /><bdi>{other.display_name ?? other.username}</bdi>
            </Link>
          ) : <b className="bidi font-medium">{otherName ?? '?'}</b>}
        </div>
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted">
          <span>{t('loans.since', { date: dateText(l.lent_on, i18n.language) })}</span>
          {l.status === 'returned' && l.returned_on
            ? <span>{t('loans.returnedOn', { date: dateText(l.returned_on, i18n.language) })}</span>
            : l.due_on && (
              <span className={late ? 'flex items-center gap-1 font-medium text-red-300' : ''}>
                {late && <AlertCircle size={12} />}{t(late ? 'loans.overdue' : 'loans.due', { date: dateText(l.due_on, i18n.language) })}
              </span>
            )}
        </div>
        {l.note && <p className="bidi mt-1.5 text-sm text-muted">“{l.note}”</p>}
        {l.status === 'return_claimed' && (
          <p className="mt-2 rounded-lg bg-accent/10 px-2.5 py-1.5 text-xs">{iLent ? t('loans.claimedLender') : t('loans.claimedBorrower')}</p>
        )}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1.5">
        {l.status !== 'returned' && (iLent || l.status === 'out') && (
          <button className={`btn ${l.status === 'return_claimed' && iLent ? 'btn-primary' : 'btn-ghost'} py-1.5 text-sm`} disabled={busy}
            onClick={() => act(() => markReturned(l.id))}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
            {iLent ? (l.status === 'return_claimed' ? t('loans.confirmReturn') : t('loans.gotBack')) : t('loans.gaveBack')}
          </button>
        )}
        {l.status === 'returned' && <span className="rounded-full bg-emerald-400/10 px-2.5 py-0.5 text-xs text-emerald-300">{t('loans.closed')}</span>}
        <div className="flex gap-0.5">
          {mineToEdit && l.status !== 'returned' && (
            <button className="rounded-lg p-1.5 text-muted hover:bg-panel-2 hover:text-text" title={t('loans.edit')} onClick={() => setEditing(true)}><Pencil size={14} /></button>
          )}
          <button className="rounded-lg p-1.5 text-muted hover:bg-panel-2 hover:text-red-300" title={mineToEdit ? t('loans.delete') : t('loans.hide')} disabled={busy}
            onClick={() => { if (confirm(mineToEdit ? t('loans.deleteConfirm') : t('loans.hideConfirm'))) act(() => removeLoan(l.id)) }}>
            <Trash2 size={14} />
          </button>
        </div>
      </div>
      {editing && <EditLoanDialog loan={l} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); onChanged() }} />}
    </div>
  )
}

function EditLoanDialog({ loan, onClose, onSaved }: { loan: Loan; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation()
  const [due, setDue] = useState(loan.due_on ?? '')
  const [note, setNote] = useState(loan.note ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <Modal title={t('loans.edit')} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium">{t('loans.form.due')}</span>
          <input type="date" className="input w-44" min={loan.lent_on} value={due} onChange={(e) => setDue(e.target.value)} />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium">{t('loans.form.note')}</span>
          <textarea className="input min-h-20 w-full" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
      </div>
      {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <button className="btn btn-ghost" onClick={onClose}>{t('common.cancel')}</button>
        <button className="btn btn-primary" disabled={busy} onClick={async () => {
          setBusy(true)
          try { await updateLoan(loan.id, due || null, note || null); onSaved() } catch (e) { setError(t(errorKey(e))); setBusy(false) }
        }}>{t('common.save')}</button>
      </div>
    </Modal>
  )
}

/** Yeni ödünç kaydı (eser seçili gelebilir: kütüphane düzenleyicisinden) */
export function AddLoanDialog({ work: given, onClose, onSaved, defaultDirection = 'lent' }: {
  work?: Work
  onClose: () => void
  onSaved: () => void
  defaultDirection?: 'lent' | 'borrowed'
}) {
  const { t } = useTranslation()
  const today = localDay()
  const [work, setWork] = useState<Work | null>(given ?? null)
  const [picking, setPicking] = useState(false)
  const [direction, setDirection] = useState<'lent' | 'borrowed'>(defaultDirection)
  const [who, setWho] = useState<'user' | 'name'>('user')
  const [friend, setFriend] = useState<Friend | null>(null)
  const [name, setName] = useState('')
  const [lentOn, setLentOn] = useState(today)
  const [due, setDue] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const valid = !!work && (who === 'user' ? !!friend : name.trim().length > 0 && name.trim().length <= 60) && (!due || due >= lentOn)

  async function save() {
    if (!valid || !work) return
    setBusy(true)
    setError(null)
    try {
      await addLoan({
        workId: work.id, direction, otherId: who === 'user' ? friend!.id : null, otherName: who === 'name' ? name.trim() : null,
        lentOn, dueOn: due || null, note: note.trim() || null
      })
      onSaved()
    } catch (e) {
      const msg = (e as { message?: string })?.message ?? ''
      setError(msg.includes('not_mutual') ? t('loans.notMutual') : t(errorKey(e)))
      setBusy(false)
    }
  }

  const seg = (on: boolean) => `rounded-full border px-3 py-1.5 text-sm transition ${on ? 'border-accent bg-accent/15 text-text' : 'border-line text-muted hover:text-text'}`

  return (
    <Modal title={t('loans.add')} onClose={onClose} wide>
      <div className="flex flex-col gap-5">
        <div>
          <span className="mb-1.5 block text-sm font-medium">{t('loans.form.work')}</span>
          {work ? (
            <div className="flex items-center gap-3 rounded-xl bg-panel-2/60 p-2">
              <div className="w-9 shrink-0"><WorkCover work={work} small /></div>
              <span className="bidi min-w-0 flex-1 truncate text-sm font-medium">{work.title}</span>
              {!given && <button className="btn btn-ghost py-1 text-xs" onClick={() => setPicking(true)}>{t('loans.form.change')}</button>}
            </div>
          ) : <button className="btn btn-ghost" onClick={() => setPicking(true)}><Plus size={15} />{t('loans.form.pickWork')}</button>}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={seg(direction === 'lent')} onClick={() => setDirection('lent')}>{t('loans.form.iLent')}</button>
          <button type="button" className={seg(direction === 'borrowed')} onClick={() => setDirection('borrowed')}>{t('loans.form.iBorrowed')}</button>
        </div>
        <div>
          <span className="mb-1.5 block text-sm font-medium">{direction === 'lent' ? t('loans.form.toWhom') : t('loans.form.fromWhom')}</span>
          <div className="mb-2.5 flex flex-wrap gap-1.5">
            <button type="button" className={seg(who === 'user')} onClick={() => setWho('user')}>{t('loans.form.raftaUser')}</button>
            <button type="button" className={seg(who === 'name')} onClick={() => setWho('name')}>{t('loans.form.someoneElse')}</button>
          </div>
          {who === 'user'
            ? <FriendPicker single selected={friend ? [friend.id] : []} onChange={(ids, f) => setFriend(ids.length ? f ?? null : null)} />
            : <input className="input w-full" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder={t('loans.form.namePh')} />}
          {who === 'user' && <p className="mt-1.5 text-xs text-muted">{t('loans.form.userHint')}</p>}
        </div>
        <div className="flex flex-wrap gap-4">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium">{t('loans.form.lentOn')}</span>
            <input type="date" className="input w-44" max={today} value={lentOn} onChange={(e) => setLentOn(e.target.value)} />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium">{t('loans.form.due')} <span className="font-normal text-muted">({t('loans.form.optional')})</span></span>
            <input type="date" className="input w-44" min={lentOn} value={due} onChange={(e) => setDue(e.target.value)} />
          </label>
        </div>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium">{t('loans.form.note')} <span className="font-normal text-muted">({t('loans.form.optional')})</span></span>
          <textarea className="input min-h-16 w-full" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('loans.form.notePh')} />
        </label>
      </div>
      {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
      <div className="mt-6 flex justify-end gap-2">
        <button className="btn btn-ghost" onClick={onClose}>{t('common.cancel')}</button>
        <button className="btn btn-primary" disabled={!valid || busy} onClick={save}>{busy && <Loader2 size={15} className="animate-spin" />}{t('common.save')}</button>
      </div>
      {picking && <WorkPicker onClose={() => setPicking(false)} onPick={(w) => { setWork(w); setPicking(false) }} />}
    </Modal>
  )
}
