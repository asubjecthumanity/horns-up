/** Coordinates for a spreadsheet, or the whole drill for OpenMarch. */
import { useMemo, type ReactNode } from 'react'
import { useStore } from '@app/state/store'
import { useSettings } from '@app/state/settings'
import type { Show } from '@core/types'
import { plural } from '@core/words'
import { makeOpenMarch } from '@share/openmarch'
import { csvBytes, makeCsv } from '@share/table'
import { makeSheet } from '@share/words'
import { useChoices } from './choices'
import { Choice, peopleOf, setsIn, SetsPicker, WhoPicker, type Job } from './parts'
import type { PaperState } from './PaperJob'

export interface DataPlan { rows: string[][]; facts: string; action: string; job: Job }

export function useDataPlan(on: boolean, show: Show, { who, range }: PaperState): DataPlan | null {
  const rounding = useSettings((s) => s.rounding)
  const selection = useStore((s) => s.selection)
  const kind = useChoices((s) => s.data.kind)
  return useMemo(() => {
    if (!on || !show.performers.length) return null
    const sheet = makeSheet(show, rounding)
    const name = show.title.trim() || 'Show'
    if (kind === 'om')
      return {
        rows: [],
        facts: `${plural(show.performers.length, 'person', 'people')}, ${plural(show.sets.length, 'set')}`,
        action: 'Save OpenMarch file',
        job: { title: 'Save OpenMarch file', fileName: name, kind: { name: 'OpenMarch show', extension: 'om' }, make: async () => new TextEncoder().encode(makeOpenMarch(sheet)) },
      }
    const people = peopleOf(show, who, selection)
    const csv = makeCsv(sheet, { people, sets: setsIn(range) })
    return {
      rows: firstRows(csv, 40),
      facts: plural(people.length * setsIn(range).length, 'row'),
      action: 'Save spreadsheet',
      job: { title: 'Save spreadsheet', fileName: `${name} coordinates`, kind: { name: 'Spreadsheet', extension: 'csv' }, make: async () => csvBytes(csv) },
    }
  }, [on, show, rounding, selection, kind, who, range])
}

/** Reads the file back, so the preview shows what a spreadsheet will see. */
function firstRows(csv: string, most: number): string[][] {
  const rows: string[][] = [[]]
  let field = ''
  let quoted = false
  for (let i = 0; i < csv.length; i++) {
    const c = csv[i]!
    if (quoted) {
      if (c !== '"') field += c
      else if (csv[i + 1] === '"') field += csv[++i]
      else quoted = false
    } else if (c === '"') quoted = true
    else if (c === ',' || c === '\n') {
      rows.at(-1)!.push(field)
      field = ''
      if (c === ',') continue
      if (rows.length === most) return rows
      rows.push([])
    } else if (c !== '\r') field += c
  }
  return rows.filter((r) => r.length)
}

export function DataOptions({ show, state, onState }: { show: Show; state: PaperState; onState: (patch: Partial<PaperState>) => void }): ReactNode {
  const { data, choose } = useChoices()
  return (
    <>
      <Choice label="For" value={data.kind} onChange={(v) => choose('data', { kind: v })} options={[{ value: 'csv', label: 'A spreadsheet' }, { value: 'om', label: 'OpenMarch' }]} />
      {data.kind === 'csv' ? (
        <>
          <p className="ex-note">One row for each person in each set. Opens in Excel, Numbers and Google Sheets.</p>
          <WhoPicker show={show} who={state.who} onChange={(who) => onState({ who })} />
          <SetsPicker show={show} range={state.range} onChange={(range) => onState({ range })} />
        </>
      ) : (
        <p className="ex-note">Everyone, every set, props, counts and tempos, for the free drill program OpenMarch. Notes, music and uniforms stay here.</p>
      )}
    </>
  )
}

export function DataPreview({ plan }: { plan: DataPlan }): ReactNode {
  const [head = [], ...rows] = plan.rows
  return (
    <div className="ex-preview">
      {plan.rows.length ? (
        <div className="ex-stage ex-table selectable" tabIndex={0} role="region" aria-label="The first rows">
          <table>
            <thead><tr>{head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
            <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, k) => <td key={k}>{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ) : (
        <div className="ex-stage"><p className="ex-empty">This file is for another program, so there is nothing to look at here.</p></div>
      )}
    </div>
  )
}
