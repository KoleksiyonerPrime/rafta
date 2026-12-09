import { supabase } from './supabase'
import type { Profile, Work } from './types'

type Person = Pick<Profile, 'id' | 'username' | 'display_name' | 'avatar_url'>

export interface Loan {
  id: string
  work_id: string
  created_by: string
  lender_id: string | null
  lender_name: string | null
  borrower_id: string | null
  borrower_name: string | null
  lent_on: string
  due_on: string | null
  status: 'out' | 'return_claimed' | 'returned'
  returned_on: string | null
  note: string | null
  created_at: string
  work: Work
  lender: Person | null
  borrower: Person | null
}

const COLUMNS = '*, work:works(*), lender:profiles!loans_lender_id_fkey(id, username, display_name, avatar_url), borrower:profiles!loans_borrower_id_fkey(id, username, display_name, avatar_url)'

/** Beni ilgilendiren tüm ödünç kayıtları (verdiklerim + aldıklarım) */
export async function getLoans(workId?: string): Promise<Loan[]> {
  let q = supabase.from('loans').select(COLUMNS).order('created_at', { ascending: false }).limit(500)
  if (workId) q = q.eq('work_id', workId)
  const { data, error } = await q
  if (error) throw error
  return (data ?? []) as unknown as Loan[]
}

export interface NewLoan {
  workId: string
  direction: 'lent' | 'borrowed'
  otherId: string | null
  otherName: string | null
  lentOn: string
  dueOn: string | null
  note: string | null
}

export async function addLoan(l: NewLoan): Promise<string> {
  const { data, error } = await supabase.rpc('add_loan', {
    p_work: l.workId, p_direction: l.direction, p_other: l.otherId, p_other_name: l.otherName,
    p_lent_on: l.lentOn, p_due_on: l.dueOn, p_note: l.note
  })
  if (error) throw error
  return data as string
}

/** Veren: kapatır. Alan: "geri verdim" der (karşı taraf kullanıcıysa onay bekler) */
export async function markReturned(id: string): Promise<'returned' | 'return_claimed'> {
  const { data, error } = await supabase.rpc('loan_returned', { p_loan: id })
  if (error) throw error
  return data as 'returned' | 'return_claimed'
}

export async function updateLoan(id: string, dueOn: string | null, note: string | null): Promise<void> {
  const { error } = await supabase.rpc('update_loan', { p_loan: id, p_due_on: dueOn, p_note: note })
  if (error) throw error
}

/** Ekleyen siler; karşı taraf yalnızca kendinden gizler */
export async function removeLoan(id: string): Promise<void> {
  const { error } = await supabase.rpc('remove_loan', { p_loan: id })
  if (error) throw error
}

/** Geciken ödünçler için (bir kez) bildirim üret; açılışta çağrılır */
export async function loanDueCheck(): Promise<void> {
  await supabase.rpc('loan_due_check')
}

export const isOverdue = (l: Loan, today: string) => l.status !== 'returned' && !!l.due_on && l.due_on < today
