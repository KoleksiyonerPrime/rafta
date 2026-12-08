import { contextBridge, ipcRenderer } from 'electron'

const on = (channel: string) => (cb: (...a: unknown[]) => void) => {
  const listener = (_e: unknown, ...a: unknown[]) => cb(...a)
  ipcRenderer.on(channel, listener)
  return () => { ipcRenderer.removeListener(channel, listener) }
}

contextBridge.exposeInMainWorld('desktop', {
  openExternal: (url: string) => ipcRenderer.invoke('shell:openExternal', url),
  /** Dosyayı "Farklı kaydet" penceresiyle indir */
  download: (url: string) => ipcRenderer.invoke('shell:download', url),
  /** Uygulama protokol linkiyle açıldıysa bekleyen URL */
  takePendingAuthUrl: (): Promise<string | null> => ipcRenderer.invoke('auth:pending'),
  setBadge: (count: number) => ipcRenderer.send('chat:badge', count),
  notifyMessage: (msg: { title: string; body: string; conversationId: string }) => ipcRenderer.send('chat:notify', msg),
  /** Sağ altta bildirim kutusu (uygulamaya bakılıyorsa çıkmaz) */
  notify: (t: { title: string; body: string; path: string; avatar?: string | null; duration?: number; readId?: string }) => ipcRenderer.send('app:notify', t),
  /** Bildirime tıklanınca uygulama içinde bir sayfaya git (zil bildirimiyse okundu sayılacak kimlik) */
  onNavigate: (cb: (path: string, readId: string | null) => void) => {
    const listener = (_e: unknown, path: string, readId?: string | null) => cb(path, readId ?? null)
    ipcRenderer.on('app:navigate', listener)
    return () => { ipcRenderer.removeListener('app:navigate', listener) }
  },
  appVersion: (): Promise<string> => ipcRenderer.invoke('app:version'),
  /** Güncelleme durumu (denetleniyor / iniyor / hazır / yok) */
  updateStatus: () => ipcRenderer.invoke('update:status'),
  onUpdateStatus: (cb: (s: unknown) => void) => {
    const listener = (_e: unknown, s: unknown) => cb(s)
    ipcRenderer.on('update:status', listener)
    return () => { ipcRenderer.removeListener('update:status', listener) }
  },
  installUpdate: () => ipcRenderer.send('update:install'),
  discordAvailable: (): Promise<boolean> => ipcRenderer.invoke('discord:available'),
  setDiscordPresence: (a: unknown): Promise<boolean> => ipcRenderer.invoke('discord:set', a),
  discordOff: () => ipcRenderer.send('discord:off'),
  /** Tepsi mini paneli. Ana pencere: state, onMode, onCmd, ytOut, onYtIn. Panel: hello, onState, cmd, ytIn, onYtOut, size */
  mini: {
    state: (s: unknown) => ipcRenderer.send('mini:state', s),
    onMode: on('mini:mode'),
    onCmd: on('mini:cmd'),
    ytOut: (msg: string) => ipcRenderer.send('mini:yt-out', msg),
    onYtIn: on('mini:yt-in'),
    hello: () => ipcRenderer.send('mini:hello'),
    onState: on('mini:state'),
    cmd: (type: string) => ipcRenderer.send('mini:cmd', type),
    ytIn: (data: string) => ipcRenderer.send('mini:yt-in', data),
    onYtOut: on('mini:yt-out'),
    size: (h: number) => ipcRenderer.send('mini:size', h)
  },
  onAuthCallback: (cb: (url: string) => void) => {
    const listener = (_e: unknown, url: string) => cb(url)
    ipcRenderer.on('auth:callback', listener)
    return () => { ipcRenderer.removeListener('auth:callback', listener) }
  }
})
