import { useCallback, useEffect, useState } from 'react'
import { readAlongFor, type RaContext, type ReadAlong } from '../../lib/readalong'

/** Sohbetin/kulübün birlikte okuması: açılışta ve 20 sn'de bir (pencere görünürken) yenilenir */
export function useReadAlong(ctx: RaContext) {
  const [ra, setRa] = useState<ReadAlong | null | undefined>(undefined)
  const key = ctx.conversationId ?? ctx.clubId ?? ''

  const reload = useCallback(async () => {
    if (!key) return
    try { setRa(await readAlongFor(ctx)) } catch { setRa((cur) => cur ?? null) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  useEffect(() => {
    setRa(undefined)
    reload()
    const timer = setInterval(() => { if (document.visibilityState === 'visible') reload() }, 20_000)
    const onVis = () => { if (document.visibilityState === 'visible') reload() }
    document.addEventListener('visibilitychange', onVis)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVis) }
  }, [reload])

  return { ra, reload, setRa }
}
