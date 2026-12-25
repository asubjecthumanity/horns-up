import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { LOOSE } from '@core/create'
import { labelOf } from '@core/ops'
import type { Performer, PerformerId, Section, Show } from '@core/types'
import { Icon } from '@app/ui/Icon'
import { SymbolMark } from './SymbolMark'
import './people.css'

const MOST = 80

/** "T7 Ava Lopez", or just the label for a spot without a name. */
export const personText = (show: Show, p: Performer): string => [labelOf(show, p), p.vacant ? 'open spot' : p.name].filter(Boolean).join(' ')

/** Typing into a filled field starts a new search instead of editing the name that is already there. */
const typedOver = (now: string, before: string): string => (now.startsWith(before) ? now.slice(before.length) : now === before.slice(0, -1) ? '' : now)

interface Props {
  show: Show
  value: PerformerId | null
  onPick: (id: PerformerId) => void
  label: string
  placeholder?: string
  /** Who may be picked, best first. Defaults to everyone in roster order. */
  people?: readonly Performer[]
  /** A short remark after a name, such as "at the end in 18 sets". */
  noteOf?: (id: PerformerId) => string | undefined
  /** Clears the field after each pick, for building a list. */
  keepEmpty?: boolean
}

/** Finds a person by name, label or section. Type, arrow down, Enter. */
export function PersonPicker({ show, value, onPick, label, placeholder = 'Name or label', people, noteOf, keepEmpty }: Props): ReactNode {
  const id = useId()
  const box = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const [query, setQuery] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [at, setAt] = useState(0)
  const [place, setPlace] = useState<CSSProperties>({})
  const sections = useMemo(() => new Map<string, Section>(show.sections.map((s) => [s.id, s])), [show.sections])
  const pool = people ?? show.performers
  const found = useMemo(() => {
    const q = (query ?? '').trim().toLowerCase()
    if (!q) return pool.slice(0, MOST)
    const score = (p: Performer): number => {
      const tag = labelOf(show, p).toLowerCase()
      const name = (p.name ?? '').toLowerCase()
      if (tag === q) return 0
      if (name.startsWith(q) || tag.startsWith(q)) return 1
      if (name.split(/\s+/).some((w) => w.startsWith(q))) return 2
      if (name.includes(q)) return 3
      return (sections.get(p.sectionId)?.name.toLowerCase() ?? '').startsWith(q) ? 4 : 9
    }
    return pool.map((p, i) => ({ p, i, s: score(p) })).filter((x) => x.s < 9).sort((a, b) => a.s - b.s || a.i - b.i).slice(0, MOST).map((x) => x.p)
  }, [pool, query, show, sections])
  const chosen = keepEmpty ? undefined : show.performers.find((p) => p.id === value)

  useLayoutEffect(() => {
    if (!open) return
    const put = (): void => {
      const r = box.current!.getBoundingClientRect()
      const below = window.innerHeight - r.bottom - 12
      const up = below < 200 && r.top > below
      setPlace({ left: r.left, width: Math.max(r.width, 230), maxHeight: Math.min(300, up ? r.top - 12 : below), ...(up ? { bottom: window.innerHeight - r.top + 3 } : { top: r.bottom + 3 }) })
    }
    put()
    window.addEventListener('scroll', put, true)
    window.addEventListener('resize', put)
    return () => {
      window.removeEventListener('scroll', put, true)
      window.removeEventListener('resize', put)
    }
  }, [open])
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [at, open])

  const start = (): void => {
    if (open) return
    setQuery('')
    setAt(Math.max(0, pool.slice(0, MOST).findIndex((p) => p.id === value)))
    setOpen(true)
  }
  const stop = (): void => {
    setOpen(false)
    setQuery(null)
  }
  const pick = (p: Performer | undefined): void => {
    if (!p) return
    onPick(p.id)
    if (keepEmpty) {
      setQuery('')
      setAt(0)
    }
    setOpen(false)
    if (!keepEmpty) setQuery(null)
  }
  return (
    <div ref={box} className="person-picker">
      {chosen && !open && <span className="person-picker-mark"><SymbolMark symbol={sections.get(chosen.sectionId)?.symbol ?? 'circle'} color={sections.get(chosen.sectionId)?.color ?? LOOSE.person} vacant={chosen.vacant} /></span>}
      <input
        ref={input}
        className="input"
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={open && found[at] ? `${id}-${at}` : undefined}
        autoComplete="off"
        spellCheck={false}
        data-marked={!!chosen && !open}
        placeholder={open && chosen ? personText(show, chosen) : placeholder}
        value={open ? (query ?? '') : chosen ? personText(show, chosen) : (query ?? '')}
        onClick={start}
        onBlur={stop}
        onChange={(e) => {
          setQuery(open || !chosen ? e.target.value : typedOver(e.target.value, personText(show, chosen)))
          setAt(0)
          setOpen(true)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            if (!open) return start()
            setAt((at + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % Math.max(1, found.length))
          } else if (e.key === 'Enter' && open) {
            e.preventDefault()
            pick(found[at])
          } else if (e.key === 'Escape' && open) {
            e.preventDefault()
            e.stopPropagation()
            stop()
          }
        }}
      />
      <Icon name="down" size={12} />
      {open && (
        <ul ref={list} id={`${id}-list`} role="listbox" aria-label={label} className="person-list" style={place} onPointerDown={(e) => e.preventDefault()}>
          {found.map((p, i) => {
            const section = sections.get(p.sectionId)
            const note = noteOf?.(p.id)
            return (
              <li key={p.id} id={`${id}-${i}`} role="option" aria-selected={i === at} onPointerMove={() => i !== at && setAt(i)} onClick={() => pick(p)}>
                <SymbolMark symbol={section?.symbol ?? 'circle'} color={section?.color ?? LOOSE.person} vacant={p.vacant} />
                <span className="person-label">{labelOf(show, p)}</span>
                <span className="person-name truncate">{p.vacant ? 'Open spot' : (p.name ?? section?.name)}</span>
                {note && <span className="person-note">{note}</span>}
              </li>
            )
          })}
          {!found.length && <li className="person-none">Nobody matches “{query}”. Try a last name or a label like T4.</li>}
        </ul>
      )}
    </div>
  )
}
