/**
 * Discord "Oynuyor" durumu (Rich Presence), Discord masaüstü uygulamasının yerel
 * IPC kanalı üzerinden. Ek kütüphane yok: protokol basit (8 baytlık başlık + JSON).
 *   başlık: opcode (int32 LE) + uzunluk (int32 LE)
 *   opcode 0 = el sıkışma, 1 = komut, 2 = kapat, 3 = ping, 4 = pong
 * Discord açık değilse sessizce vazgeçer, sonraki güncellemede yeniden dener.
 */
import { connect, type Socket } from 'node:net'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

export interface PresenceActivity {
  details: string // "Dune okuyor"
  state?: string // "Frank Herbert · s. 120 / 600"
  largeImage?: string // https kapak adresi
  largeText?: string
  smallText?: string
  startedAt?: number // ms
}

const OP_HANDSHAKE = 0
const OP_FRAME = 1
const OP_CLOSE = 2
const OP_PING = 3
const OP_PONG = 4

function pipePath(i: number): string {
  if (process.platform === 'win32') return `\\\\?\\pipe\\discord-ipc-${i}`
  const dir = process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || process.env.TMP || process.env.TEMP || '/tmp'
  return join(dir.replace(/\/$/, ''), `discord-ipc-${i}`)
}

function encode(op: number, data: unknown): Buffer {
  const json = Buffer.from(JSON.stringify(data), 'utf8')
  const head = Buffer.alloc(8)
  head.writeInt32LE(op, 0)
  head.writeInt32LE(json.length, 4)
  return Buffer.concat([head, json])
}

const clip = (s: string | undefined, n = 128) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s)

export class DiscordPresence {
  private sock: Socket | null = null
  private ready = false
  private connecting: Promise<boolean> | null = null
  private buf = Buffer.alloc(0)
  private last: PresenceActivity | null = null

  constructor(private clientId: string) {}

  get available(): boolean {
    return /^\d{15,25}$/.test(this.clientId)
  }

  /** Durumu ayarla (null = temizle). Discord kapalıysa false döner. */
  async set(activity: PresenceActivity | null): Promise<boolean> {
    if (!this.available) return false
    this.last = activity
    if (!(await this.ensure())) return false
    this.send(activity)
    return true
  }

  /** Bağlantıyı tamamen kapat (ayar kapatılınca, uygulamadan çıkarken) */
  close(): void {
    this.last = null
    if (this.sock) {
      try { this.send(null) } catch { /* yok say */ }
      try { this.sock.write(encode(OP_CLOSE, {})) } catch { /* yok say */ }
      this.sock.destroy()
    }
    this.reset()
  }

  private reset(): void {
    this.sock = null
    this.ready = false
    this.buf = Buffer.alloc(0)
  }

  private send(a: PresenceActivity | null): void {
    if (!this.sock || !this.ready) return
    const activity = a && {
      details: clip(a.details),
      state: clip(a.state),
      timestamps: a.startedAt ? { start: Math.floor(a.startedAt / 1000) } : undefined,
      assets: {
        large_image: a.largeImage && /^https:\/\//.test(a.largeImage) && a.largeImage.length <= 256 ? a.largeImage : 'rafta',
        large_text: clip(a.largeText),
        small_image: a.largeImage ? 'rafta' : undefined,
        small_text: clip(a.smallText)
      },
      instance: false
    }
    this.sock.write(encode(OP_FRAME, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity }, nonce: randomUUID() }))
  }

  private ensure(): Promise<boolean> {
    if (this.ready && this.sock) return Promise.resolve(true)
    if (!this.connecting) {
      this.connecting = this.tryConnect().finally(() => { this.connecting = null })
    }
    return this.connecting
  }

  private async tryConnect(): Promise<boolean> {
    for (let i = 0; i < 10; i++) {
      const ok = await this.connectTo(pipePath(i))
      if (ok) return true
    }
    return false
  }

  private connectTo(path: string): Promise<boolean> {
    return new Promise((resolve) => {
      const sock = connect(path)
      let settled = false
      const done = (ok: boolean) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        if (!ok) sock.destroy()
        resolve(ok)
      }
      const timer = setTimeout(() => done(false), 3000)
      sock.once('error', () => done(false))
      sock.once('connect', () => {
        this.sock = sock
        this.buf = Buffer.alloc(0)
        sock.write(encode(OP_HANDSHAKE, { v: 1, client_id: this.clientId }))
      })
      sock.on('data', (chunk: Buffer) => {
        this.buf = Buffer.concat([this.buf, chunk])
        while (this.buf.length >= 8) {
          const op = this.buf.readInt32LE(0)
          const len = this.buf.readInt32LE(4)
          if (this.buf.length < 8 + len) break
          let msg: { cmd?: string; evt?: string } = {}
          try { msg = JSON.parse(this.buf.subarray(8, 8 + len).toString('utf8')) } catch { /* yok say */ }
          this.buf = this.buf.subarray(8 + len)
          if (op === OP_PING) sock.write(encode(OP_PONG, msg))
          else if (op === OP_CLOSE) { sock.destroy(); done(false) }
          else if (op === OP_FRAME && msg.cmd === 'DISPATCH' && msg.evt === 'READY') {
            this.ready = true
            done(true)
          }
        }
      })
      sock.on('close', () => {
        if (this.sock === sock) this.reset()
        done(false)
      })
    })
  }
}
