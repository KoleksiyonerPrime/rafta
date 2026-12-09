import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useAuth } from '../../lib/auth'
import { getWork } from '../../lib/library'
import { getRunningSession, startReadingSession, type ReadingSession } from '../../lib/reading'
import type { Work } from '../../lib/types'
import { useLibraryActions } from '../LibraryActions'
import { ManualSessionDialog, StopSessionDialog } from './ReadingDialogs'

interface Reading {
  /** Çalışan sayaç */
  running: ReadingSession | null
  runningWork: Work | null
  /** Sayacı başlat. Başka bir eserde sayaç çalışıyorsa önce onu bitirme penceresi açılır */
  start: (w: Work) => Promise<void>
  /** Bitirme penceresini aç (sayfa sorulur) */
  requestStop: () => void
  /** Elle süre ekleme penceresi */
  openManual: (w: Work) => void
  busy: boolean
  error: string | null
}

const Ctx = createContext<Reading | null>(null)

type Dialog = { kind: 'stop'; next?: Work } | { kind: 'manual'; work: Work }

export function ReadingProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth()
  const { myEntries } = useLibraryActions()
  const [running, setRunning] = useState<ReadingSession | null>(null)
  const [fetched, setFetched] = useState<Work | null>(null)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(() => {
    if (!profile) return
    getRunningSession(profile.id).then(setRunning).catch(() => {})
  }, [profile])

  // Açılışta ve pencereye dönünce (başka cihazda başlatılmış/bitirilmiş olabilir)
  useEffect(() => {
    refresh()
    const onVis = () => { if (document.visibilityState === 'visible') refresh() }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [refresh])

  const fromLibrary = running ? myEntries.get(running.work_id)?.work ?? null : null
  useEffect(() => {
    if (!running || fromLibrary) return
    getWork(running.work_id).then(setFetched).catch(() => {})
  }, [running, fromLibrary])
  const runningWork = fromLibrary ?? (fetched && running && fetched.id === running.work_id ? fetched : null)

  const begin = useCallback(async (w: Work) => {
    setBusy(true)
    setError(null)
    try { setRunning(await startReadingSession(w.id)) } catch { setError('reading.startFailed') } finally { setBusy(false) }
  }, [])

  const value = useMemo<Reading>(() => ({
    running,
    runningWork,
    start: async (w) => {
      if (running && running.work_id === w.id) return
      if (running) { setDialog({ kind: 'stop', next: w }); return }
      await begin(w)
    },
    requestStop: () => { if (running) setDialog({ kind: 'stop' }) },
    openManual: (w) => setDialog({ kind: 'manual', work: w }),
    busy,
    error
  }), [running, runningWork, begin, busy, error])

  return (
    <Ctx.Provider value={value}>
      {children}
      {dialog?.kind === 'stop' && running && (
        <StopSessionDialog
          session={running}
          work={runningWork}
          entry={myEntries.get(running.work_id) ?? null}
          next={dialog.next ?? null}
          onClose={() => setDialog(null)}
          onDone={(next) => {
            setRunning(null)
            setDialog(null)
            if (next) begin(next)
          }}
          onGone={() => { setDialog(null); refresh() }}
        />
      )}
      {dialog?.kind === 'manual' && (
        <ManualSessionDialog work={dialog.work} entry={myEntries.get(dialog.work.id) ?? null} onClose={() => setDialog(null)} />
      )}
    </Ctx.Provider>
  )
}

export function useReading(): Reading {
  const c = useContext(Ctx)
  if (!c) throw new Error('ReadingProvider missing')
  return c
}

/** Sağlayıcı dışında (ör. test kabuğu) sessizce boş döner */
export function useReadingOptional(): Reading | null {
  return useContext(Ctx)
}
