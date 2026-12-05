import { Fragment, type ReactNode } from 'react'

/*
 * Yazı biçimi (sade, öğrenmesi kolay):
 *   Her satır bir paragraf. Boş satır paragraflar arasına boşluk koyar.
 *   **kalın**  *italik*  _italik_
 *   "* * *" ya da "***" ya da "---"  → sahne geçişi
 *   "# Başlık"                       → ortalı ara başlık
 *   Şiirde (poem) satırlar korunur, boş satır kıta ayırır.
 */

const SCENE = /^\s*(\*\s*\*\s*\*|-{3,}|~{3,})\s*$/

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = []
  const re = /\*\*([^*]+)\*\*|\*([^*\s][^*]*?)\*|_([^_\s][^_]*?)_/g
  let last = 0
  let m: RegExpExecArray | null
  let k = 0
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index))
    if (m[1] !== undefined) out.push(<strong key={k++}>{m[1]}</strong>)
    else out.push(<em key={k++}>{m[2] ?? m[3]}</em>)
    last = re.lastIndex
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

export default function Prose({ text, poem = false, className = '', style }: { text: string; poem?: boolean; className?: string; style?: React.CSSProperties }) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const blocks: ReactNode[] = []
  let indent = false // sahne geçişinden ve başlıktan sonraki ilk paragraf girintisiz
  let gap = false

  if (poem) {
    let stanza: string[] = []
    const flush = () => {
      if (stanza.length) blocks.push(
        <p key={blocks.length} className="prose-stanza">{stanza.map((l, i) => <Fragment key={i}>{i > 0 && <br />}{inline(l)}</Fragment>)}</p>)
      stanza = []
    }
    for (const l of lines) {
      if (SCENE.test(l)) { flush(); blocks.push(<div key={blocks.length} className="prose-break" aria-hidden>❦</div>) }
      else if (/^#\s+/.test(l)) { flush(); blocks.push(<h3 key={blocks.length} className="prose-heading">{inline(l.replace(/^#\s+/, ''))}</h3>) }
      else if (!l.trim()) flush()
      else stanza.push(l.trimEnd())
    }
    flush()
  } else {
    for (const l of lines) {
      if (!l.trim()) { gap = true; continue }
      if (SCENE.test(l)) { blocks.push(<div key={blocks.length} className="prose-break" aria-hidden>❦</div>); indent = false; gap = false; continue }
      if (/^#\s+/.test(l)) { blocks.push(<h3 key={blocks.length} className="prose-heading">{inline(l.replace(/^#\s+/, ''))}</h3>); indent = false; gap = false; continue }
      blocks.push(<p key={blocks.length} className={`${indent ? 'prose-indent' : ''} ${gap && indent ? 'prose-gap' : ''}`}>{inline(l.trim())}</p>)
      indent = true
      gap = false
    }
  }
  return <div className={`prose-book ${className}`} style={style}>{blocks}</div>
}
