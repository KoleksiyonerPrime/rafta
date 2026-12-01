/** Sayfalar arası basit olay yolu: kütüphane veya akış değişince açık görünümler yenilensin */
const bus = new EventTarget()

type Topic = 'library-changed' | 'feed-changed'

export function emit(topic: Topic): void {
  bus.dispatchEvent(new Event(topic))
}

export function on(topic: Topic, cb: () => void): () => void {
  bus.addEventListener(topic, cb)
  return () => bus.removeEventListener(topic, cb)
}

export const emitLibraryChanged = () => emit('library-changed')
export const onLibraryChanged = (cb: () => void) => on('library-changed', cb)
export const emitFeedChanged = () => emit('feed-changed')
export const onFeedChanged = (cb: () => void) => on('feed-changed', cb)
