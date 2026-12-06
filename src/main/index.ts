import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, Notification, session, shell, Tray } from 'electron'
import { join, resolve } from 'node:path'
import { autoUpdater } from 'electron-updater'
import { DiscordPresence, type PresenceActivity } from './discord'

const PROTOCOL = 'rafta' // Google girişi ve e-posta linkleri buraya döner
const APP_NAME = 'Rafta'

let win: BrowserWindow | null = null
let tray: Tray | null = null
let quitting = false
let pendingAuthUrl: string | null = null
let trayHintShown = false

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

  win.once('ready-to-show', () => win?.show())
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

  if (process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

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

function createTray(): void {
  tray = new Tray(nativeImage.createFromPath(asset('tray.png')))
  tray.setToolTip(APP_NAME)
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Aç / Open', click: showWindow },
      { label: 'Güncellemeleri denetle / Check for updates', click: () => checkForUpdate(true) },
      { type: 'separator' },
      { label: 'Çıkış / Quit', click: () => { quitting = true; app.quit() } }
    ])
  )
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
  tray.setToolTip(n > 0 ? `${APP_NAME} · ${n} okunmamış mesaj` : APP_NAME)
  if (process.platform === 'win32') {
    win.setOverlayIcon(n > 0 ? nativeImage.createFromPath(asset('overlay.png')) : null, n > 0 ? `${n} okunmamış mesaj` : '')
  } else {
    app.setBadgeCount(n)
  }
})

// Yeni mesaj: pencere arka plandaysa Windows bildirimi göster, tıklayınca sohbeti aç
ipcMain.on('chat:notify', (_e, msg: { title: string; body: string; conversationId: string }) => {
  if (!win || (win.isVisible() && win.isFocused()) || !Notification.isSupported()) return
  const n = new Notification({ title: String(msg.title).slice(0, 100), body: String(msg.body).slice(0, 200), icon: asset('icon.png'), silent: false })
  n.on('click', () => {
    showWindow()
    win?.webContents.send('app:navigate', `/chat/${msg.conversationId}`)
  })
  n.show()
})

ipcMain.handle('shell:openExternal', (_e, url: string) => {
  if (typeof url === 'string' && url.startsWith('https://')) return shell.openExternal(url)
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
  setupAutoUpdate()
})

app.on('before-quit', () => { quitting = true })
// Pencere tepside gizliyken uygulama çalışmaya devam eder
app.on('window-all-closed', () => { /* tepside kal */ })
