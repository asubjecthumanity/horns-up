import { useMemo, useRef, useState, type ReactNode } from 'react'
import source from '../../../docs/MANUAL.md?raw'
import { Dialog } from '@app/ui/kit'
import './manual.css'

type Block = { kind: 'h3'; text: string } | { kind: 'p'; text: string } | { kind: 'ul'; items: string[] } | { kind: 'ol'; items: string[] }
interface Chapter { title: string; blocks: Block[] }

/** The manual is written for a Mac; Windows keys have other names. */
const forThisComputer = (text: string): string =>
  window.desk.platform === 'darwin'
    ? text.replace(/Shortcuts are written for a Mac\. On Windows[^.]*\. /, '')
    : text.replace(/Shortcuts are written for a Mac\. On Windows[^.]*\. /, '').replace(/\bCmd\+Return\b/g, 'Ctrl+Enter').replace(/\bCmd\b/g, 'Ctrl').replace(/\bOption\b/g, 'Alt')

/** Reads the few kinds of Markdown the manual uses. */
function chapters(text: string): Chapter[] {
  const out: Chapter[] = []
  for (const line of text.split('\n')) {
    const blocks = out.at(-1)?.blocks
    const item = /^(- |\d+\. )(.*)/.exec(line)
    if (line.startsWith('# ') || (!line.trim() && !blocks)) continue
    if (line.startsWith('## ')) out.push({ title: line.slice(3), blocks: [] })
    else if (!blocks) out.push({ title: 'About this manual', blocks: [{ kind: 'p', text: line }] })
    else if (line.startsWith('### ')) blocks.push({ kind: 'h3', text: line.slice(4) })
    else if (item) {
      const kind = item[1] === '- ' ? 'ul' : 'ol'
      const last = blocks.at(-1)
      if (last?.kind === kind) last.items.push(item[2]!)
      else blocks.push({ kind, items: [item[2]!] })
    } else if (line.trim()) blocks.push({ kind: 'p', text: line })
  }
  return out
}

/** **bold** and the words being searched for. */
function rich(text: string, find: string): ReactNode {
  return text.split(/\*\*(.+?)\*\*/).map((part, i) => (i % 2 ? <strong key={i}>{marked(part, find)}</strong> : <span key={i}>{marked(part, find)}</span>))
}
function marked(text: string, find: string): ReactNode {
  if (!find) return text
  const out: ReactNode[] = []
  const low = text.toLowerCase()
  let from = 0
  for (let at = low.indexOf(find); at >= 0; at = low.indexOf(find, from)) {
    out.push(text.slice(from, at), <mark key={at}>{text.slice(at, at + find.length)}</mark>)
    from = at + find.length
  }
  return [...out, text.slice(from)]
}

const wordsIn = (c: Chapter): string => [c.title, ...c.blocks.flatMap((b) => ('items' in b ? b.items : [b.text]))].join(' ').replaceAll('**', '').toLowerCase()

export function ManualDialog({ onClose }: { onClose: () => void }): ReactNode {
  const all = useMemo(() => chapters(forThisComputer(source)), [])
  const [query, setQuery] = useState('')
  const page = useRef<HTMLDivElement>(null)
  const find = query.trim().toLowerCase()
  const shown = find ? all.filter((c) => wordsIn(c).includes(find)) : all
  return (
    <Dialog title="Manual" width={920} onClose={onClose}>
      <div className="manual">
        <nav aria-label="Chapters">
          <input className="input" type="search" placeholder="Search the manual" aria-label="Search the manual" data-autofocus value={query} onChange={(e) => {
            setQuery(e.target.value)
            page.current?.scrollTo(0, 0)
          }} />
          {shown.map((c) => (
            <button type="button" key={c.title} onClick={() => page.current?.querySelector(`[data-chapter="${CSS.escape(c.title)}"]`)?.scrollIntoView()}>{c.title}</button>
          ))}
        </nav>
        <div className="manual-page" ref={page} tabIndex={0} role="region" aria-label="Manual text">
          {!shown.length && <p>Nothing in the manual mentions “{query.trim()}”. Try a shorter word.</p>}
          {shown.map((c) => (
            <section key={c.title} data-chapter={c.title}>
              <h3>{marked(c.title, find)}</h3>
              {c.blocks.map((b, i) => {
                if (b.kind === 'h3') return <h4 key={i}>{marked(b.text, find)}</h4>
                if (b.kind === 'p') return <p key={i}>{rich(b.text, find)}</p>
                const List = b.kind
                return <List key={i}>{b.items.map((t, k) => <li key={k}>{rich(t, find)}</li>)}</List>
              })}
            </section>
          ))}
        </div>
      </div>
    </Dialog>
  )
}
