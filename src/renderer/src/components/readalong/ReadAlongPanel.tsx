import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  BellRing, BookOpen, BookOpenCheck, CalendarDays, Check, ChevronDown, FastForward, Loader2, Lock, LogOut, Pencil,
  Radio, Send, Trash2, Undo2, Users, X
} from 'lucide-react'
import Modal from '../Modal'
import Avatar from '../Avatar'
import WorkCover from '../WorkCover'
import RichText from '../RichText'
import { useAuth } from '../../lib/auth'
import { timeAgo } from '../../lib/time'
import { useLibraryActions } from '../LibraryActions'
import { useReadingOptional } from '../reading/ReadingProvider'
import {
  canForce, cancelReadAlong, declineReadAlong, deleteRaPost, endLive, finishEstimate, forceAdvance, joinLive, joinReadAlong, leaveReadAlong,
  liveEndsAt, markStops, myMember, nudge, postToStop, raErrorKey, raPending, raPosts, startLive, waitingFor,
  type RaPost, type ReadAlong
} from '../../lib/readalong'
import type { Work } from '../../lib/types'

/** Saniyede bir yenilenen "şimdi" (canlı seans geri sayımı için) */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!active) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [active])
  return now
}

export const mmss = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** Bitiş gününe kalan takvim günü (0 = bugün, <0 = geçti) */
function daysLeft(due: string): number {
  const today = new Date(); today.setHours(0, 0, 0, 0)
  return Math.round((new Date(due + 'T00:00').getTime() - today.getTime()) / 86400_000)
}

/** Durak ilerleme çubuğu: geçilen duraklar dolu, açık durak vurgulu */
export function StopsBar({ ra, mine }: { ra: ReadAlong; mine?: number }) {
  const done = ra.status === 'finished' ? ra.stops.length : ra.current_stop - 1
  return (
    <div className="flex gap-0.5" aria-hidden>
      {ra.stops.map((s) => (
        <div key={s.idx} title={s.label}
          className={`h-1.5 flex-1 rounded-full ${s.idx <= done ? 'bg-accent' : s.idx === ra.current_stop && ra.status === 'active'
            ? (mine ?? 0) >= s.idx ? 'bg-accent-2' : 'bg-accent/40' : 'bg-line'}`} />
      ))}
    </div>
  )
}

export default function ReadAlongPanel({ ra, reload, onClose, onEdit, onNew }: {
  ra: ReadAlong
  reload: () => Promise<void>
  onClose: () => void
  onEdit: () => void
  onNew: () => void
}) {
  const { t, i18n } = useTranslation()
  const { profile } = useAuth()
  const { myEntries } = useLibraryActions()
  const reading = useReadingOptional()
  const me = myMember(ra, profile!.id)
  const joined = me?.status === 'joined'
  const myDone = me?.done_upto ?? 0
  const active = ra.status === 'active'
  const stop = ra.stops.find((s) => s.idx === ra.current_stop)
  const waiting = waitingFor(ra)
  const joinedMembers = ra.members.filter((m) => m.status === 'joined')
  const invited = ra.members.filter((m) => m.status === 'invited')
  const pending = raPending(ra)
  const creator = ra.members.find((m) => m.id === ra.creator_id)
  const liveEnd = liveEndsAt(ra)
  const now = useNow(!!liveEnd)
  const liveLeft = liveEnd ? liveEnd - now : 0
  const meLive = !!me?.live
  const est = finishEstimate(ra)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [liveMinutes, setLiveMinutes] = useState(30)
  const [showStops, setShowStops] = useState(false)

  // Tartışma
  const [posts, setPosts] = useState<RaPost[] | null>(null)
  const [locked, setLocked] = useState<Record<string, number>>({})
  const [topic, setTopic] = useState(0)
  const [draft, setDraft] = useState('')
  const loadPosts = () => raPosts(ra.id).then((r) => { setPosts(r?.posts ?? []); setLocked(r?.locked ?? {}) }).catch(() => setPosts([]))
  useEffect(() => { loadPosts() // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ra.id, myDone, ra.status])
  const visibleMax = active ? myDone : ra.stops.length
  const topicPosts = useMemo(() => (posts ?? []).filter((p) => p.stop === topic), [posts, topic])
  const canPost = topic === 0 || topic <= visibleMax

  async function run(key: string, fn: () => Promise<unknown>) {
    setBusy(key); setError(null)
    try { await fn(); await reload() } catch (e) { setError(t(raErrorKey(e))) }
    setBusy(null)
  }

  async function goLive(join: boolean) {
    await run('live', async () => {
      await joinLive(ra.id, join)
      // Kitap kütüphanede ise okuma sayacı da başlar (süre istatistiğe sayılır)
      if (join && reading && myEntries.has(ra.work.id) && ra.work.type === 'book') {
        await reading.start({ ...ra.work, year: null } as unknown as Work).catch(() => {})
      }
    })
  }

  async function send() {
    const body = draft.trim()
    if (!body) return
    await run('post', async () => { await postToStop(ra.id, topic, body); setDraft(''); await loadPosts() })
  }

  const stopLabel = (idx: number) => ra.stops.find((s) => s.idx === idx)?.label ?? ''
  const unitWord = t(`readalong.unitShort.${ra.unit}`)

  return (
    <Modal title={t('readalong.title')} onClose={onClose} wide="xl">
      {/* Eser ve genel ilerleme */}
      <div className="mb-4 flex items-center gap-4">
        <div className="w-14 shrink-0"><WorkCover work={ra.work as unknown as Work} small /></div>
        <div className="min-w-0 flex-1">
          <div className="truncate font-serif text-lg font-semibold"><bdi>{ra.work.title}</bdi></div>
          <div className="mb-2 text-sm text-muted">
            {ra.status === 'finished' ? t('readalong.finishedAll')
              : ra.status === 'cancelled' ? t('readalong.cancelled')
              : t('readalong.stopOf', { n: ra.current_stop, total: ra.stops.length })}
            {est && active && <> · {t('readalong.estimate', { date: est.toLocaleDateString(i18n.language, { day: 'numeric', month: 'long' }) })}</>}
          </div>
          <StopsBar ra={ra} mine={myDone} />
        </div>
        {ra.work.writing_id && (
          <Link to={`/read/${ra.work.writing_id}`} onClick={onClose} className="btn btn-ghost shrink-0 text-sm"><BookOpen size={15} />{t('readalong.openReader')}</Link>
        )}
      </div>

      {error && <p className="mb-3 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}

      {active && !joined && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-accent/40 bg-accent/10 p-4">
          <BookOpenCheck className="text-accent" />
          <div className="min-w-0 flex-1 text-sm">
            {me?.status === 'invited' && <div className="font-semibold">{t('readalong.invitedBy', { name: creator?.display_name || creator?.username || '' })}</div>}
            <div className="text-muted">{me?.status === 'invited' ? t('readalong.invitedText') : t('readalong.notJoined')}</div>
          </div>
          {me?.status === 'invited' && (
            <button className="btn btn-ghost" disabled={!!busy} data-testid="ra-decline"
              onClick={() => { if (confirm(t('readalong.declineConfirm'))) run('decline', () => declineReadAlong(ra.id)) }}>
              {busy === 'decline' ? <Loader2 size={15} className="animate-spin" /> : <X size={15} />}{t('readalong.decline')}
            </button>
          )}
          <button className="btn btn-primary" disabled={!!busy} onClick={() => run('join', () => joinReadAlong(ra.id))} data-testid="ra-join">
            {busy === 'join' ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}{t('readalong.join')}
          </button>
        </div>
      )}

      {active && joined && pending && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-panel-2/60 p-4" data-testid="ra-pending">
          <Loader2 size={18} className="shrink-0 animate-spin text-muted [animation-duration:2.5s]" />
          <div className="min-w-0 flex-1 text-sm">
            <div className="font-semibold">{t('readalong.pending')}</div>
            <div className="text-muted">{t('readalong.pendingText')}</div>
          </div>
          {ra.can_manage && (
            <button className="btn btn-ghost text-red-300" disabled={!!busy} data-testid="ra-withdraw"
              onClick={() => { if (confirm(t('readalong.withdrawConfirm'))) run('cancel', () => cancelReadAlong(ra.id)) }}>
              <X size={15} />{t('readalong.withdraw')}
            </button>
          )}
        </div>
      )}

      {ra.status === 'finished' && (
        <div className="mb-4 rounded-2xl border border-accent-2/40 bg-accent-2/10 p-4 text-sm">
          🎉 {t('readalong.finishedText', { date: ra.finished_at ? new Date(ra.finished_at).toLocaleDateString(i18n.language) : '' })}
          <button className="ml-3 text-accent hover:underline" onClick={onNew}>{t('readalong.newOne')}</button>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-[1.05fr_1fr]">
        <div className="space-y-4">
          {/* Açık durak */}
          {active && stop && (
            <section className="rounded-2xl bg-panel-2/60 p-4" data-testid="ra-current">
              <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{t('readalong.currentStop', { n: stop.idx })}</div>
              <div className="font-serif text-xl font-semibold"><bdi>{stop.label}</bdi></div>
              <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted">
                <span>{t('readalong.untilUnit', { n: stop.end_at, unit: unitWord })}</span>
                {stop.due_on && (
                  <span className={`flex items-center gap-1 ${daysLeft(stop.due_on) < 0 ? 'text-red-300' : daysLeft(stop.due_on) <= 1 ? 'text-amber-200' : ''}`}>
                    <CalendarDays size={12} />{new Date(stop.due_on + 'T00:00').toLocaleDateString(i18n.language, { day: 'numeric', month: 'short' })}
                    {' · '}{daysLeft(stop.due_on) < 0 ? t('readalong.overdue') : daysLeft(stop.due_on) === 0 ? t('readalong.dueToday') : t('readalong.daysLeft', { count: daysLeft(stop.due_on) })}
                  </span>
                )}
                <span>{t('readalong.openedAgo', { ago: timeAgo(ra.stop_opened_at, i18n.language) })}</span>
              </div>

              {joined && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {myDone >= ra.current_stop ? (
                    <>
                      <span className="flex items-center gap-1.5 text-sm text-accent-2"><Check size={16} />{waiting.length ? t('readalong.doneWaiting', { count: waiting.length }) : t('readalong.doneAll')}</span>
                      <button className="ml-auto flex items-center gap-1 text-xs text-muted hover:text-text" disabled={!!busy}
                        onClick={() => run('undo', () => markStops(ra.id, ra.current_stop - 1))}><Undo2 size={13} />{t('readalong.undo')}</button>
                    </>
                  ) : myDone < ra.current_stop - 1 ? (
                    <button className="btn btn-primary" disabled={!!busy} onClick={() => run('mark', () => markStops(ra.id, myDone + 1))}>
                      <Check size={15} />{t('readalong.markBehind', { label: stopLabel(myDone + 1) })}
                    </button>
                  ) : (
                    <button className="btn btn-primary" disabled={!!busy} onClick={() => run('mark', () => markStops(ra.id, ra.current_stop))} data-testid="ra-done">
                      {busy === 'mark' ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}{t('readalong.iFinished')}
                    </button>
                  )}
                </div>
              )}
              {ra.work.writing_id && joined && myDone < ra.current_stop && <p className="mt-2 text-xs text-muted">{t('readalong.autoMarkHint')}</p>}

              {waiting.length > 0 && (
                <div className="mt-4">
                  <div className="mb-1.5 text-xs text-muted">{t('readalong.waitingFor')}</div>
                  <div className="space-y-1.5">
                    {waiting.map((m) => {
                      const nudged = !!m.nudged_at && Date.now() - new Date(m.nudged_at).getTime() < 12 * 3600_000
                      return (
                        <div key={m.id} className="flex items-center gap-2 text-sm">
                          <Avatar profile={m} size="xs" />
                          <span className="min-w-0 flex-1 truncate"><bdi>{m.display_name ?? m.username}</bdi>
                            {m.done_upto < ra.current_stop - 1 && <span className="ml-1 text-xs text-muted">· {t('readalong.atStop', { n: m.done_upto + 1 })}</span>}</span>
                          {m.id !== profile!.id && joined && myDone >= ra.current_stop && (
                            <button disabled={nudged || !!busy} onClick={() => run('nudge' + m.id, () => nudge(ra.id, m.id))}
                              className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-accent transition hover:bg-accent/10 disabled:text-muted disabled:hover:bg-transparent">
                              <BellRing size={13} />{nudged ? t('readalong.nudged') : t('readalong.nudge')}
                            </button>
                          )}
                        </div>
                      )
                    })}
                  </div>
                  {ra.can_manage && myDone >= ra.current_stop && (
                    canForce(ra) ? (
                      <button className="mt-3 flex items-center gap-1.5 text-xs text-amber-200 hover:underline" disabled={!!busy}
                        onClick={() => { if (confirm(t('readalong.forceConfirm'))) run('force', () => forceAdvance(ra.id)) }}>
                        <FastForward size={13} />{t('readalong.force')}
                      </button>
                    ) : <p className="mt-3 text-xs text-muted">{t('readalong.forceLater')}</p>
                  )}
                </div>
              )}
            </section>
          )}

          {/* Canlı seans */}
          {active && (
            <section className={`rounded-2xl p-4 ${liveEnd ? 'border border-red-400/40 bg-red-500/[.07]' : 'bg-panel-2/60'}`} data-testid="ra-live">
              {liveEnd ? (
                <>
                  <div className="flex items-center gap-2 font-medium">
                    <span className="relative flex h-2.5 w-2.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-60" /><span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-400" /></span>
                    {t('readalong.liveNow')}<span className="ml-auto font-mono tabular-nums">{mmss(liveLeft)}</span>
                  </div>
                  <div className="mt-2 flex -space-x-1.5">
                    {ra.members.filter((m) => m.live).map((m) => <span key={m.id} title={m.display_name ?? m.username} className="rounded-full ring-2 ring-panel"><Avatar profile={m} size="xs" /></span>)}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {joined && (meLive
                      ? <button className="btn btn-ghost text-sm" disabled={!!busy} onClick={() => goLive(false)}>{t('readalong.liveLeave')}</button>
                      : <button className="btn btn-primary text-sm" disabled={!!busy} onClick={() => goLive(true)} data-testid="ra-live-join"><Radio size={15} />{t('readalong.liveJoin')}</button>)}
                    {(ra.live?.by === profile!.id || ra.can_manage) && (
                      <button className="btn btn-ghost text-sm" disabled={!!busy} onClick={() => run('live', () => endLive(ra.id))}><X size={15} />{t('readalong.liveEnd')}</button>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-2 font-medium"><Radio size={16} className="text-accent" />{t('readalong.liveTitle')}</div>
                  <p className="mt-1 text-xs text-muted">{t('readalong.liveHint')}</p>
                  {joined && (
                    <div className="mt-3 flex items-center gap-2">
                      <select className="input w-28 py-1.5 text-sm" value={liveMinutes} onChange={(e) => setLiveMinutes(Number(e.target.value))}>
                        {[15, 30, 45, 60, 90].map((m) => <option key={m} value={m}>{t('readalong.minutes', { count: m })}</option>)}
                      </select>
                      <button className="btn btn-primary text-sm" disabled={!!busy} data-testid="ra-live-start"
                        onClick={() => run('live', async () => {
                          await startLive(ra.id, liveMinutes)
                          if (reading && myEntries.has(ra.work.id) && ra.work.type === 'book') await reading.start({ ...ra.work, year: null } as unknown as Work).catch(() => {})
                        })}>
                        {busy === 'live' ? <Loader2 size={15} className="animate-spin" /> : <Radio size={15} />}{t('readalong.liveStart')}
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>
          )}

          {/* Üyeler */}
          <section>
            <div className="mb-2 flex items-center gap-1.5 text-sm font-medium"><Users size={15} />{t('readalong.members', { count: joinedMembers.length })}</div>
            <div className="space-y-2">
              {joinedMembers.map((m) => (
                <div key={m.id} className="flex items-center gap-2 text-sm">
                  <Avatar profile={m} size="xs" />
                  <span className="w-28 truncate"><bdi>{m.display_name ?? m.username}</bdi></span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-line">
                    <div className="h-full rounded-full bg-accent" style={{ width: `${(m.done_upto / Math.max(1, ra.stops.length)) * 100}%` }} />
                  </div>
                  <span className="w-12 text-right text-xs tabular-nums text-muted">{m.done_upto}/{ra.stops.length}</span>
                </div>
              ))}
            </div>
            {invited.length > 0 && <p className="mt-2 text-xs text-muted">{t('readalong.invitedCount', { count: invited.length })}</p>}
          </section>

          {/* Tüm duraklar */}
          <section>
            <button onClick={() => setShowStops((s) => !s)} className="flex items-center gap-1 text-sm font-medium">
              <ChevronDown size={15} className={`transition ${showStops ? '' : '-rotate-90'}`} />{t('readalong.allStops', { count: ra.stops.length })}
            </button>
            {showStops && (
              <ol className="mt-2 space-y-1 text-sm">
                {ra.stops.map((s) => {
                  const passed = ra.status === 'finished' || s.idx < ra.current_stop
                  const open = active && s.idx === ra.current_stop
                  return (
                    <li key={s.idx} className={`flex items-center gap-2 rounded-lg px-2 py-1 ${open ? 'bg-accent/10' : ''}`}>
                      <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10px] ${passed ? 'bg-accent text-white' : open ? 'border border-accent text-accent' : 'border border-line text-muted'}`}>
                        {passed ? <Check size={11} /> : s.idx}
                      </span>
                      <span className={`min-w-0 flex-1 truncate ${passed || open ? '' : 'text-muted'}`}><bdi>{s.label}</bdi></span>
                      {s.due_on && <span className="text-xs text-muted">{new Date(s.due_on + 'T00:00').toLocaleDateString(i18n.language, { day: 'numeric', month: 'short' })}</span>}
                    </li>
                  )
                })}
              </ol>
            )}
          </section>
        </div>

        {/* Durak tartışması */}
        <section className="flex min-h-[320px] flex-col rounded-2xl border border-line p-3" data-testid="ra-discussion">
          <div className="mb-2 text-sm font-medium">{t('readalong.discussion')}</div>
          <div className="mb-2 flex flex-wrap gap-1.5">
            {[0, ...ra.stops.map((s) => s.idx)].filter((i) => i === 0 || i <= Math.max(visibleMax, ra.current_stop)).map((i) => {
              const isLocked = i > visibleMax
              const n = locked[String(i)] ?? 0
              return (
                <button key={i} onClick={() => setTopic(i)} title={i ? stopLabel(i) : undefined}
                  className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-xs transition ${topic === i ? 'bg-accent text-white' : 'bg-panel-2 text-muted hover:text-text'}`}>
                  {isLocked && <Lock size={11} />}{i === 0 ? t('readalong.general') : t('readalong.stopN', { n: i })}
                  {isLocked && n > 0 && <span className="opacity-80">· {n}</span>}
                </button>
              )
            })}
          </div>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1" style={{ maxHeight: 360 }}>
            {posts === null ? <Loader2 className="mx-auto mt-8 animate-spin text-muted" />
              : topic > visibleMax ? (
                <div className="mt-8 flex flex-col items-center gap-2 px-4 text-center text-sm text-muted">
                  <Lock size={20} />
                  {t('readalong.lockedTopic', { count: locked[String(topic)] ?? 0, label: stopLabel(topic) })}
                </div>
              ) : topicPosts.length === 0 ? (
                <p className="mt-8 text-center text-sm text-muted">{topic === 0 ? t('readalong.emptyGeneral') : t('readalong.emptyStop')}</p>
              ) : topicPosts.map((p) => (
                <div key={p.id} className="group flex gap-2">
                  <Avatar profile={p.author} size="xs" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2 text-xs"><span className="font-medium"><bdi>{p.author.display_name ?? p.author.username}</bdi></span>
                      <span className="text-muted">{timeAgo(p.created_at, i18n.language)}</span>
                      {(p.author.id === profile!.id || ra.can_manage) && (
                        <button className="ml-auto text-muted opacity-0 transition hover:text-red-300 group-hover:opacity-100" title={t('common.remove')}
                          onClick={() => run('del', async () => { await deleteRaPost(p.id); await loadPosts() })}><Trash2 size={12} /></button>
                      )}
                    </div>
                    <div className="bidi whitespace-pre-line text-sm"><RichText text={p.body} /></div>
                  </div>
                </div>
              ))}
          </div>
          {canPost && (joined || topic === 0) && (
            <div className="mt-2 flex gap-2">
              <input className="input flex-1 py-2 text-sm" value={draft} maxLength={2000} data-testid="ra-post-input"
                placeholder={topic === 0 ? t('readalong.writeGeneral') : t('readalong.writeStop', { n: topic })}
                onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }} />
              <button className="btn btn-primary px-3" disabled={!draft.trim() || busy === 'post'} onClick={send} title={t('chat.send')}><Send size={15} /></button>
            </div>
          )}
        </section>
      </div>

      {/* Yönetim */}
      <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-line pt-4 text-sm">
        {active && ra.can_manage && <button className="btn btn-ghost text-sm" onClick={onEdit}><Pencil size={14} />{t('readalong.editStops')}</button>}
        {active && ra.can_manage && !pending && (
          <button className="btn btn-ghost text-sm text-red-300" disabled={!!busy}
            onClick={() => { if (confirm(t('readalong.cancelConfirm'))) run('cancel', () => cancelReadAlong(ra.id)) }}><X size={14} />{t('readalong.cancel')}</button>
        )}
        {active && joined && ra.creator_id !== profile!.id && (
          <button className="btn btn-ghost ml-auto text-sm" disabled={!!busy}
            onClick={() => { if (confirm(t('readalong.leaveConfirm'))) run('leave', () => leaveReadAlong(ra.id)) }}><LogOut size={14} />{t('readalong.leave')}</button>
        )}
      </div>
    </Modal>
  )
}
