import { createContext, useContext, useEffect } from 'react'

/** Profil sayfası, sahibinin duvar kağıdını göstermek için uygulama arka planını geçici olarak değiştirir */
export const WallpaperOverrideContext = createContext<(id: string | null | undefined) => void>(() => {})

export function useWallpaperOverride(id: string | null | undefined): void {
  const set = useContext(WallpaperOverrideContext)
  useEffect(() => {
    set(id)
    return () => set(undefined)
  }, [id, set])
}
