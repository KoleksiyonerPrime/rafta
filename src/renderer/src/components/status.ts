import type { EntryStatus } from '../lib/types'

export const STATUS_PILL: Record<EntryStatus, string> = {
  in_progress: 'border-accent-2/40 bg-accent-2/15 text-accent-2',
  completed: 'border-accent/40 bg-accent/15 text-accent-soft',
  planned: 'border-amber-400/40 bg-amber-400/15 text-amber-300',
  dropped: 'border-red-400/30 bg-red-400/10 text-red-300'
}

export const STATUS_DOT: Record<EntryStatus, string> = {
  in_progress: 'bg-accent-2',
  completed: 'bg-accent',
  planned: 'bg-amber-400',
  dropped: 'bg-red-400'
}
