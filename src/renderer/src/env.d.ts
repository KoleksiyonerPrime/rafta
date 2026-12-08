/// <reference types="vite/client" />

interface DesktopBridge {
  openExternal(url: string): Promise<void>
  download?(url: string): Promise<void>
  takePendingAuthUrl(): Promise<string | null>
  onAuthCallback(cb: (url: string) => void): () => void
  setBadge(count: number): void
  notifyMessage(msg: { title: string; body: string; conversationId: string }): void
  notify?(t: { title: string; body: string; path: string; avatar?: string | null; duration?: number; readId?: string }): void
  onNavigate(cb: (path: string, readId: string | null) => void): () => void
  appVersion(): Promise<string>
  updateStatus?(): Promise<UpdateStatus>
  onUpdateStatus?(cb: (s: UpdateStatus) => void): () => void
  installUpdate(): void
  discordAvailable?(): Promise<boolean>
  setDiscordPresence?(a: DiscordActivity | null): Promise<boolean>
  discordOff?(): void
  mini?: {
    state(s: unknown): void
    onMode(cb: (on: unknown) => void): () => void
    onCmd(cb: (type: unknown) => void): () => void
    ytOut(msg: string): void
    onYtIn(cb: (data: unknown) => void): () => void
    hello(): void
    onState(cb: (s: unknown) => void): () => void
    cmd(type: string): void
    ytIn(data: string): void
    onYtOut(cb: (msg: unknown) => void): () => void
    size(h: number): void
  }
}

interface UpdateStatus {
  state: 'checking' | 'downloading' | 'ready' | 'none' | 'error'
  percent?: number
  version?: string
  /** Açılış denetimi mi (giriş ekranından önce) */
  startup: boolean
}

interface DiscordActivity {
  details: string
  state?: string
  largeImage?: string
  largeText?: string
  smallText?: string
  startedAt?: number
}

interface Window {
  desktop?: DesktopBridge // tarayıcıda test ederken yok
}
