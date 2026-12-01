import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import type { AchievementTier } from './achievements'

export interface PointsInfo {
  balance: number
  earned: number
  reviews_today: number
  daily_limit: number
  per_review: number
  rewarded_works: string[]
}

export interface ShopItem {
  id: string
  kind: 'wallpaper'
  tier: AchievementTier
  price: number
  animated: boolean
  sort: number
}

// Puan değişince (inceleme ödülü, satın alma) herkes tazelensin
const bus = new EventTarget()
export function onPointsChanged(cb: () => void): () => void {
  bus.addEventListener('changed', cb)
  return () => bus.removeEventListener('changed', cb)
}
/** +100 gibi kazanımlar için küçük kutlama */
export function onPointsEarned(cb: (amount: number) => void): () => void {
  const l = (e: Event) => cb((e as CustomEvent).detail)
  bus.addEventListener('earned', l)
  return () => bus.removeEventListener('earned', l)
}

export async function myPoints(): Promise<PointsInfo> {
  const { data, error } = await supabase.rpc('my_points')
  if (error) throw error
  return data as PointsInfo
}

/** Kaydettikten sonra çağrılır: bakiye arttıysa kutla */
export async function refreshPointsAfter(before: number): Promise<void> {
  const now = await myPoints().catch(() => null)
  if (!now) return
  if (now.balance > before) bus.dispatchEvent(new CustomEvent('earned', { detail: now.balance - before }))
  bus.dispatchEvent(new Event('changed'))
}

export async function getShop(): Promise<ShopItem[]> {
  const { data, error } = await supabase.from('shop_items').select('*').order('sort')
  if (error) throw error
  return data ?? []
}

export async function myItems(): Promise<Set<string>> {
  const { data, error } = await supabase.from('user_items').select('item_id')
  if (error) throw error
  return new Set((data ?? []).map((r) => r.item_id as string))
}

export async function buyItem(item: string): Promise<number> {
  const { data, error } = await supabase.rpc('buy_item', { item })
  if (error) throw error
  bus.dispatchEvent(new Event('changed'))
  return (data as { balance: number }).balance
}

export async function setWallpaper(userId: string, slot: 'profile_wallpaper' | 'app_wallpaper', item: string | null): Promise<void> {
  const { error } = await supabase.from('profiles').update({ [slot]: item }).eq('id', userId)
  if (error) throw error
}

export function usePoints(): PointsInfo | null {
  const [info, setInfo] = useState<PointsInfo | null>(null)
  useEffect(() => {
    const load = () => myPoints().then(setInfo).catch(() => {})
    load()
    return onPointsChanged(load)
  }, [])
  return info
}
