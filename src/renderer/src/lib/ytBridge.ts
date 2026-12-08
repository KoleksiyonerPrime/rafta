/**
 * YouTube gömülü oynatıcısını harici betik yüklemeden (CSP: script-src 'self') postMessage ile yönetir.
 * Oynatıcı resmi "widget" protokolünü kullanır: önce "listening" el sıkışması, sonra "command" mesajları.
 */
export interface YTInfo {
  currentTime?: number
  duration?: number
  playerState?: number
  volume?: number
  videoData?: { video_id?: string; title?: string; author?: string }
}

export type YTEvent =
  | { type: 'ready' }
  | { type: 'info'; info: YTInfo }
  | { type: 'state'; state: number }
  | { type: 'error'; code: number }

/** Mini panel, iframe'i her yüklendiğinde bu işareti gönderir */
export const REMOTE_LOADED = '__rafta_yt_loaded'

export const YT_STATE = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 } as const

export class YTBridge {
  private frame: HTMLIFrameElement | null = null
  /** Oynatıcı başka bir penceredeyse (tepsi mini paneli) mesajlar bu yoldan gider */
  private remote: ((msg: string) => void) | null = null
  private ready = false
  private pending: string[] = []
  private handshake: ReturnType<typeof setInterval> | undefined
  private readonly onMessage = (e: MessageEvent) => {
    if (!this.frame || e.source !== this.frame.contentWindow) return
    if (!/^https:\/\/www\.youtube(-nocookie)?\.com$/.test(e.origin)) return
    this.handle(e.data)
  }

  /** Mini paneldeki oynatıcıdan gelen ham mesaj */
  injectRemote(data: unknown): void {
    if (!this.remote) return
    // Paneldeki iframe (yeniden) yüklendi: el sıkışmayı baştan başlat
    if (data === REMOTE_LOADED) { this.ready = false; this.startHandshake(); return }
    this.handle(data)
  }

  private handle(raw: unknown) {
    let d: { event?: string; info?: unknown }
    try { d = typeof raw === 'string' ? JSON.parse(raw) : raw as typeof d } catch { return }
    if (!d || typeof d !== 'object') return
    switch (d.event) {
      case 'onReady':
        this.markReady(); this.emit({ type: 'ready' }); break
      case 'initialDelivery':
      case 'infoDelivery':
        this.markReady()
        if (d.info && typeof d.info === 'object') this.emit({ type: 'info', info: d.info as YTInfo })
        break
      case 'onStateChange':
        if (typeof d.info === 'number') this.emit({ type: 'state', state: d.info })
        break
      case 'onError':
        if (typeof d.info === 'number') this.emit({ type: 'error', code: d.info })
        break
    }
  }

  constructor(private readonly emit: (e: YTEvent) => void) {
    window.addEventListener('message', this.onMessage)
  }

  attach(frame: HTMLIFrameElement | null): void {
    if (frame === this.frame && !this.remote) return
    // Oynatıcı mini paneldeyken buradaki iframe'in kalkması bağlantıyı koparmasın
    if (!frame && this.remote) return
    clearInterval(this.handshake)
    this.frame = frame
    this.remote = null
    this.ready = false
    if (!frame) return
    frame.addEventListener('load', () => this.startHandshake())
    this.startHandshake()
  }

  /** Oynatıcıyı başka penceredeki bir iframe'e bağla (send: o iframe'e mesaj iletir) */
  attachRemote(send: ((msg: string) => void) | null): void {
    clearInterval(this.handshake)
    this.frame = null
    this.remote = send
    this.ready = false
    if (send) this.startHandshake()
  }

  private startHandshake(): void {
    clearInterval(this.handshake)
    let n = 0
    this.handshake = setInterval(() => {
      if (this.ready || ++n > 40 || (!this.frame && !this.remote)) { clearInterval(this.handshake); return }
      this.post(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }))
    }, 250)
  }

  get isAttached(): boolean { return !!this.frame || !!this.remote }

  command(func: string, args: unknown[] = []): void {
    const msg = JSON.stringify({ event: 'command', func, args, id: 1, channel: 'widget' })
    if (this.ready) this.post(msg)
    else this.pending.push(msg)
  }

  load(id: string, start = 0, autoplay = true): void {
    this.command(autoplay ? 'loadVideoById' : 'cueVideoById', [{ videoId: id, startSeconds: Math.max(0, start) }])
  }

  destroy(): void {
    clearInterval(this.handshake)
    window.removeEventListener('message', this.onMessage)
    this.frame = null
    this.remote = null
  }

  private markReady() {
    if (this.ready) return
    this.ready = true
    clearInterval(this.handshake)
    // Olayları dinlemeye başla, bekleyen komutları gönder
    this.post(JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onStateChange'], id: 1, channel: 'widget' }))
    this.post(JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onError'], id: 1, channel: 'widget' }))
    const p = this.pending
    this.pending = []
    for (const m of p) this.post(m)
  }

  private post(msg: string) {
    if (this.remote) { this.remote(msg); return }
    this.frame?.contentWindow?.postMessage(msg, 'https://www.youtube-nocookie.com')
  }
}

export const ytEmbedSrc = (id: string, start = 0, autoplay = true) =>
  `https://www.youtube-nocookie.com/embed/${id}?enablejsapi=1&playsinline=1&rel=0&fs=0&autoplay=${autoplay ? 1 : 0}&start=${Math.floor(Math.max(0, start))}`
