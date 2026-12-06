import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Ear, Headphones, Keyboard, Mic, Music2, Volume2, VolumeX } from 'lucide-react'
import Avatar from '../Avatar'
import { keyLabel, setAudioPrefs, setPeerMuted, setPeerVolume, useAudioPrefs } from '../../lib/audioPrefs'
import { applySink, listAudioDevices, MicPipeline } from '../../lib/micPipeline'
import type { MiniProfile } from '../../lib/feed'
import { useCall } from './CallProvider'

function Toggle({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} onClick={onClick}
      className={`relative h-5 w-9 shrink-0 rounded-full transition ${on ? 'bg-accent' : 'bg-line'}`}>
      <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${on ? 'left-[1.125rem]' : 'left-0.5'}`} />
    </button>
  )
}

function Row({ icon, title, hint, children }: { icon?: React.ReactNode; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 py-2">
      {icon && <span className="text-muted">{icon}</span>}
      <div className="min-w-0 flex-1">
        <div className="text-sm">{title}</div>
        {hint && <div className="text-xs text-muted">{hint}</div>}
      </div>
      {children}
    </div>
  )
}

/** Canlı mikrofon düzeyi; eşik çizgisi hassasiyeti gösterir */
function Meter({ get, threshold }: { get: () => number; threshold: number }) {
  const bar = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let raf = 0
    const loop = () => {
      const v = get()
      if (bar.current) {
        bar.current.style.width = `${v}%`
        bar.current.style.background = threshold > 0 && v < threshold ? 'var(--color-muted)' : 'var(--color-accent)'
      }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [get, threshold])
  return (
    <div className="relative h-2 overflow-hidden rounded-full bg-line/70">
      <div ref={bar} className="h-full rounded-full transition-[width] duration-75" style={{ width: 0 }} />
      {threshold > 0 && <div className="absolute inset-y-0 w-0.5 bg-amber-300" style={{ left: `${threshold}%` }} />}
    </div>
  )
}

/** Hoparlörü dene: kısa bir ses */
function testTone(outputId: string) {
  const ctx = new AudioContext()
  const withSink = ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> }
  const go = () => {
    const now = ctx.currentTime
    for (const [i, f] of [523, 659, 784].entries()) {
      const o = ctx.createOscillator(); const g = ctx.createGain()
      o.frequency.value = f
      g.gain.setValueAtTime(0, now + i * 0.16)
      g.gain.linearRampToValueAtTime(0.12, now + i * 0.16 + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.16 + 0.3)
      o.connect(g).connect(ctx.destination); o.start(now + i * 0.16); o.stop(now + i * 0.16 + 0.32)
    }
    setTimeout(() => ctx.close().catch(() => {}), 1200)
  }
  if (outputId && withSink.setSinkId) withSink.setSinkId(outputId).then(go, go)
  else go()
}

/** Ses ayarları: aygıtlar, hassasiyet, gürültü, bas-konuş, müzik kısma ve (aramada) kişi başı ses */
export default function AudioSettings({ people }: { people?: MiniProfile[] }) {
  const { t } = useTranslation()
  const p = useAudioPrefs()
  const call = useCall()
  const inCall = !!call.call
  const [devices, setDevices] = useState<{ inputs: MediaDeviceInfo[]; outputs: MediaDeviceInfo[] }>({ inputs: [], outputs: [] })
  const [test, setTest] = useState<MicPipeline | null>(null)
  const [hearMe, setHearMe] = useState(false)
  const [recording, setRecording] = useState(false)
  const monitor = useRef<HTMLAudioElement | null>(null)

  const refresh = () => listAudioDevices().then(setDevices).catch(() => {})
  useEffect(() => {
    refresh()
    navigator.mediaDevices.addEventListener('devicechange', refresh)
    return () => navigator.mediaDevices.removeEventListener('devicechange', refresh)
  }, [])
  const needsPermission = devices.inputs.length > 0 && devices.inputs.every((d) => !d.label)

  // Arama dışında mikrofon testi
  async function startTest() {
    const pipe = new MicPipeline()
    try { await pipe.useInput(p); pipe.apply(p); setTest(pipe); refresh() } catch { pipe.close() }
  }
  useEffect(() => () => { test?.close() }, [test])
  useEffect(() => { test?.apply(p) }, [test, p])
  useEffect(() => { if (test) test.useInput(p).catch(() => {}) }, [p.inputId, p.noiseSuppression, p.echoCancellation, p.autoGain]) // eslint-disable-line react-hooks/exhaustive-deps
  // "Kendimi duy": işlenmiş sesi hoparlöre ver
  useEffect(() => {
    if (!test || !hearMe) return
    const el = document.createElement('audio')
    el.autoplay = true
    el.srcObject = test.output
    applySink(el, p.outputId)
    el.play().catch(() => {})
    monitor.current = el
    return () => { el.pause(); el.srcObject = null; monitor.current = null }
  }, [test, hearMe, p.outputId])
  const stopTest = () => { test?.close(); setTest(null); setHearMe(false) }

  // Bas-konuş tuşunu kaydet
  useEffect(() => {
    if (!recording) return
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault(); e.stopPropagation()
      if (e.code !== 'Escape') setAudioPrefs({ pttKey: e.code })
      setRecording(false)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [recording])

  const level = inCall ? call.micLevel : test ? () => test.getLevel() : null
  const sel = 'w-48 min-w-0 truncate rounded-lg border border-line bg-panel-2 px-2 py-1.5 text-xs outline-none focus:border-accent'
  const others = people ?? []

  return (
    <div className="flex flex-col text-sm">
      {/* Aygıtlar */}
      <Row icon={<Mic size={15} />} title={t('audio.input')}>
        <select className={sel} value={p.inputId} onChange={(e) => setAudioPrefs({ inputId: e.target.value })}>
          <option value="">{t('audio.default')}</option>
          {devices.inputs.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || t('audio.micN', { n: i + 1 })}</option>)}
        </select>
      </Row>
      <Row icon={<Headphones size={15} />} title={t('audio.output')} hint={t('audio.outputHint')}>
        <div className="flex items-center gap-1.5">
          <button className="rounded-lg px-2 py-1 text-xs text-accent hover:bg-accent/10" onClick={() => testTone(p.outputId)}>{t('audio.testSound')}</button>
          <select className={sel} value={p.outputId} onChange={(e) => setAudioPrefs({ outputId: e.target.value })}>
            <option value="">{t('audio.default')}</option>
            {devices.outputs.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || t('audio.speakerN', { n: i + 1 })}</option>)}
          </select>
        </div>
      </Row>
      {needsPermission && !test && !inCall && <p className="pb-1 text-xs text-muted">{t('audio.labelsHint')}</p>}

      {/* Hassasiyet + ölçer */}
      <div className="mt-2 rounded-xl border border-line/60 bg-panel-2/40 p-3">
        <div className="mb-2 flex items-center gap-2">
          <span className="text-sm">{t('audio.sensitivity')}</span>
          <span className="text-xs text-muted">{p.gate === 0 ? t('audio.gateOff') : `${p.gate}`}</span>
          {!inCall && (
            test ? (
              <div className="ml-auto flex items-center gap-2">
                <button onClick={() => setHearMe((h) => !h)}
                  className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-xs ${hearMe ? 'bg-accent/15 text-accent' : 'text-muted hover:text-text'}`}>
                  <Ear size={12} />{t('audio.hearMe')}
                </button>
                <button onClick={stopTest} className="rounded-full px-2.5 py-1 text-xs text-muted hover:text-text">{t('audio.stopTest')}</button>
              </div>
            ) : <button onClick={startTest} className="ml-auto rounded-full bg-accent/15 px-2.5 py-1 text-xs font-medium text-accent">{t('audio.testMic')}</button>
          )}
        </div>
        {level ? <Meter get={level} threshold={p.ptt ? 0 : p.gate} /> : <div className="h-2 rounded-full bg-line/40" />}
        <input type="range" min={0} max={90} value={p.gate} disabled={p.ptt}
          onChange={(e) => setAudioPrefs({ gate: Number(e.target.value) })} className="range mt-3 w-full disabled:opacity-40" aria-label={t('audio.sensitivity')} />
        <p className="mt-1.5 text-xs text-muted">{p.ptt ? t('audio.gatePtt') : t('audio.sensitivityHint')}</p>
        {hearMe && <p className="mt-1 text-xs text-amber-200">{t('audio.hearMeHint')}</p>}
      </div>

      {/* İşleme */}
      <div className="mt-2">
        <Row title={t('audio.noiseSuppression')} hint={t('audio.noiseSuppressionHint')}>
          <Toggle label={t('audio.noiseSuppression')} on={p.noiseSuppression} onClick={() => setAudioPrefs({ noiseSuppression: !p.noiseSuppression })} />
        </Row>
        <Row title={t('audio.echoCancellation')} hint={t('audio.echoCancellationHint')}>
          <Toggle label={t('audio.echoCancellation')} on={p.echoCancellation} onClick={() => setAudioPrefs({ echoCancellation: !p.echoCancellation })} />
        </Row>
        <Row title={t('audio.autoGain')} hint={t('audio.autoGainHint')}>
          <Toggle label={t('audio.autoGain')} on={p.autoGain} onClick={() => setAudioPrefs({ autoGain: !p.autoGain })} />
        </Row>
      </div>

      {/* Bas-konuş */}
      <div className="mt-1 border-t border-line/50 pt-1">
        <Row icon={<Keyboard size={15} />} title={t('audio.ptt')} hint={t('audio.pttHint')}>
          <Toggle label={t('audio.ptt')} on={p.ptt} onClick={() => setAudioPrefs({ ptt: !p.ptt })} />
        </Row>
        {p.ptt && (
          <div className="flex items-center gap-2 pb-2 pl-7 text-xs text-muted">
            {t('audio.pttKey')}
            <button onClick={() => setRecording(true)}
              className={`rounded-lg border px-2.5 py-1 font-mono text-xs ${recording ? 'border-accent text-accent' : 'border-line text-text hover:border-accent'}`}>
              {recording ? t('audio.pressKey') : keyLabel(p.pttKey)}
            </button>
          </div>
        )}
      </div>

      {/* Müzik kısma */}
      <div className="border-t border-line/50 pt-1">
        <Row icon={<Music2 size={15} />} title={t('audio.duck')} hint={t('audio.duckHint')}>
          <Toggle label={t('audio.duck')} on={p.duck} onClick={() => setAudioPrefs({ duck: !p.duck })} />
        </Row>
        {p.duck && (
          <div className="flex items-center gap-3 pb-2 pl-7 text-xs text-muted">
            <span className="shrink-0">{t('audio.duckLevel')}</span>
            <input type="range" min={0} max={90} step={5} value={p.duckLevel} onChange={(e) => setAudioPrefs({ duckLevel: Number(e.target.value) })} className="range flex-1" aria-label={t('audio.duckLevel')} />
            <span className="w-9 text-right tabular-nums">%{p.duckLevel}</span>
          </div>
        )}
      </div>

      {/* Kişi başı ses */}
      {others.length > 0 && (
        <div className="border-t border-line/50 pt-2">
          <div className="mb-1 text-xs font-semibold uppercase tracking-[0.12em] text-muted">{t('audio.people')}</div>
          {others.map((u) => {
            const vol = p.peerVolume[u.id] ?? 100
            const off = !!p.peerMuted[u.id]
            return (
              <div key={u.id} className="flex items-center gap-2.5 py-1.5">
                <Avatar profile={u} size="sm" className="!h-7 !w-7" />
                <span className="w-24 truncate text-xs"><bdi>{u.display_name}</bdi></span>
                <input type="range" min={0} max={100} value={off ? 0 : vol} disabled={off}
                  onChange={(e) => setPeerVolume(u.id, Number(e.target.value))} className="range flex-1 disabled:opacity-40" aria-label={u.display_name ?? u.username} />
                <span className="w-9 text-right text-xs tabular-nums text-muted">{off ? '—' : `%${vol}`}</span>
                <button onClick={() => setPeerMuted(u.id, !off)} title={off ? t('audio.unmutePerson') : t('audio.mutePerson')}
                  className={`grid h-7 w-7 place-items-center rounded-full ${off ? 'bg-red-500/15 text-red-300' : 'text-muted hover:bg-panel-2 hover:text-text'}`}>
                  {off ? <VolumeX size={14} /> : <Volume2 size={14} />}
                </button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
