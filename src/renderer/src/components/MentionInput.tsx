import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type KeyboardEvent } from 'react'
import { searchUsers, type MiniProfile } from '../lib/feed'
import Avatar from './Avatar'

export interface MentionInputHandle { focus: () => void }

/** @ yazınca kişi öneren metin alanı. Ctrl+Enter (tek satırda Enter) gönderir. */
const MentionInput = forwardRef<MentionInputHandle, {
  value: string
  onChange: (v: string) => void
  onSubmit?: () => void
  placeholder?: string
  rows?: number
  singleLine?: boolean
  autoFocus?: boolean
  maxLength?: number
  className?: string
  /** boş alanda ↑ (ör. son mesajı düzenle) */
  onEmptyArrowUp?: () => void
  onEscape?: () => void
  onTyping?: () => void
}>(function MentionInput({ value, onChange, onSubmit, placeholder, rows = 3, singleLine = false, autoFocus, maxLength = 5000, className = '', onEmptyArrowUp, onEscape, onTyping }, ref) {
  const area = useRef<HTMLTextAreaElement>(null)
  const [token, setToken] = useState<{ start: number; text: string } | null>(null)
  const [users, setUsers] = useState<MiniProfile[]>([])
  const [active, setActive] = useState(0)

  useImperativeHandle(ref, () => ({ focus: () => area.current?.focus() }))

  useEffect(() => {
    if (!token || token.text.length < 1) { setUsers([]); return }
    let alive = true
    const timer = setTimeout(() => searchUsers(token.text).then((u) => { if (alive) { setUsers(u); setActive(0) } }).catch(() => {}), 150)
    return () => { alive = false; clearTimeout(timer) }
  }, [token])

  // Satır yüksekliği içeriğe göre büyüsün
  useEffect(() => {
    const el = area.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 320)}px`
  }, [value])

  function detect(v: string, caret: number) {
    const m = v.slice(0, caret).match(/(^|[\s(])@([A-Za-z0-9_.]{0,30})$/)
    setToken(m ? { start: caret - m[2].length - 1, text: m[2] } : null)
  }

  function pick(u: MiniProfile) {
    if (!token) return
    const caret = token.start + 1 + token.text.length
    const next = `${value.slice(0, token.start)}@${u.username} ${value.slice(caret)}`
    onChange(next)
    setToken(null)
    setUsers([])
    requestAnimationFrame(() => {
      const pos = token.start + u.username.length + 2
      area.current?.focus()
      area.current?.setSelectionRange(pos, pos)
    })
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (users.length) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => (a + 1) % users.length); return }
      if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => (a - 1 + users.length) % users.length); return }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(users[active]); return }
      if (e.key === 'Escape') { e.stopPropagation(); setUsers([]); setToken(null); return }
    }
    if (e.key === 'Enter' && (e.ctrlKey || (singleLine && !e.shiftKey))) { e.preventDefault(); onSubmit?.() }
    if (e.key === 'ArrowUp' && !value && onEmptyArrowUp) { e.preventDefault(); onEmptyArrowUp() }
    if (e.key === 'Escape' && onEscape) { e.stopPropagation(); onEscape() }
  }

  return (
    <div className="relative">
      <textarea
        ref={area}
        autoFocus={autoFocus}
        rows={singleLine ? 1 : rows}
        maxLength={maxLength}
        value={value}
        placeholder={placeholder}
        onChange={(e) => { onChange(e.target.value); detect(e.target.value, e.target.selectionStart); onTyping?.() }}
        onClick={(e) => detect(value, e.currentTarget.selectionStart)}
        onKeyDown={onKey}
        onBlur={() => setTimeout(() => setUsers([]), 150)}
        className={`bidi w-full resize-none bg-transparent outline-none placeholder:text-muted/70 ${className}`}
      />
      {users.length > 0 && (
        <div className="anim-pop absolute left-0 top-full z-30 mt-1 w-72 overflow-hidden rounded-xl border border-line bg-panel shadow-2xl">
          {users.map((u, i) => (
            <button key={u.id} type="button" onMouseDown={(e) => { e.preventDefault(); pick(u) }} onMouseEnter={() => setActive(i)}
              className={`flex w-full items-center gap-2.5 px-3 py-2 text-left ${i === active ? 'bg-panel-2' : ''}`}>
              <Avatar profile={u} size="sm" />
              <div className="min-w-0 text-sm">
                <div className="bidi truncate font-medium">{u.display_name}</div>
                <div className="truncate text-xs text-muted">@{u.username}</div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  )
})

export default MentionInput
