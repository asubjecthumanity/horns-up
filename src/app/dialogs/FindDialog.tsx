import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { findPeople } from '@core/find'
import { useStore } from '@app/state/store'
import { Dialog } from '@app/ui/kit'
import { focusOn } from '@app/panels/actions'
import { Swatch } from '@app/panels/parts'
import './find.css'

/** More than this and typing another letter is quicker than scrolling. */
const MOST = 60

export function FindDialog({ onClose }: { onClose: () => void }): ReactNode {
  const show = useStore((s) => s.show)
  const [query, setQuery] = useState('')
  const [at, setAt] = useState(0)
  const list = useRef<HTMLUListElement>(null)
  const box = useRef<HTMLInputElement>(null)
  // autoFocus runs while the dialog is still hidden, which does nothing.
  useEffect(() => box.current?.focus(), [])
  // Before anything is typed, whole sections are the likeliest thing to want.
  const matches = useMemo(() => (query.trim() ? findPeople(show, query) : show.sections.flatMap((s) => findPeople(show, s.name).slice(0, 1))), [show, query])
  const shown = matches.slice(0, MOST)

  const pick = (i: number): void => {
    const m = shown[i]
    if (!m) return
    onClose()
    focusOn(m.ids)
  }
  const go = (i: number): void => {
    setAt(i)
    list.current?.children[i]?.scrollIntoView({ block: 'nearest' })
  }
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Enter') {
      e.preventDefault()
      pick(at)
    } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && shown.length) {
      e.preventDefault()
      go((at + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length)
    }
  }
  const sectionOf = (id: string) => show.sections.find((s) => s.id === show.performers.find((p) => p.id === id)?.sectionId)

  return (
    <Dialog title="Find someone" width={420} onClose={onClose}>
      <input
        ref={box}
        className="input find-box"
        role="combobox"
        aria-expanded={shown.length > 0}
        aria-controls="find-list"
        aria-activedescendant={shown.length ? `find-${at}` : undefined}
        aria-label="A label, a name or a section"
        placeholder="T4, T1-T8, trumpets or a name"
        value={query}
        spellCheck={false}
        onChange={(e) => {
          setQuery(e.target.value)
          setAt(0)
        }}
        onKeyDown={onKey}
      />
      <div className="find-results">
        {shown.length > 0 && (
          <ul ref={list} id="find-list" className="find-list" role="listbox" aria-label="Matches">
            {shown.map((m, i) => (
              <li key={m.ids.length > 1 ? m.title : m.ids[0]} id={`find-${i}`} role="option" aria-selected={i === at} onPointerMove={() => i !== at && setAt(i)} onClick={() => pick(i)}>
                {m.ids.length > 1 ? <>{!query.trim() && <Swatch section={sectionOf(m.ids[0]!)} />}<b>{m.title}</b><span>Select them all</span></> : <><Swatch section={sectionOf(m.ids[0]!)} /><b>{m.title}</b><span>{sectionOf(m.ids[0]!)?.name}</span></>}
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="find-hint" role="status">
        {!show.performers.length ? 'There is nobody in this show yet. Add people from the People tab.'
          : !query.trim() ? 'Or type T1-T8, or T1, T4, T9, or winds, or everyone.'
          : !matches.length ? `Nobody matches “${query.trim()}”.`
          : matches.length > MOST ? `Showing the first ${MOST - 1} of ${matches.length - 1}. Enter selects.`
          : 'Enter selects them and brings them into view.'}
      </p>
    </Dialog>
  )
}
