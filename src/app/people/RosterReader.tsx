import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { SECTION_LIBRARY } from '@core/create'
import { entriesOf, guessSections, readRoster, ROLE_LABELS, type Role, type RosterEntry, type SectionMap } from '@core/roster'
import type { Section } from '@core/types'
import { plural } from '@core/words'
import { useStore } from '@app/state/store'
import { Button, Select } from '@app/ui/kit'
import './people.css'

const PREVIEW = 4

export interface Reading {
  entries: RosterEntry[]
  map: SectionMap
  /** Written sections nobody has settled yet: unknown, or a guess worth a look. */
  check: string[]
}
export const EMPTY: Reading = { entries: [], map: {}, check: [] }

/** Takes the director to the first section that needs an answer, wherever it is in a long list. */
export function goToSection(which: 'lost' | 'open'): void {
  const box = document.querySelector<HTMLElement>(`.rr-map [data-${which}='true'] select`)
  box?.scrollIntoView({ block: 'center' })
  box?.focus()
}

/** Turns pasted text or a file into names and sections, showing its reading so mistakes are caught before they land. */
export function RosterReader({ sections, onRead }: { sections: readonly Section[]; onRead: (reading: Reading) => void }): ReactNode {
  const [text, setText] = useState('')
  const [fixed, setFixed] = useState<{ roles?: Role[]; map: SectionMap }>({ map: {} })
  const [over, setOver] = useState(false)
  const area = useRef<HTMLTextAreaElement>(null)
  const table = useMemo(() => readRoster(text), [text])
  const roles = fixed.roles?.length === table.roles.length ? fixed.roles : table.roles
  const entries = useMemo(() => entriesOf(table, roles), [table, roles])
  const guess = useMemo(() => guessSections(entries, sections), [entries, sections])
  const map = useMemo(() => ({ ...guess.map, ...fixed.map }), [guess, fixed.map])
  const open = useMemo(() => guess.check.filter((k) => !(k in fixed.map)), [guess, fixed.map])
  const latest = useRef(onRead)
  latest.current = onRead
  useEffect(() => latest.current({ entries, map, check: open }), [entries, map, open])

  const read = (next: string): void => {
    setText(next)
    setFixed({ map: {} })
  }
  const take = async (file: { name: string; data: Uint8Array }): Promise<void> => {
    // A workbook starts with a zip header; nothing in it is readable as text.
    if (file.data[0] === 0x50 && file.data[1] === 0x4b) {
      useStore.getState().toast('That is a spreadsheet workbook. Open it, copy the rows, and paste them here.', 'bad')
      return
    }
    read(new TextDecoder(file.data[0] === 0xff && file.data[1] === 0xfe ? 'utf-16le' : 'utf-8').decode(file.data))
  }
  const choose = async (): Promise<void> => {
    const file = await window.desk.openFile({ title: 'Choose a roster', filters: [{ name: 'Roster', extensions: ['csv', 'tsv', 'txt'] }] })
    if (file) await take(file)
  }
  const drop = (e: DragEvent): void => {
    e.preventDefault()
    setOver(false)
    const file = e.dataTransfer.files[0]
    if (file) void file.arrayBuffer().then((b) => take({ name: file.name, data: new Uint8Array(b) }))
    else read(e.dataTransfer.getData('text/plain'))
  }
  const counts = new Map<string, number>()
  for (const e of entries) counts.set(e.section, (counts.get(e.section) ?? 0) + 1)
  const targets = [
    { value: 'skip', label: 'Leave them out' },
    ...sections.map((s) => ({ value: s.id, label: s.name })),
    ...SECTION_LIBRARY.filter((l) => !sections.some((s) => s.name === l.name)).map((l) => ({ value: `new:${l.code}`, label: sections.length ? `New section: ${l.name}` : l.name })),
  ]
  const own = [...new Set(Object.values(guess.map).filter((to) => to.startsWith('own:')))].map((to) => ({ value: to, label: `New section: ${to.slice(4)}` }))
  const written = Object.keys(guess.map)
  const settled = written.filter((k) => !guess.check.includes(k))
  const tidied = entries.filter((e) => e.typed)
  const nameless = table.rows.length - entries.length
  const row = (k: string): ReactNode => (
    <label key={k} data-lost={!map[k]} data-open={open.includes(k)}>
      <span className="truncate" title={k}>{k || 'No section'}</span>
      <span className="quiet-text">{counts.get(k)}</span>
      <Select label={`${k || 'People without a section'} go to`} value={map[k] || 'skip'} options={[...targets, ...own]} onChange={(v) => setFixed((f) => ({ ...f, map: { ...f.map, [k]: v === 'skip' ? '' : v } }))} />
    </label>
  )
  return (
    <div className="rr">
      <div className="rr-in" data-over={over} onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }} onDragLeave={() => setOver(false)} onDrop={drop}>
        <textarea ref={area} className="input" aria-label="Roster" data-autofocus rows={text ? 3 : 8} spellCheck={false} value={text} placeholder={'Paste rows from a spreadsheet, or type names under each section:\n\nTrumpets\nAva Lopez\nSam Reed\n\nClarinets\nKim Tran'} onChange={(e) => read(e.target.value)} />
        <div className="line">
          <Button icon="folder" onClick={() => void choose()}>Choose a file</Button>
          {text ? <Button look="quiet" onClick={() => {
            read('')
            area.current?.focus()
          }}>Clear</Button> : <span className="quiet-text">CSV, tab separated or plain text. You can also drop it here.</span>}
        </div>
      </div>
      {text.trim() && !entries.length && <p className="sd-note" role="alert">No names found yet. {table.roles.length ? 'Say which column holds the names.' : 'Paste one person per line.'}</p>}
      {table.rows.length > 0 && table.roles.length > 0 && (
        <div className="rr-table">
          <table>
            <thead>
              <tr>
                {roles.map((role, i) => (
                  <th key={i} scope="col">
                    <Select<Role> label={`Column ${i + 1}${table.header?.[i] ? `, ${table.header[i]}` : ''} holds`} value={role} options={(Object.keys(ROLE_LABELS) as Role[]).map((r) => ({ value: r, label: ROLE_LABELS[r] }))} onChange={(r) => {
                      // Two columns can't both be the section; the newest answer wins.
                      setFixed((f) => ({ ...f, roles: roles.map((old, k) => (k === i ? r : old === r && r !== 'ignore' ? 'ignore' : old)) }))
                    }} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.slice(0, PREVIEW).map((row, r) => <tr key={r}>{row.map((cell, i) => <td key={i} data-skip={roles[i] === 'ignore'}>{cell}</td>)}</tr>)}
            </tbody>
          </table>
          {table.rows.length > PREVIEW && <p className="quiet-text">and {plural(table.rows.length - PREVIEW, 'more row')}</p>}
        </div>
      )}
      {entries.length > 0 && nameless > 0 && <p className="quiet-text">{plural(nameless, 'row has', 'rows have')} no name and {nameless === 1 ? 'is' : 'are'} skipped.</p>}
      {guess.check.length > 0 && entries.length > 0 && (
        <div className="rr-map" role="group" aria-labelledby="rr-check">
          <p id="rr-check" className="sd-note"><strong>Check {guess.check.length === 1 ? 'this section' : 'these sections'}.</strong> Say where these people belong. Nobody is left out unless you choose it.</p>
          {guess.check.map(row)}
        </div>
      )}
      {tidied.length > 0 && (
        <details className="rr-names">
          <summary>{plural(tidied.length, 'name')} tidied{tidied.length > 1 ? ', like' : ':'} {tidied[0]!.name}</summary>
          <ul>{tidied.map((e, i) => <li key={i}><span>{e.typed}</span> is now <strong>{e.name}</strong></li>)}</ul>
        </details>
      )}
      {settled.length > 0 && entries.length > 0 && <div className="rr-map">{settled.map(row)}</div>}
    </div>
  )
}
