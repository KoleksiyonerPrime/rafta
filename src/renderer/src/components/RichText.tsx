import { useState } from 'react'
import { Link } from 'react-router-dom'

export function Spoiler({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  return (
    <span
      onClick={(e) => { e.stopPropagation(); setOpen(true) }}
      title={open ? undefined : 'Spoiler'}
      className={`rounded px-0.5 transition ${open ? 'bg-panel-2' : 'cursor-pointer select-none bg-line text-transparent blur-[3px] hover:blur-[2px]'}`}
    >
      {text}
    </span>
  )
}

function Mentions({ text }: { text: string }) {
  const parts = text.split(/(@[A-Za-z0-9_.]{3,30})/g)
  return (
    <>
      {parts.map((p, i) => {
        if (i % 2 === 0) return <span key={i}>{p}</span>
        const name = p.slice(1).replace(/\.+$/, '')
        const trail = p.slice(1 + name.length)
        return (
          <span key={i}>
            <Link to={`/u/${name}`} onClick={(e) => e.stopPropagation()} className="font-medium text-accent hover:underline">@{name}</Link>
            {trail}
          </span>
        )
      })}
    </>
  )
}

/** ||spoiler|| gizler, @kullanıcı adlarını profile bağlar; Farsça/Türkçe karışık metinde yönü otomatik ayarlar */
export default function RichText({ text, className = '' }: { text: string; className?: string }) {
  const parts = text.split(/\|\|([\s\S]+?)\|\|/g)
  return (
    <p className={`bidi whitespace-pre-line break-words ${className}`}>
      {parts.map((p, i) => (i % 2 ? <Spoiler key={i} text={p} /> : <Mentions key={i} text={p} />))}
    </p>
  )
}
