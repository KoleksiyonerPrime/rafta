/**
 * Android geri tuşu: açık pencere/menü varsa önce en üsttekini kapatır.
 * Pencereler açılınca kaydolur, kapanınca çıkar.
 */
const stack: { id: number; close: () => void }[] = []
let seq = 0

export function pushBack(close: () => void): () => void {
  const id = ++seq
  stack.push({ id, close })
  return () => {
    const i = stack.findIndex((x) => x.id === id)
    if (i >= 0) stack.splice(i, 1)
  }
}

/** En üstteki pencereyi kapat; kapatacak bir şey yoksa false */
export function popBack(): boolean {
  const top = stack[stack.length - 1]
  if (!top) return false
  top.close()
  return true
}
