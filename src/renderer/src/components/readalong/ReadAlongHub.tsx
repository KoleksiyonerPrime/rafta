import { useEffect, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { BookOpenCheck, Check, ChevronRight, Loader2, Radio, X } from 'lucide-react'
import WorkCover from '../WorkCover'
import ReadAlongPanel, { StopsBar, mmss, useNow } from './ReadAlongPanel'
import CreateReadAlong from './CreateReadAlong'
import { useReadAlong } from './useReadAlong'
import { useAuth } from '../../lib/auth'
import { cancelReadAlong, declineReadAlong, joinLive, joinReadAlong, liveEndsAt, markStops, myMember, raErrorKey, raPending, waitingFor, type RaContext, type ReadAlong } from '../../lib/readalong'
import type { Work } from '../../lib/types'

/**
 * Sohbet ve kulüp sayfalarına birlikte okuma: başlık düğmesi, kompakt şerit, panel ve oluşturma penceresi.
 * `?ra=1` ile gelinirse (bildirimden) panel kendiliğinden açılır.
 */
export function useReadAlongHub(ctx: RaContext, defaultWork?: Work | null) {
  const { t } = useTranslation()
  const { profile } = useAuth()
  const { ra, reload } = useReadAlong(ctx)
  const [view, setView] = useState<null | 'panel' | 'create' | 'edit'>(null)
  const [params, setParams] = useSearchParams()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (params.get('ra') !== '1' || ra === undefined) return
    setView(ra ? 'panel' : null)
    const next = new URLSearchParams(params); next.delete('ra')
    setParams(next, { replace: true })
  }, [params, ra, setParams])
  // Sohbet değişince açık pencere kapanır
  const key = ctx.conversationId ?? ctx.clubId
  useEffect(() => { setView(null); setError(null) }, [key])

  const active = ra?.status === 'active' ? ra : null
  const me = ra && profile ? myMember(ra, profile.id) : undefined
  const joined = me?.status === 'joined'
  const myDone = me?.done_upto ?? 0
  /** Sohbette spoiler etiketi için: aktif ve katıldıysam bitirdiğim son durak */
  const spoilerStop = active && joined && myDone > 0 ? myDone : null
  const liveEnd = active ? liveEndsAt(active) : null
  const now = useNow(!!liveEnd)
  const liveOn = !!liveEnd && liveEnd > now
  /** Davet henüz kabul edilmedi: duraklar ilerlemez */
  const pending = !!active && raPending(active)
  const creator = active?.members.find((m) => m.id === active.creator_id)
  const myTurn = !!active && (me?.status === 'invited' || (joined && !pending && myDone < active.current_stop))

  async function quick(fn: () => Promise<unknown>) {
    setBusy(true); setError(null)
    try { await fn(); await reload() } catch (e) { setError(t(raErrorKey(e))) }
    setBusy(false)
  }

  const button: ReactNode = ra === undefined ? null : (
    <button title={ra ? t('readalong.title') : t('readalong.start')} data-testid="ra-button"
      onClick={() => setView(ra ? 'panel' : 'create')}
      className={`relative rounded-lg p-2 hover:bg-panel-2 hover:text-text ${active ? 'text-accent' : 'text-muted'}`}>
      <BookOpenCheck size={17} />
      {(myTurn || liveOn) && <span className={`absolute right-1 top-1 h-2 w-2 rounded-full ring-2 ring-panel ${liveOn ? 'bg-red-400' : 'bg-accent-2'}`} />}
    </button>
  )

  const stop = active?.stops.find((s) => s.idx === active.current_stop)
  const finishedCount = active ? active.members.filter((m) => m.status === 'joined' && m.done_upto >= active.current_stop).length : 0
  const joinedCount = active ? active.members.filter((m) => m.status === 'joined').length : 0

  const banner: ReactNode = active && stop ? (
    <div className="flex items-center gap-3 border-b border-line bg-panel/60 px-5 py-2 max-md:px-3" data-testid="ra-banner">
      <button onClick={() => setView('panel')} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <div className="w-7 shrink-0"><WorkCover work={active.work} small /></div>
        <div className="min-w-0 flex-1">
          {me?.status === 'invited' || pending ? (
            <>
              <div className="truncate text-xs font-semibold text-accent">
                {me?.status === 'invited' ? t('readalong.invitedBy', { name: creator?.display_name || creator?.username || '' }) : t('readalong.pending')}
              </div>
              <div className="truncate text-xs text-muted"><bdi>{active.work.title}</bdi> · {t('readalong.stopShort', { n: 1, total: active.stops.length })}</div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-1.5 truncate text-xs">
                <span className="font-semibold text-accent">{t('readalong.stopShort', { n: active.current_stop, total: active.stops.length })}</span>
                <span className="truncate"><bdi>{stop.label}</bdi></span>
                <span className="shrink-0 text-muted">· {t('readalong.finishedCount', { done: finishedCount, total: joinedCount })}</span>
              </div>
              <div className="mt-1 max-w-xs"><StopsBar ra={active} mine={myDone} /></div>
            </>
          )}
        </div>
        <ChevronRight size={15} className="shrink-0 text-muted" />
      </button>
      {error && <span className="max-w-40 truncate text-xs text-red-300" title={error}>{error}</span>}
      {liveOn && joined && !me?.live && (
        <button className="flex shrink-0 items-center gap-1.5 rounded-full bg-red-500/15 px-3 py-1 text-xs font-medium text-red-200 hover:bg-red-500/25" disabled={busy}
          onClick={() => quick(() => joinLive(active.id, true))}>
          <Radio size={13} />{t('readalong.liveShort', { left: mmss(liveEnd! - now) })}
        </button>
      )}
      {liveOn && me?.live && <span className="flex shrink-0 items-center gap-1 text-xs text-red-200"><Radio size={13} />{mmss(liveEnd! - now)}</span>}
      {me?.status === 'invited' ? (
        <div className="flex shrink-0 items-center gap-1.5">
          <button className="btn btn-ghost px-3 py-1.5 text-xs" disabled={busy} data-testid="ra-banner-decline"
            onClick={() => { if (confirm(t('readalong.declineConfirm'))) quick(() => declineReadAlong(active.id)) }}>
            <X size={13} />{t('readalong.decline')}
          </button>
          <button className="btn btn-primary px-3 py-1.5 text-xs" disabled={busy} data-testid="ra-banner-join" onClick={() => quick(() => joinReadAlong(active.id))}>
            {busy ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}{t('readalong.join')}
          </button>
        </div>
      ) : !me ? (
        <button className="btn btn-ghost shrink-0 px-3 py-1.5 text-xs" disabled={busy} onClick={() => quick(() => joinReadAlong(active.id))}>
          <Check size={13} />{t('readalong.join')}
        </button>
      ) : pending ? (
        active.can_manage ? (
          <button className="btn btn-ghost shrink-0 px-3 py-1.5 text-xs text-red-300" disabled={busy} data-testid="ra-banner-withdraw"
            onClick={() => { if (confirm(t('readalong.withdrawConfirm'))) quick(() => cancelReadAlong(active.id)) }}>
            <X size={13} />{t('readalong.withdraw')}
          </button>
        ) : null
      ) : joined && myDone === active.current_stop - 1 ? (
        <button className="btn btn-primary shrink-0 px-3 py-1.5 text-xs" disabled={busy} data-testid="ra-banner-done"
          onClick={() => quick(() => markStops(active.id, active.current_stop))}>
          {busy ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}{t('readalong.iFinished')}
        </button>
      ) : joined && myDone >= active.current_stop && waitingFor(active).length > 0 ? (
        <span className="shrink-0 text-xs text-accent-2"><Check size={13} className="mr-1 inline" />{t('readalong.youDone')}</span>
      ) : null}
    </div>
  ) : null

  const modals: ReactNode = (
    <>
      {view === 'panel' && ra && (
        <ReadAlongPanel ra={ra} reload={reload} onClose={() => setView(null)}
          onEdit={() => setView('edit')} onNew={() => setView('create')} />
      )}
      {(view === 'create' || (view === 'edit' && ra)) && (
        <CreateReadAlong ctx={ctx} defaultWork={defaultWork} existing={view === 'edit' ? ra! : undefined}
          onClose={() => setView(ra ? 'panel' : null)}
          onDone={async () => { await reload(); setView('panel') }} />
      )}
    </>
  )

  const open = () => setView(ra ? 'panel' : 'create')
  return { ra: ra as ReadAlong | null | undefined, button, banner, modals, spoilerStop, myDone, myTurn, liveOn, open }
}
