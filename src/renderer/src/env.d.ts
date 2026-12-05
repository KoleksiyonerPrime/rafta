/// <reference types="vite/client" />

interface DesktopBridge {
  openExternal(url: string): Promise<void>
  takePendingAuthUrl(): Promise<string | null>
  onAuthCallback(cb: (url: string) => void): () => void
  setBadge(count: number): void
  notifyMessage(msg: { title: string; body: string; conversationId: string }): void
  onNavigate(cb: (path: string) => void): () => void
  appVersion(): Promise<string>
  onUpdateReady(cb: (version: string) => void): () => void
  installUpdate(): void
  discordAvailable?(): Promise<boolean>
  setDiscordPresence?(a: DiscordActivity | null): Promise<boolean>
  discordOff?(): void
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
