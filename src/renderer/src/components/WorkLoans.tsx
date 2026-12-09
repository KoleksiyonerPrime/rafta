import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Handshake, Plus } from 'lucide-react'
import Modal from './Modal'
import { AddLoanDialog, LoanRow } from '../pages/LoansPage'
import { useAuth } from '../lib/auth'
import { getLoans, type Loan } from '../lib/loans'
import type { Work } from '../lib/types'

/** Kütüphane düzenleyicisinde: bu eserin ödünç durumu + yeni kayıt */
export default function WorkLoans({ work }: { work: Work }) {
  const { t } = useTranslation()
  const { profile } = useAuth()
  const [loans, setLoans] = useState<Loan[]>([])
  const [open, setOpen] = useState(false)
  const [adding, setAdding] = useState(false)
  const load = useCallback(() => { getLoans(work.id).then(setLoans).catch(() => {}) }, [work.id])
  useEffect(load, [load])

  const active = loans.filter((l) => l.status !== 'returned')
  const first = active[0]
  const label = !first ? t('loans.entryButton')
    : first.lender_id === profile?.id
      ? t('loans.entryLent', { name: first.borrower?.display_name ?? first.borrower?.username ?? first.borrower_name ?? '?' })
      : t('loans.entryBorrowed', { name: first.lender?.display_name ?? first.lender?.username ?? first.lender_name ?? '?' })

  return (
    <>
      <button type="button" onClick={() => (loans.length ? setOpen(true) : setAdding(true))}
        className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${first ? 'border-accent/50 bg-accent/[.06]' : 'border-line hover:border-accent/60'}`}>
        <Handshake size={14} className="text-accent" />
        <span className="bidi min-w-0 flex-1 truncate font-medium">{label}</span>
      </button>
      {open && (
        <Modal title={t('loans.forWork', { title: work.title })} onClose={() => setOpen(false)} wide>
          <div className="flex flex-col gap-2">{loans.map((l) => <LoanRow key={l.id} loan={l} compact onChanged={load} />)}</div>
          <button className="btn btn-ghost mt-4" onClick={() => setAdding(true)}><Plus size={15} />{t('loans.add')}</button>
        </Modal>
      )}
      {adding && <AddLoanDialog work={work} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); load() }} />}
    </>
  )
}
