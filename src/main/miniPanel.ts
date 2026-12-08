import { app, BrowserWindow, screen } from 'electron'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'

/**
 * Tepsi mini paneli: uygulama küçültülünce ya da tepsiye gidince müzik ve sesli arama
 * için ekranın köşesinde duran, her zaman üstte, odak çalmayan küçük pencere.
 * İçerik ana arayüzün aynı paketinden (#/mini) gelir; veriyi ana pencere gönderir.
 */
export const MINI_WIDTH = 372

export interface MiniPanelOptions {
  preload: string
  load: (w: BrowserWindow, hash: string) => void
}

export function createMiniPanel(opts: MiniPanelOptions) {
  let win: BrowserWindow | null = null
  let height = 120
  const store = join(app.getPath('userData'), 'mini-panel.json')

  const savedPos = (): { x: number; y: number } | null => {
    try {
      if (!existsSync(store)) return null
      const p = JSON.parse(readFileSync(store, 'utf8'))
      if (typeof p.x !== 'number' || typeof p.y !== 'number') return null
      // Ekran değişmiş olabilir: görünür bir ekranın içinde değilse varsayılana dön
      const d = screen.getDisplayMatching({ x: p.x, y: p.y, width: MINI_WIDTH, height: 80 })
      const a = d.workArea
      if (p.x < a.x - 40 || p.y < a.y - 40 || p.x > a.x + a.width - 60 || p.y > a.y + a.height - 40) return null
      return { x: Math.round(p.x), y: Math.round(p.y) }
    } catch { return null }
  }

  // Sağ alt köşe, görev çubuğunun üstü
  const defaultPos = (h: number) => {
    const a = screen.getPrimaryDisplay().workArea
    return { x: a.x + a.width - MINI_WIDTH - 16, y: a.y + a.height - h - 16 }
  }

  const ensure = (): BrowserWindow => {
    if (win && !win.isDestroyed()) return win
    const pos = savedPos() ?? defaultPos(height)
    win = new BrowserWindow({
      width: MINI_WIDTH, height, x: pos.x, y: pos.y, show: false, frame: false, transparent: true,
      resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
      skipTaskbar: true, focusable: false, alwaysOnTop: true, hasShadow: false,
      backgroundColor: '#00000000', title: 'Rafta',
      webPreferences: {
        preload: opts.preload, contextIsolation: true, sandbox: true,
        backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required'
      }
    })
    win.setAlwaysOnTop(true, 'screen-saver')
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (e) => e.preventDefault())
    win.on('moved', () => {
      if (!win) return
      const [x, y] = win.getPosition()
      try { writeFileSync(store, JSON.stringify({ x, y })) } catch { /* yok say */ }
    })
    win.on('closed', () => { win = null })
    opts.load(win, 'mini')
    return win
  }

  return {
    /** Panel penceresinin webContents'i (gelen mesajın kaynağını doğrulamak için) */
    isSender: (id: number) => !!win && !win.isDestroyed() && win.webContents.id === id,
    send: (channel: string, ...args: unknown[]) => {
      if (win && !win.isDestroyed()) win.webContents.send(channel, ...args)
    },
    /** Önceden yükle: ilk açılışta beklemesin */
    prepare: () => { ensure() },
    show: () => {
      const w = ensure()
      if (!w.isVisible()) w.showInactive()
    },
    hide: () => { if (win && !win.isDestroyed() && win.isVisible()) win.hide() },
    get visible() { return !!win && !win.isDestroyed() && win.isVisible() },
    /** İçerik yüksekliği değişince pencereyi alttan sabit kalacak şekilde boyutla */
    setHeight: (h: number) => {
      const nh = Math.max(60, Math.min(640, Math.round(h)))
      if (nh === height) return
      const old = height
      height = nh
      if (!win || win.isDestroyed()) return
      const [x, y] = win.getPosition()
      const a = screen.getDisplayMatching({ x, y, width: MINI_WIDTH, height: old }).workArea
      // Ekranın alt yarısındaysa alt kenar yerinde kalsın, üstteyse üst kenar
      const bottomAnchored = y + old / 2 > a.y + a.height / 2
      const ny = Math.max(a.y, Math.min(bottomAnchored ? y + old - nh : y, a.y + a.height - nh))
      win.setBounds({ x, y: ny, width: MINI_WIDTH, height: nh })
    },
    destroy: () => { if (win && !win.isDestroyed()) win.destroy(); win = null }
  }
}
