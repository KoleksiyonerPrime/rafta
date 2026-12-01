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
}

interface Window {
  desktop?: DesktopBridge // tarayıcıda test ederken yok
}
