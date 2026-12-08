import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('desktop', {
  openExternal: (url: string) => ipcRenderer.invoke('shell:openExternal', url),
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
  onAuthCallback: (cb: (url: string) => void) => {
    const listener = (_e: unknown, url: string) => cb(url)
    ipcRenderer.on('auth:callback', listener)
    return () => { ipcRenderer.removeListener('auth:callback', listener) }
  }
})
