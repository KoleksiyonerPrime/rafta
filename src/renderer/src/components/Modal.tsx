import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { pushBack } from '../lib/backStack'

// İç içe pencerelerde Esc sadece en üsttekini kapatsın
const stack: number[] = []
let nextId = 1

export default function Modal({ title, onClose, children, wide = false, top = false, bare = false }: {
  title?: string
  onClose: () => void
  children: ReactNode
  wide?: boolean | 'xl'
  /** komut paleti gibi üstte dursun */
  top?: boolean
  /** başlık çubuğu olmadan */
  bare?: boolean
}) {
  const id = useRef(nextId++).current
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    stack.push(id)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && stack[stack.length - 1] === id) { e.preventDefault(); closeRef.current() }
    }
    window.addEventListener('keydown', onKey)
    const offBack = pushBack(() => closeRef.current()) // Android geri tuşu
    return () => {
      offBack()
      window.removeEventListener('keydown', onKey)
      stack.splice(stack.indexOf(id), 1)
    }
  }, [id])

  const width = wide === 'xl' ? 'max-w-4xl' : wide ? 'max-w-2xl' : 'max-w-md'
  return (
    <div
      className={`modal-in fixed inset-0 z-50 flex justify-center bg-black/55 p-6 backdrop-blur-[6px] max-md:p-0 ${top
        ? 'items-start pt-[10vh] max-md:pt-0'
        : 'items-center max-md:items-end max-md:pt-[calc(var(--safe-top)+24px)]'}`}
      onMouseDown={onClose}
    >
      <div
        className={`modal-panel flex max-h-full w-full flex-col overflow-hidden rounded-[1.5rem] border border-line/70 bg-panel ${width} max-md:max-w-none ${top
          ? 'max-md:h-full max-md:rounded-none max-md:border-0 max-md:pt-[var(--safe-top)]'
          : 'max-md:rounded-b-none max-md:border-b-0 max-md:pb-[var(--safe-bottom)]'}`}
        style={{ boxShadow: 'var(--shadow-lift)' }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {!bare && (
          <div className="flex items-center justify-between border-b border-line/60 px-6 py-4">
            <h2 className="modal-title text-lg">{title}</h2>
            <button onClick={onClose} className="rounded-full p-1.5 text-muted transition hover:bg-panel-2 hover:text-text"><X size={18} /></button>
          </div>
        )}
        <div className={bare ? 'flex min-h-0 flex-col' : 'overflow-y-auto p-6'}>{children}</div>
      </div>
    </div>
  )
}
