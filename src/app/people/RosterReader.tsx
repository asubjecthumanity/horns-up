import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { SECTION_LIBRARY } from '@core/create'
import { entriesOf, guessSections, readRoster, ROLE_LABELS, type Role, type RosterEntry, type SectionMap } from '@core/roster'
import type { Section } from '@core/types'
import { plural } from '@core/words'
import { useStore } from '@app/state/store'
import { Button, Select } from '@app/ui/kit'
import './people.css'

const PREVIEW = 6

export interface Reading { entries: RosterEntry[]; map: SectionMap }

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
  const map = useMemo(() => Object.fromEntries(Object.keys(guess).map((k) => [k, fixed.map[k] ?? guess[k]!])), [guess, fixed.map])
  const latest = useRef(onRead)
  latest.current = onRead
  useEffect(() => latest.current({ entries, map }), [entries, map])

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
  const raw = Object.keys(map)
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
      {entries.length > 0 && (
        <div className="rr-map">
          {raw.map((k) => (
            <label key={k} data-lost={!map[k]}>
              <span className="truncate">{k || 'No section given'}</span>
              <span className="quiet-text">{counts.get(k)}</span>
              <Select label={`${k || 'People without a section'} go to`} value={map[k] || 'skip'} options={targets} onChange={(v) => setFixed((f) => ({ ...f, map: { ...f.map, [k]: v === 'skip' ? '' : v } }))} />
            </label>
          ))}
        </div>
      )}
    </div>
  )
}
