import { analyserLevel, micConstraints, type AudioPrefs } from './audioPrefs'

/**
 * Mikrofon → (düzey ölçer) → kapı (hassasiyet / bas-konuş / sessiz) → giden ses izi
 *
 * Giden iz hep aynı kalır; mikrofon ya da gürültü ayarı değişince yalnızca kaynak değişir,
 * böylece aramadaki bağlantıların yeniden kurulması gerekmez.
 */
export class MicPipeline {
  readonly ctx: AudioContext
  readonly output: MediaStream
  private raw: MediaStream | null = null
  private source: MediaStreamAudioSourceNode | null = null
  private readonly analyser: AnalyserNode
  private readonly gain: GainNode
  private readonly buf = new Uint8Array(512)
  private timer: ReturnType<typeof setInterval> | null = null
  private lastLoud = 0
  private open = true
  private level = 0

  gate = 0
  ptt = false
  pttDown = false
  muted = false

  constructor() {
    this.ctx = new AudioContext()
    this.analyser = this.ctx.createAnalyser()
    this.analyser.fftSize = 512
    this.analyser.smoothingTimeConstant = 0.3
    this.gain = this.ctx.createGain()
    const dest = this.ctx.createMediaStreamDestination()
    this.gain.connect(dest)
    this.output = dest.stream
    this.timer = setInterval(() => this.tick(), 25)
  }

  /** Mikrofonu (yeniden) aç; aygıt bulunamazsa varsayılana döner */
  async useInput(p: AudioPrefs): Promise<void> {
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: micConstraints(p), video: false })
    } catch (e) {
      if (!p.inputId) throw e
      stream = await navigator.mediaDevices.getUserMedia({ audio: micConstraints({ ...p, inputId: '' }), video: false })
    }
    const old = this.raw
    this.source?.disconnect()
    this.raw = stream
    this.source = this.ctx.createMediaStreamSource(stream)
    this.source.connect(this.analyser)
    this.source.connect(this.gain)
    for (const tr of old?.getTracks() ?? []) tr.stop()
    if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => {})
  }

  apply(p: Pick<AudioPrefs, 'gate' | 'ptt'>): void {
    this.gate = p.gate
    this.ptt = p.ptt
  }

  /** Anlık mikrofon düzeyi (0-100) */
  getLevel(): number { return this.level }
  /** Şu an ses gidiyor mu (kapı açık) */
  isOpen(): boolean { return this.open }
  get deviceLabel(): string { return this.raw?.getAudioTracks()[0]?.label ?? '' }

  private tick(): void {
    this.level = analyserLevel(this.analyser, this.buf)
    const now = performance.now()
    if (this.level >= this.gate) this.lastLoud = now
    let open: boolean
    if (this.muted) open = false
    else if (this.ptt) open = this.pttDown
    else if (this.gate <= 0) open = true
    // Hece aralarında kesilmesin diye 300 ms açık tut
    else open = now - this.lastLoud < 300
    if (open !== this.open) {
      this.open = open
      this.gain.gain.setTargetAtTime(open ? 1 : 0, this.ctx.currentTime, open ? 0.01 : 0.04)
    }
  }

  close(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    this.source?.disconnect()
    for (const tr of this.raw?.getTracks() ?? []) tr.stop()
    for (const tr of this.output.getTracks()) tr.stop()
    this.raw = null
    this.ctx.close().catch(() => {})
  }
}

/** Kayıtlı aygıtlar; izin yoksa etiketler boş gelir */
export async function listAudioDevices(): Promise<{ inputs: MediaDeviceInfo[]; outputs: MediaDeviceInfo[] }> {
  const all = await navigator.mediaDevices.enumerateDevices()
  const real = (d: MediaDeviceInfo) => d.deviceId !== 'default' && d.deviceId !== 'communications'
  return {
    inputs: all.filter((d) => d.kind === 'audioinput' && real(d)),
    outputs: all.filter((d) => d.kind === 'audiooutput' && real(d))
  }
}

/** Bir ses öğesinin çıkış aygıtını değiştir (desteklenmiyorsa sessizce geç) */
export function applySink(el: HTMLMediaElement, outputId: string): void {
  const m = el as HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> }
  m.setSinkId?.(outputId || '').catch(() => {})
}
