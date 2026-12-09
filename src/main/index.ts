import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, session, shell, Tray } from 'electron'
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { autoUpdater } from 'electron-updater'
import { DiscordPresence, type PresenceActivity } from './discord'
import { createToaster, type Toast } from './toast'
import { createMiniPanel } from './miniPanel'

const PROTOCOL = 'rafta' // Google girişi ve e-posta linkleri buraya döner
const APP_NAME = 'Rafta'

let win: BrowserWindow | null = null
let tray: Tray | null = null
let quitting = false
let pendingAuthUrl: string | null = null
let trayHintShown = false
let toaster: ReturnType<typeof createToaster> | null = null
let mini: ReturnType<typeof createMiniPanel> | null = null

// Güncellemeden sonra kendiliğinden yeniden açılırken pencere öne fırlamasın (oyun oynarken bozmasın):
// kurulumdan önce pencerenin durumu yazılır, yeni sürüm açılınca ona göre gösterilir.
type StartMode = 'hidden' | 'inactive'
const startModeFile = () => join(app.getPath('userData'), 'start-mode')
function takeStartMode(): StartMode | null {
  try {
    if (!existsSync(startModeFile())) return null
    const m = readFileSync(startModeFile(), 'utf8').trim()
    unlinkSync(startModeFile())
    return m === 'hidden' || m === 'inactive' ? m : null
  } catch { return null }
}

// ----- Tek örnek: ikinci kez açılırsa mevcut pencere öne gelir -----
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', (_e, argv) => {
    const url = argv.find((a) => a.startsWith(`${PROTOCOL}://`))
    if (url) handleAuthUrl(url)
    showWindow()
  })
}

// ----- rafta:// protokolünü Windows'a kaydet -----
if (process.defaultApp && process.argv.length >= 2) {
  app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [resolve(process.argv[1])])
} else {
  app.setAsDefaultProtocolClient(PROTOCOL)
}
// Uygulama kapalıyken linke tıklandıysa ilk argümanda gelir
pendingAuthUrl = process.argv.find((a) => a.startsWith(`${PROTOCOL}://`)) ?? null
app.on('open-url', (e, url) => { e.preventDefault(); handleAuthUrl(url) }) // macOS (ileride)

function handleAuthUrl(url: string): void {
  if (win && !win.webContents.isLoading()) {
    win.webContents.send('auth:callback', url)
  } else {
    pendingAuthUrl = url
  }
}

function asset(name: string): string {
  return join(app.getAppPath(), 'resources', name)
}

function showWindow(): void {
  if (!win) return createWindow()
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    show: false,
    title: APP_NAME,
    icon: asset('icon.png'),
    backgroundColor: '#0b0d12',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      // Tepsideyken de sohbet bağlantısı canlı kalsın
      backgroundThrottling: false
    }
  })

  const mode = takeStartMode()
  win.once('ready-to-show', () => {
    if (mode === 'hidden') return // tepside kalsın
    if (mode === 'inactive') win?.showInactive() // görünür ama odağı almadan
    else win?.show()
  })
  watchForBlankScreen(win)

  // Kapat düğmesi: uygulamayı kapatma, sistem tepsisine küçült
  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault()
      win?.hide()
      if (!trayHintShown && tray && process.platform === 'win32') {
        trayHintShown = true
        tray.displayBalloon({
          title: APP_NAME,
          content: 'Uygulama sistem tepsisinde çalışmaya devam ediyor. Kapatmak için tepsi simgesine sağ tıklayın.',
          iconType: 'info'
        })
      }
    }
  })
  win.on('closed', () => { win = null })

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url)
    return { action: 'deny' }
  })

  // Küçültülünce / tepsiye gidince müzik ve arama mini panele geçer
  for (const ev of ['minimize', 'hide'] as const) win.on(ev as 'minimize', () => syncMini())
  for (const ev of ['restore', 'show'] as const) win.on(ev as 'restore', () => { miniDismissed = false; syncMini() })

  loadRenderer(win)
}

function loadRenderer(w: BrowserWindow, hash?: string): void {
  if (process.env['ELECTRON_RENDERER_URL']) {
    w.loadURL(process.env['ELECTRON_RENDERER_URL'] + (hash ? `#/${hash}` : ''))
  } else {
    w.loadFile(join(__dirname, '../renderer/index.html'), hash ? { hash: `/${hash}` } : undefined)
  }
}

// ----- Tepsi mini paneli (müzik + sesli arama) -----
let miniState: { music?: unknown; call?: unknown; reading?: unknown } | null = null
let miniActive = false     // oynatıcı şu an panelde
let miniDismissed = false  // kullanıcı paneli kapattı: pencere yeniden açılana kadar çıkmasın

function syncMini(): void {
  if (!mini || !win || win.isDestroyed()) return
  const away = !win.isVisible() || win.isMinimized()
  const should = away && !miniDismissed && !!(miniState && (miniState.music || miniState.call || miniState.reading))
  if (should && !miniActive) {
    miniActive = true
    mini.send('mini:state', miniState)
    mini.show()
    win.webContents.send('mini:mode', true)
  } else if (!should && miniActive) {
    miniActive = false
    mini.send('mini:state', null) // paneldeki oynatıcılar kalksın (gizli pencerede çalmasın)
    mini.hide()
    win.webContents.send('mini:mode', false)
  }
}

const fromMain = (e: Electron.IpcMainEvent) => !!win && !win.isDestroyed() && e.sender.id === win.webContents.id
const fromMini = (e: Electron.IpcMainEvent) => !!mini && mini.isSender(e.sender.id)
const MINI_CMDS = new Set(['toggle', 'next', 'prev', 'mute', 'leave'])

ipcMain.on('mini:state', (e, s: unknown) => {
  if (!fromMain(e)) return
  miniState = s && typeof s === 'object' ? (s as typeof miniState) : null
  if (miniActive) mini?.send('mini:state', miniState)
  syncMini()
  setTrayReading(parseReading(miniState?.reading))
})
ipcMain.on('mini:hello', (e) => { if (fromMini(e)) mini?.send('mini:state', miniState) })
ipcMain.on('mini:size', (e, h: unknown) => { if (fromMini(e) && typeof h === 'number' && Number.isFinite(h)) mini?.setHeight(h) })
ipcMain.on('mini:cmd', (e, type: unknown) => {
  if (!fromMini(e) || typeof type !== 'string') return
  if (type === 'open') return showWindow()
  if (type === 'readstop') { showWindow(); win?.webContents.send('mini:cmd', 'readstop'); return }
  if (type === 'close') {
    miniDismissed = true
    win?.webContents.send('mini:cmd', 'close')
    return syncMini()
  }
  if (MINI_CMDS.has(type)) win?.webContents.send('mini:cmd', type)
})
// YouTube oynatıcı mesajları: ana arayüz <-> paneldeki iframe
ipcMain.on('mini:yt-out', (e, msg: unknown) => {
  if (fromMain(e) && miniActive && typeof msg === 'string' && msg.length <= 8192) mini?.send('mini:yt-out', msg)
})
ipcMain.on('mini:yt-in', (e, data: unknown) => {
  if (fromMini(e) && miniActive && typeof data === 'string' && data.length <= 65536) win?.webContents.send('mini:yt-in', data)
})

// ----- Son güvenlik ağı: arayüz çökerse veya boş kalırsa kullanıcıya açıkça söyle -----
function watchForBlankScreen(w: BrowserWindow): void {
  let lastError = ''
  w.webContents.on('console-message', (event) => {
    if (event.level === 'error') lastError = event.message.slice(0, 500)
  })
  const report = (reason: string) => {
    if (!w.isDestroyed() && !w.isVisible()) w.show()
    const choice = dialog.showMessageBoxSync(w, {
      type: 'error',
      title: APP_NAME,
      message: 'Rafta açılamadı / Rafta could not start',
      detail: `${reason}${lastError ? `\n\n${lastError}` : ''}`,
      buttons: ['Yeniden dene / Retry', 'Kapat / Quit'],
      defaultId: 0
    })
    if (choice === 0) w.webContents.reload()
    else { quitting = true; app.quit() }
  }
  w.webContents.on('render-process-gone', (_e, d) => report(`Arayüz süreci kapandı: ${d.reason}`))
  w.webContents.on('did-fail-load', (_e, code, desc) => { if (code !== -3) report(`Sayfa yüklenemedi: ${desc} (${code})`) })
  w.webContents.on('did-finish-load', () => {
    setTimeout(async () => {
      if (w.isDestroyed()) return
      const empty = await w.webContents.executeJavaScript("!document.getElementById('root')?.childElementCount").catch(() => false)
      if (empty) report('Arayüz yüklenemedi (boş ekran).')
    }, 6000)
  })
}

// ----- Tepsi: okuma sayacı (ipucunda süre, menüde "Okumayı bitir") -----
interface TrayReading { title: string; startedAt: number; label: string; stopLabel: string }
let trayReading: TrayReading | null = null
let trayTip = APP_NAME // okunmamış mesaj ipucu
let trayTimer: ReturnType<typeof setInterval> | null = null

function parseReading(r: unknown): TrayReading | null {
  if (!r || typeof r !== 'object') return null
  const o = r as Record<string, unknown>
  const str = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '')
  if (typeof o.startedAt !== 'number' || !Number.isFinite(o.startedAt)) return null
  return { title: str(o.title, 120), startedAt: o.startedAt, label: str(o.label, 40) || 'Reading', stopLabel: str(o.stopLabel, 40) || 'Stop' }
}

function readingClock(since: number): string {
  const m = Math.max(0, Math.floor((Date.now() - since) / 60000))
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}` : `${m} dk`
}

function refreshTray(): void {
  if (!tray) return
  const r = trayReading
  tray.setToolTip(r ? `${trayTip}\n⏱ ${r.label} · ${readingClock(r.startedAt)}${r.title ? ` · ${r.title}` : ''}`.slice(0, 127) : trayTip)
}

function buildTrayMenu(): void {
  if (!tray) return
  const r = trayReading
  tray.setContextMenu(
    Menu.buildFromTemplate([
      ...(r ? [
        { label: `⏱ ${r.title || r.label}`.slice(0, 60), enabled: false },
        { label: `■ ${r.stopLabel}`, click: () => { showWindow(); win?.webContents.send('mini:cmd', 'readstop') } },
        { type: 'separator' as const }
      ] : []),
      { label: 'Aç / Open', click: showWindow },
      { label: 'Güncellemeleri denetle / Check for updates', click: () => checkForUpdate(true) },
      { type: 'separator' },
      { label: 'Çıkış / Quit', click: () => { quitting = true; app.quit() } }
    ])
  )
}

function setTrayReading(r: TrayReading | null): void {
  const same = (a: TrayReading | null, b: TrayReading | null) =>
    a === b || (!!a && !!b && a.title === b.title && a.startedAt === b.startedAt && a.label === b.label && a.stopLabel === b.stopLabel)
  if (same(trayReading, r)) return
  trayReading = r
  buildTrayMenu()
  refreshTray()
  if (r && !trayTimer) trayTimer = setInterval(refreshTray, 30_000)
  if (!r && trayTimer) { clearInterval(trayTimer); trayTimer = null }
}

function createTray(): void {
  tray = new Tray(nativeImage.createFromPath(asset('tray.png')))
  tray.setToolTip(APP_NAME)
  buildTrayMenu()
  tray.on('click', showWindow)
}

// ----- Arayüzün kullandığı köprü -----
ipcMain.handle('auth:pending', () => {
  const url = pendingAuthUrl
  pendingAuthUrl = null
  return url
})
// Okunmamış mesaj rozeti: tepsi simgesi + görev çubuğu
ipcMain.on('chat:badge', (_e, count: number) => {
  if (!tray || !win) return
  const n = Number(count) || 0
  tray.setImage(nativeImage.createFromPath(asset(n > 0 ? 'tray-badge.png' : 'tray.png')))
  trayTip = n > 0 ? `${APP_NAME} · ${n} okunmamış mesaj` : APP_NAME
  refreshTray()
  if (process.platform === 'win32') {
    win.setOverlayIcon(n > 0 ? nativeImage.createFromPath(asset('overlay.png')) : null, n > 0 ? `${n} okunmamış mesaj` : '')
  } else {
    app.setBadgeCount(n)
  }
})

// Bildirim kutusu (Steam gibi sağ altta): pencereye bakılıyorsa çıkmaz; tıklayınca ilgili sayfa açılır
function notify(t: Toast): void {
  if (!win || (win.isVisible() && win.isFocused() && !win.isMinimized())) return
  toaster?.show(t).catch(() => {})
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
ipcMain.on('app:notify', (_e, t: Toast) => {
  if (!t || typeof t.title !== 'string' || typeof t.body !== 'string' || typeof t.path !== 'string') return
  if (!/^\/[A-Za-z0-9/_-]{0,200}$/.test(t.path)) return
  notify({
    title: t.title, body: t.body, path: t.path,
    avatar: typeof t.avatar === 'string' ? t.avatar.slice(0, 1000) : null,
    duration: typeof t.duration === 'number' ? t.duration : 5,
    readId: typeof t.readId === 'string' && UUID.test(t.readId) ? t.readId : undefined
  })
})
// Eski köprü (sohbet mesajı)
ipcMain.on('chat:notify', (_e, msg: { title: string; body: string; conversationId: string }) => {
  if (!msg || !UUID.test(String(msg.conversationId))) return
  notify({ title: String(msg.title), body: String(msg.body), path: `/chat/${msg.conversationId}` })
})

ipcMain.handle('shell:openExternal', (_e, url: string) => {
  if (typeof url === 'string' && url.startsWith('https://')) return shell.openExternal(url)
})

// Sohbet dosyaları: Electron'un kendi indirmesi ("Farklı kaydet" penceresi açılır)
ipcMain.handle('shell:download', (e, url: string) => {
  if (typeof url === 'string' && url.startsWith('https://') && url.length < 4096 && e.sender === win?.webContents) e.sender.downloadURL(url)
})

// ----- Otomatik güncelleme (GitHub Releases) -----
// Her yeni sürüm zorunludur: veritabanı değişiklikleri eski sürümleri bozabileceği için
// açılışta önce güncelleme yapılır (Discord gibi), açıkken gelen sürüm de uygulamayı kilitleyip kurulur.
type UpdateState = 'checking' | 'downloading' | 'ready' | 'none' | 'error'
interface UpdateStatus { state: UpdateState; percent?: number; version?: string; startup: boolean }
let updateStatus: UpdateStatus = { state: app.isPackaged ? 'checking' : 'none', startup: true }
let installing = false

function setUpdate(p: Partial<UpdateStatus>): void {
  updateStatus = { ...updateStatus, ...p }
  win?.webContents.send('update:status', updateStatus)
}

function installNow(): void {
  if (installing) return
  installing = true
  quitting = true
  // Uygulamayı kullanmıyorken (tepside ya da başka pencerede) güncellendiyse sessizce geri gelsin
  if (!updateStatus.startup) {
    const mode: StartMode | null = !win || !win.isVisible() || win.isMinimized() ? 'hidden' : !win.isFocused() ? 'inactive' : null
    try { if (mode) writeFileSync(startModeFile(), mode) } catch { /* yoksay */ }
  }
  autoUpdater.quitAndInstall(true, true) // sessiz kur, ardından yeniden aç
}

function setupAutoUpdate(): void {
  if (!app.isPackaged) return // geliştirme modunda kapalı
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.on('update-available', (info) => setUpdate({ state: 'downloading', version: info.version, percent: 0 }))
  autoUpdater.on('download-progress', (p) => setUpdate({ state: 'downloading', percent: Math.round(p.percent) }))
  autoUpdater.on('update-not-available', () => {
    if (updateStatus.state === 'checking') setUpdate({ state: 'none', startup: false })
  })
  autoUpdater.on('update-downloaded', (info) => {
    setUpdate({ state: 'ready', version: info.version, percent: 100 })
    // Açılışta hemen, uygulama açıkken kısa bir uyarıdan sonra yeniden başlat
    setTimeout(installNow, updateStatus.startup ? 600 : 5000)
  })
  autoUpdater.on('error', () => {
    // Çevrimdışı vb.: uygulamayı açık bırak, sonraki denetimde tekrar denenir
    if (updateStatus.state !== 'ready') setUpdate({ state: 'error', startup: false })
  })
  checkForUpdate(true)
  // İnternet yoksa ya da GitHub yanıt vermezse açılışı fazla bekletme
  setTimeout(() => { if (updateStatus.state === 'checking') setUpdate({ state: 'none', startup: false }) }, 10_000)
  setInterval(() => checkForUpdate(true), 30 * 60 * 1000)
  // Uygulama genelde tepside açık kalır: pencere her öne geldiğinde de (en fazla 10 dakikada bir) bak
  app.on('browser-window-focus', () => checkForUpdate(false))
}

let lastUpdateCheck = 0
function checkForUpdate(force: boolean): void {
  if (!app.isPackaged || installing) return
  if (updateStatus.state === 'downloading' || updateStatus.state === 'ready') return
  if (!force && Date.now() - lastUpdateCheck < 10 * 60 * 1000) return
  lastUpdateCheck = Date.now()
  autoUpdater.checkForUpdates().catch(() => {
    if (updateStatus.state === 'checking') setUpdate({ state: 'none', startup: false })
  })
}

ipcMain.handle('update:status', () => updateStatus)
ipcMain.on('update:install', () => { if (updateStatus.state === 'ready') installNow() })
ipcMain.handle('app:version', () => app.getVersion())

// ----- Discord durumu ("Dune okuyor") -----
// Uygulama kimliği gizli değildir (Discord Developer Portal > Applications > Application ID)
const discord = new DiscordPresence(String(import.meta.env.MAIN_VITE_DISCORD_CLIENT_ID ?? '').trim())
let wantedPresence: PresenceActivity | null = null
ipcMain.handle('discord:available', () => discord.available)
ipcMain.handle('discord:set', async (_e, a: PresenceActivity | null) => {
  if (a && (typeof a !== 'object' || typeof a.details !== 'string')) return false
  wantedPresence = a
  return discord.set(a)
})
ipcMain.on('discord:off', () => { wantedPresence = null; discord.close() })
// Discord sonradan açılırsa ya da yeniden başlarsa durumu tekrar gönder
setInterval(() => { if (wantedPresence) discord.set(wantedPresence).catch(() => {}) }, 60_000)
app.on('will-quit', () => discord.close())

// Wikidata / Vikipedi / TVmaze uygulamayı tanıyabilsin (Wikimedia kullanım kuralı)
app.userAgentFallback = `${app.userAgentFallback} Rafta/${app.getVersion()} (+https://github.com/KoleksiyonerPrime/rafta)`

// Gömülü YouTube oynatıcısı file:// sayfasından yüklenince Referer olmadığı için
// "Hata 153" verir; uygulama kimliğini Referer olarak ekliyoruz.
function setupEmbeds(): void {
  const ses = session.defaultSession
  ses.webRequest.onBeforeSendHeaders({ urls: ['https://www.youtube-nocookie.com/*'] }, (d, cb) => {
    if (!d.requestHeaders.Referer) d.requestHeaders.Referer = 'https://com.rafta.app/'
    cb({ requestHeaders: d.requestHeaders })
  })
  // Mikrofon/kamera yalnızca uygulamanın kendi sayfasına; gömülü oynatıcılara değil
  const own = (url: string) => url.startsWith('file://') || url.startsWith('http://localhost')
  ses.setPermissionRequestHandler((wc, permission, cb, details) => {
    if (permission === 'media') return cb(own(details.requestingUrl || wc.getURL()))
    cb(true)
  })
  ses.setPermissionCheckHandler((_wc, permission, origin) => {
    if (permission === 'media') return !/^https?:/.test(origin || '') || own(origin)
    return true
  })
}

app.whenReady().then(() => {
  app.setAppUserModelId('com.rafta.app')
  setupEmbeds()
  createWindow()
  createTray()
  toaster = createToaster({
    icon: nativeImage.createFromPath(asset('icon.png')).resize({ width: 96, height: 96 }).toDataURL(),
    onClick: (t) => {
      showWindow()
      win?.webContents.send('app:navigate', t.path, t.readId ?? null)
    }
  })
  mini = createMiniPanel({ preload: join(__dirname, '../preload/index.js'), load: loadRenderer })
  setupAutoUpdate()
})

app.on('before-quit', () => { quitting = true })
// Pencere tepside gizliyken uygulama çalışmaya devam eder
app.on('window-all-closed', () => { /* tepside kal */ })
