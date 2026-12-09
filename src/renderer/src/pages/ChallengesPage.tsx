import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, CalendarDays, Crown, Loader2, LogOut, Plus, Share2, Trophy, UserPlus } from 'lucide-react'
import Avatar from '../components/Avatar'
import Modal from '../components/Modal'
import FriendPicker from '../components/FriendPicker'
import { useAuth } from '../lib/auth'
import { errorKey } from '../lib/api'
import { createPost } from '../lib/feed'
import { minutesText, localDay } from '../lib/reading'
import {
  answerChallenge, CHALLENGE_METRICS, challengeBoard, createChallenge, inviteToChallenge, leaveChallenge, monthlyLeaderboard,
  myChallenges, phaseOf, remainingText, type ChallengeBoard, type ChallengeMetric, type LeaderRow, type MyChallenge
} from '../lib/challenges'

function useScore() {
  const { t, i18n } = useTranslation()
  return useCallback((metric: ChallengeMetric, n: number) => (metric === 'minutes'
    ? minutesText(n, i18n.language)
    : t(`challenges.unit.${metric}`, { count: n, n: n.toLocaleString(i18n.language) })), [t, i18n.language])
}

const dateText = (iso: string, lang: string) => new Date(iso).toLocaleDateString(lang, { day: 'numeric', month: 'short' })

export default function ChallengesPage() {
  const { id } = useParams()
  return id ? <BoardView key={id} id={id} /> : <ChallengeHome />
}

function ChallengeHome() {
  const { t } = useTranslation()
  const [tab, setTab] = useState<'mine' | 'monthly'>('mine')
  const [creating, setCreating] = useState(false)
  const navigate = useNavigate()
  return (
    <div className="mx-auto max-w-4xl p-8 max-md:p-4">
      <div className="mb-6 flex flex-wrap items-end gap-3">
        <div className="flex-1">
          <h1 className="text-3xl font-semibold tracking-tight">{t('challenges.title')}</h1>
          <p className="mt-1 text-sm text-muted">{t('challenges.subtitle')}</p>
        </div>
        <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={16} />{t('challenges.new')}</button>
      </div>
      <div className="mb-5 flex w-fit gap-1 rounded-xl bg-panel p-1">
        {(['mine', 'monthly'] as const).map((x) => (
          <button key={x} onClick={() => setTab(x)}
            className={`rounded-lg px-3.5 py-1.5 text-sm transition ${tab === x ? 'bg-panel-2 text-text' : 'text-muted hover:text-text'}`}>{t(`challenges.tabs.${x}`)}</button>
        ))}
      </div>
      {tab === 'mine' ? <MyList onCreate={() => setCreating(true)} /> : <Monthly />}
      {creating && <CreateDialog onClose={() => setCreating(false)} onCreated={(cid) => navigate(`/challenges/${cid}`)} />}
    </div>
  )
}

function MyList({ onCreate }: { onCreate: () => void }) {
  const { t, i18n } = useTranslation()
  const score = useScore()
  const [list, setList] = useState<MyChallenge[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const load = useCallback(() => { myChallenges().then(setList).catch(() => setList([])) }, [])
  useEffect(load, [load])

  async function answer(id: string, accept: boolean) {
    setBusy(id)
    try { await answerChallenge(id, accept) } catch { /* yenile */ }
    setBusy(null)
    load()
  }

  if (list === null) return <div className="flex flex-col gap-3">{[0, 1, 2].map((i) => <div key={i} className="h-20 animate-pulse rounded-2xl bg-panel" />)}</div>
  const invites = list.filter((c) => c.my_status === 'invited' && phaseOf(c) !== 'ended')
  const active = list.filter((c) => c.my_status === 'joined' && phaseOf(c) !== 'ended')
  const done = list.filter((c) => c.my_status === 'joined' && phaseOf(c) === 'ended')

  if (!invites.length && !active.length && !done.length) {
    return (
      <div className="card flex flex-col items-center gap-2 py-14 text-center">
        <Trophy size={28} className="text-accent" />
        <p className="font-medium">{t('challenges.empty')}</p>
        <p className="max-w-md text-sm text-muted">{t('challenges.emptyHint')}</p>
        <button className="btn btn-primary mt-2" onClick={onCreate}><Plus size={16} />{t('challenges.new')}</button>
      </div>
    )
  }

  const Card = ({ c }: { c: MyChallenge }) => {
    const ph = phaseOf(c)
    return (
      <Link to={`/challenges/${c.id}`} className="card flex items-center gap-4 p-4 transition hover:border-line">
        <div className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl ${c.i_won ? 'bg-amber-400/15 text-amber-300' : 'bg-accent/12 text-accent'}`}>
          {c.i_won ? <Crown size={20} /> : <Trophy size={20} />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="bidi truncate font-medium">{c.title}</div>
          <div className="mt-0.5 text-xs text-muted">
            {t(`challenges.metric.${c.metric}`)} · {t('challenges.people', { count: c.members })} · {ph === 'running'
              ? t('challenges.endsIn', { time: remainingText(c.ends_at, i18n.language) })
              : ph === 'upcoming' ? t('challenges.startsOn', { date: dateText(c.starts_at, i18n.language) })
                : t('challenges.endedOn', { date: dateText(c.ends_at, i18n.language) })}
          </div>
        </div>
        {c.my_status === 'joined' && ph !== 'upcoming' && (
          <div className="text-right">
            <div className="font-semibold">{t('challenges.rank', { n: c.my_rank })}</div>
            <div className="text-xs text-muted">{score(c.metric, c.my_score)}</div>
          </div>
        )}
      </Link>
    )
  }

  return (
    <div className="flex flex-col gap-7">
      {invites.length > 0 && (
        <section>
          <h2 className="mb-2.5 text-sm font-semibold text-muted">{t('challenges.invites')}</h2>
          <div className="flex flex-col gap-2.5">
            {invites.map((c) => (
              <div key={c.id} className="card flex flex-wrap items-center gap-3 border-accent/40 p-4">
                <Trophy size={20} className="text-accent" />
                <Link to={`/challenges/${c.id}`} className="min-w-0 flex-1">
                  <div className="bidi truncate font-medium">{c.title}</div>
                  <div className="text-xs text-muted">{t(`challenges.metric.${c.metric}`)} · {dateText(c.starts_at, i18n.language)} – {dateText(c.ends_at, i18n.language)}</div>
                </Link>
                <button className="btn btn-ghost py-1.5 text-sm" disabled={busy === c.id} onClick={() => answer(c.id, false)}>{t('challenges.decline')}</button>
                <button className="btn btn-primary py-1.5 text-sm" disabled={busy === c.id} onClick={() => answer(c.id, true)}>{t('challenges.join')}</button>
              </div>
            ))}
          </div>
        </section>
      )}
      {active.length > 0 && (
        <section>
          <h2 className="mb-2.5 text-sm font-semibold text-muted">{t('challenges.active')}</h2>
          <div className="flex flex-col gap-2.5">{active.map((c) => <Card key={c.id} c={c} />)}</div>
        </section>
      )}
      {done.length > 0 && (
        <section>
          <h2 className="mb-2.5 text-sm font-semibold text-muted">{t('challenges.finished')}</h2>
          <div className="flex flex-col gap-2.5">{done.map((c) => <Card key={c.id} c={c} />)}</div>
        </section>
      )}
    </div>
  )
}

/** Sıralı skor satırları (yarışma tablosu ve aylık sıralama ortak) */
function Ranking({ rows, metric, meId }: {
  rows: { id: string; username: string; display_name: string | null; avatar_url: string | null; score: number; winner?: boolean }[]
  metric: ChallengeMetric
  meId: string | undefined
}) {
  const score = useScore()
  const top = Math.max(1, ...rows.map((r) => r.score))
  let rank = 0
  let prev = -1
  return (
    <ol className="flex flex-col gap-1.5">
      {rows.map((r, i) => {
        if (r.score !== prev) { rank = i + 1; prev = r.score }
        const me = r.id === meId
        return (
          <li key={r.id} className={`flex items-center gap-3 rounded-2xl px-3 py-2.5 ${me ? 'bg-accent/10' : 'bg-panel'}`}>
            <span className={`w-6 text-center text-sm font-semibold tabular-nums ${rank === 1 && r.score > 0 ? 'text-amber-300' : 'text-muted'}`}>{rank}</span>
            <Link to={`/u/${r.username}`} className="shrink-0"><Avatar profile={r} size="sm" /></Link>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <Link to={`/u/${r.username}`} className="bidi truncate text-sm font-medium hover:underline">{r.display_name ?? r.username}</Link>
                {r.winner && <Crown size={14} className="shrink-0 text-amber-300" />}
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-panel-2">
                {r.score > 0 && <div className="h-full rounded-r-[4px] bg-accent" style={{ width: `${(r.score / top) * 100}%` }} />}
              </div>
            </div>
            <span className="w-24 shrink-0 text-right text-sm font-semibold">{score(metric, r.score)}</span>
          </li>
        )
      })}
    </ol>
  )
}

function Monthly() {
  const { t, i18n } = useTranslation()
  const { profile } = useAuth()
  const [metric, setMetric] = useState<ChallengeMetric>('pages')
  const [prev, setPrev] = useState(false)
  const [rows, setRows] = useState<LeaderRow[] | null>(null)
  const month = useMemo(() => { const d = new Date(); d.setDate(1); if (prev) d.setMonth(d.getMonth() - 1); return d }, [prev])

  useEffect(() => {
    setRows(null)
    monthlyLeaderboard(metric, month).then(setRows).catch(() => setRows([]))
  }, [metric, month])

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex gap-1 rounded-xl bg-panel p-1">
          {[false, true].map((p) => (
            <button key={String(p)} onClick={() => setPrev(p)}
              className={`rounded-lg px-3 py-1 text-sm capitalize transition ${prev === p ? 'bg-panel-2 text-text' : 'text-muted hover:text-text'}`}>
              {(() => { const d = new Date(); d.setDate(1); if (p) d.setMonth(d.getMonth() - 1); return d.toLocaleDateString(i18n.language, { month: 'long' }) })()}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1 rounded-xl bg-panel p-1">
          {CHALLENGE_METRICS.map((m) => (
            <button key={m} onClick={() => setMetric(m)}
              className={`rounded-lg px-3 py-1 text-sm transition ${metric === m ? 'bg-panel-2 text-text' : 'text-muted hover:text-text'}`}>{t(`challenges.metric.${m}`)}</button>
          ))}
        </div>
      </div>
      <p className="mb-3 text-xs text-muted">{t('challenges.monthlyHint')}</p>
      {rows === null
        ? <div className="flex flex-col gap-1.5">{[0, 1, 2, 3].map((i) => <div key={i} className="h-14 animate-pulse rounded-2xl bg-panel" />)}</div>
        : rows.length <= 1
          ? <div className="card text-sm text-muted">{t('challenges.monthlyEmpty')}</div>
          : <Ranking rows={rows} metric={metric} meId={profile?.id} />}
    </div>
  )
}

function BoardView({ id }: { id: string }) {
  const { t, i18n } = useTranslation()
  const { profile } = useAuth()
  const navigate = useNavigate()
  const [board, setBoard] = useState<ChallengeBoard | null | undefined>(undefined)
  const [inviting, setInviting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [shared, setShared] = useState(false)
  const load = useCallback(() => { challengeBoard(id).then(setBoard).catch(() => setBoard(null)) }, [id])
  useEffect(load, [load])

  if (board === undefined) return <div className="mx-auto max-w-3xl p-8"><div className="h-40 animate-pulse rounded-2xl bg-panel" /></div>
  if (board === null) {
    return (
      <div className="mx-auto max-w-3xl p-8 max-md:p-4">
        <Link to="/challenges" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-text"><ArrowLeft size={15} />{t('challenges.title')}</Link>
        <div className="card text-sm text-muted">{t('challenges.notFound')}</div>
      </div>
    )
  }

  const c = board.challenge
  const ph = phaseOf(c)
  const joined = board.members.filter((m) => m.joined)
  const pending = board.members.filter((m) => !m.joined)
  const start = new Date(c.starts_at).getTime()
  const end = new Date(c.ends_at).getTime()
  const pct = Math.max(0, Math.min(100, ((Date.now() - start) / (end - start)) * 100))
  const winners = joined.filter((m) => m.winner)
  const iWon = winners.some((w) => w.id === profile?.id)

  async function act(fn: () => Promise<void>, after?: () => void) {
    setBusy(true)
    try { await fn(); after?.() } catch { /* tablo yenilenir */ }
    setBusy(false)
    load()
  }

  async function share() {
    setBusy(true)
    try {
      await createPost({ body: t('challenges.sharePost', { title: c.title, n: joined.length }) })
      setShared(true)
    } catch { /* yok say */ }
    setBusy(false)
  }

  return (
    <div className="mx-auto max-w-3xl p-8 max-md:p-4">
      <Link to="/challenges" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-text"><ArrowLeft size={15} />{t('challenges.title')}</Link>

      <div className="card mb-5">
        <div className="flex items-start gap-3">
          <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-accent/12 text-accent"><Trophy size={22} /></div>
          <div className="min-w-0 flex-1">
            <h1 className="bidi text-2xl font-semibold tracking-tight">{c.title}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
              <span className="rounded-full bg-panel-2 px-2.5 py-0.5 text-xs text-text">{t(`challenges.metric.${c.metric}`)}</span>
              <span className="flex items-center gap-1"><CalendarDays size={14} />{dateText(c.starts_at, i18n.language)} – {dateText(c.ends_at, i18n.language)}</span>
              <span>{ph === 'running' ? t('challenges.endsIn', { time: remainingText(c.ends_at, i18n.language) })
                : ph === 'upcoming' ? t('challenges.startsIn', { time: remainingText(c.starts_at, i18n.language) }) : t('challenges.ended')}</span>
            </div>
          </div>
        </div>
        {ph !== 'upcoming' && (
          <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-panel-2"><div className="h-full rounded-full bg-accent-2" style={{ width: `${pct}%` }} /></div>
        )}
        {c.metric === 'minutes' && <p className="mt-3 text-xs text-muted">{t('challenges.minutesHint')}</p>}

        {board.my_status === 'invited' && ph !== 'ended' && (
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl bg-accent/10 p-3">
            <span className="flex-1 text-sm">{t('challenges.invitedBanner')}</span>
            <button className="btn btn-ghost py-1.5 text-sm" disabled={busy} onClick={() => act(() => answerChallenge(id, false), () => navigate('/challenges'))}>{t('challenges.decline')}</button>
            <button className="btn btn-primary py-1.5 text-sm" disabled={busy} onClick={() => act(() => answerChallenge(id, true))}>{t('challenges.join')}</button>
          </div>
        )}

        {ph === 'ended' && c.finalized_at && (
          <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl bg-amber-400/10 p-3 text-sm">
            <Crown size={18} className="text-amber-300" />
            <span className="flex-1">
              {winners.length === 0 ? t('challenges.noWinner')
                : winners.length === 1 ? t('challenges.winner', { name: winners[0].display_name ?? winners[0].username })
                  : t('challenges.tie', { names: winners.map((w) => w.display_name ?? w.username).join(', ') })}
              {iWon && ` ${t('challenges.youWon')}`}
            </span>
            {iWon && (
              <button className="btn btn-ghost py-1.5 text-sm" disabled={busy || shared} onClick={share}>
                <Share2 size={14} />{shared ? t('challenges.shared') : t('challenges.share')}
              </button>
            )}
          </div>
        )}
      </div>

      <div className="mb-3 flex items-center gap-2">
        <h2 className="flex-1 font-semibold">{t('challenges.board')}</h2>
        {board.my_status === 'joined' && ph !== 'ended' && joined.length + pending.length < 20 && (
          <button className="btn btn-ghost py-1.5 text-sm" onClick={() => setInviting(true)}><UserPlus size={15} />{t('challenges.invite')}</button>
        )}
      </div>
      <Ranking rows={joined} metric={c.metric} meId={profile?.id} />

      {pending.length > 0 && (
        <div className="mt-5">
          <h3 className="mb-2 text-sm text-muted">{t('challenges.pending')}</h3>
          <div className="flex flex-wrap gap-2">
            {pending.map((m) => (
              <span key={m.id} className="flex items-center gap-1.5 rounded-full bg-panel py-1 pl-1 pr-3 text-sm">
                <Avatar profile={m} size="sm" className="!h-6 !w-6" /><bdi>{m.display_name ?? m.username}</bdi>
              </span>
            ))}
          </div>
        </div>
      )}

      {board.my_status === 'joined' && ph !== 'ended' && (
        <button className="mt-8 flex items-center gap-1.5 text-sm text-muted hover:text-red-300" disabled={busy}
          onClick={() => { if (confirm(t('challenges.leaveConfirm'))) act(() => leaveChallenge(id), () => navigate('/challenges')) }}>
          <LogOut size={14} />{t('challenges.leave')}
        </button>
      )}

      {inviting && (
        <InviteDialog id={id} exclude={board.members.map((m) => m.id)} room={20 - board.members.length}
          onClose={() => setInviting(false)} onDone={() => { setInviting(false); load() }} />
      )}
    </div>
  )
}

function InviteDialog({ id, exclude, room, onClose, onDone }: { id: string; exclude: string[]; room: number; onClose: () => void; onDone: () => void }) {
  const { t } = useTranslation()
  const [sel, setSel] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <Modal title={t('challenges.invite')} onClose={onClose}>
      <FriendPicker selected={sel} onChange={setSel} exclude={exclude} max={room} />
      {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <button className="btn btn-ghost" onClick={onClose}>{t('common.cancel')}</button>
        <button className="btn btn-primary" disabled={!sel.length || busy} onClick={async () => {
          setBusy(true)
          try { await inviteToChallenge(id, sel); onDone() } catch (e) { setError(t(errorKey(e))); setBusy(false) }
        }}>{busy && <Loader2 size={15} className="animate-spin" />}{t('challenges.sendInvites')}</button>
      </div>
    </Modal>
  )
}

function CreateDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const { t } = useTranslation()
  const today = localDay()
  const maxDay = localDay(new Date(Date.now() + 365 * 86400_000))
  const [title, setTitle] = useState('')
  const [metric, setMetric] = useState<ChallengeMetric>('pages')
  const [span, setSpan] = useState<'week' | 'month' | 'custom'>('week')
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(localDay(new Date(Date.now() + 14 * 86400_000)))
  const [sel, setSel] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const range = useMemo((): [Date, Date] | null => {
    const now = new Date()
    if (span === 'week') return [now, new Date(now.getTime() + 7 * 86400_000)]
    if (span === 'month') { const e = new Date(now); e.setMonth(e.getMonth() + 1); return [now, e] }
    const s = from === today ? now : new Date(`${from}T00:00:00`)
    const e = new Date(`${to}T23:59:59`)
    if (!(e > s) || from < today || e.getTime() - s.getTime() > 366 * 86400_000) return null
    return [s, e]
  }, [span, from, to, today])

  const valid = title.trim().length > 0 && title.trim().length <= 80 && !!range

  async function submit() {
    if (!valid || !range) return
    setBusy(true)
    setError(null)
    try { onCreated(await createChallenge(title, metric, range[0], range[1], sel)) } catch (e) { setError(t(errorKey(e))); setBusy(false) }
  }

  return (
    <Modal title={t('challenges.new')} onClose={onClose} wide>
      <div className="flex flex-col gap-5">
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium">{t('challenges.form.title')}</span>
          <input className="input w-full" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('challenges.form.titlePh')} autoFocus />
        </label>
        <div>
          <span className="mb-1.5 block text-sm font-medium">{t('challenges.form.metric')}</span>
          <div className="flex flex-wrap gap-1.5">
            {CHALLENGE_METRICS.map((m) => (
              <button key={m} type="button" onClick={() => setMetric(m)}
                className={`rounded-full border px-3 py-1.5 text-sm transition ${metric === m ? 'border-accent bg-accent/15 text-text' : 'border-line text-muted hover:text-text'}`}>{t(`challenges.metric.${m}`)}</button>
            ))}
          </div>
          <p className="mt-1.5 text-xs text-muted">{t(`challenges.metricHint.${metric}`)}</p>
        </div>
        <div>
          <span className="mb-1.5 block text-sm font-medium">{t('challenges.form.duration')}</span>
          <div className="flex flex-wrap gap-1.5">
            {(['week', 'month', 'custom'] as const).map((x) => (
              <button key={x} type="button" onClick={() => setSpan(x)}
                className={`rounded-full border px-3 py-1.5 text-sm transition ${span === x ? 'border-accent bg-accent/15 text-text' : 'border-line text-muted hover:text-text'}`}>{t(`challenges.span.${x}`)}</button>
            ))}
          </div>
          {span === 'custom' && (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              <input type="date" className="input w-40" min={today} max={maxDay} value={from} onChange={(e) => setFrom(e.target.value)} />
              <span className="text-muted">–</span>
              <input type="date" className="input w-40" min={from} max={maxDay} value={to} onChange={(e) => setTo(e.target.value)} />
              {!range && <span className="text-xs text-red-300">{t('challenges.form.badRange')}</span>}
            </div>
          )}
        </div>
        <div>
          <span className="mb-1.5 block text-sm font-medium">{t('challenges.form.friends')}</span>
          <FriendPicker selected={sel} onChange={setSel} max={19} />
        </div>
        <p className="rounded-xl bg-panel-2/60 px-3 py-2 text-xs text-muted">{t('challenges.form.reward')}</p>
      </div>
      {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
      <div className="mt-6 flex justify-end gap-2">
        <button className="btn btn-ghost" onClick={onClose}>{t('common.cancel')}</button>
        <button className="btn btn-primary" disabled={!valid || busy} onClick={submit}>
          {busy && <Loader2 size={15} className="animate-spin" />}{t('challenges.create')}
        </button>
      </div>
    </Modal>
  )
}
