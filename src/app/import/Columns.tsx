import type { ReactNode } from 'react'
import { DEPTH_PARTS, SIDE_PARTS } from '@core/import/parts'
import { columnSets, DOT_ROLES, isLong, whyUnplaced, type Role, type TablePlan } from '@core/import/table'
import type { Units } from '@core/import/units'
import { Icon } from '@app/ui/Icon'
import { Field, Select } from '@app/ui/kit'

const ROLES: { value: Role; label: string }[] = [
  { value: 'skip', label: 'Leave out' },
  { value: 'label', label: 'Label, like T12' },
  { value: 'symbol', label: 'Letters of the label' },
  { value: 'number', label: 'Number of the label' },
  { value: 'name', label: 'Name' },
  { value: 'section', label: 'Section' },
  { value: 'id', label: 'ID' },
  { value: 'set', label: 'Set' },
  { value: 'counts', label: 'Counts' },
  { value: 'hold', label: 'Hold counts' },
  { value: 'measure', label: 'Measure' },
  { value: 'lastMeasure', label: 'Last measure' },
  { value: 'sideOf', label: 'Side of the field, 1 or 2' },
  { value: 'yardLine', label: 'Yard line' },
  { value: 'xSteps', label: 'Steps from the yard line' },
  { value: 'xWay', label: 'Inside or outside' },
  { value: 'ySteps', label: 'Steps from the hash' },
  { value: 'yWay', label: 'In front or behind' },
  { value: 'mark', label: 'Hash or side line' },
  { value: 'side', label: 'Side to side, in words' },
  { value: 'depth', label: 'Front to back, in words' },
  { value: 'dot', label: 'Whole dot, in words' },
  { value: 'x', label: 'Side to side, a number' },
  { value: 'y', label: 'Front to back, a number' },
]
export const UNITS: { value: Units['unit']; label: string }[] = [
  { value: 'steps', label: '8 to 5 steps' }, { value: 'yards', label: 'Yards' }, { value: 'feet', label: 'Feet' }, { value: 'meters', label: 'Meters' }, { value: 'inches', label: 'Inches' },
]
const X_FROM: { value: Units['xFrom']; label: string }[] = [{ value: 'middle', label: 'The middle; side 1 is negative' }, { value: 'left', label: 'The left goal line or edge' }]
const Y_FROM: { value: Units['yFrom']; label: string }[] = [
  { value: 'front', label: 'The front side line' }, { value: 'back', label: 'The back side line' },
  { value: 'middleBack', label: 'The middle; the back is positive' }, { value: 'middleFront', label: 'The middle; the front is positive' },
]
const ROWS = 8

/** What is still missing before a table can be read, or null when it is ready. */
export function missing(plan: TablePlan): string | null {
  const { roles } = plan
  const has = (r: Role): boolean => roles.includes(r)
  const [side, depth] = [SIDE_PARTS, DEPTH_PARTS].map((parts) => parts.some(has))
  if (!has('label') && !has('number') && !has('name') && !has('id')) return 'Choose the column that says who each row is for: a label or a name.'
  if (!has('dot') && !((has('side') || side) && (has('depth') || depth)) && !(has('x') && has('y'))) return 'Choose the columns with the side-to-side and front-to-back dots.'
  const again = roles.find((r, c) => ['label', 'symbol', 'number', 'name', 'section', 'id', 'set', 'counts', 'hold', 'measure', 'lastMeasure'].includes(r) && roles.indexOf(r) !== c)
  if (again) return `Two columns are set to “${ROLES.find((r) => r.value === again)!.label}”. Change one of them.`
  if (has('set') && DOT_ROLES.some((r) => roles.filter((q) => q === r).length > 1)) return 'There is a set column, so each row can have only one dot. Leave out the extra dot columns, or the set column.'
  return whyUnplaced(plan)
}

/** Says what each column of a table holds. The guess is usually right, so this is mostly for looking. */
export function Columns({ plan, onChange }: { plan: TablePlan; onChange: (plan: TablePlan) => void }): ReactNode {
  const { roles, headings, body, units } = plan
  const sets = isLong(plan) ? [] : columnSets(plan)
  const heading = headings.at(-1) ?? []
  const numbers = roles.includes('x') && roles.includes('y')
  const setUnits = (patch: Partial<Units>): void => onChange({ ...plan, units: { ...units, ...patch }, guess: null })
  return (
    <div className="imp-columns">
      <p className="quiet-text">{isLong(plan) ? 'Each row is one performer in one set.' : 'Each row is one performer, with the sets side by side.'} Check what each column holds.</p>
      <div className="imp-table" tabIndex={0} role="region" aria-label="First rows of the table">
        <table>
          <thead>
            <tr>
              {roles.map((role, c) => (
                <th key={c} scope="col" className={role === 'skip' ? 'off' : ''}>
                  <Select label={`Column ${c + 1}${heading[c] ? `, ${heading[c]}` : ''}`} value={role} options={ROLES} onChange={(r) => onChange({ ...plan, roles: roles.map((old, k) => (k === c ? r : old)) })} />
                  <span className="truncate">{sets[c] ? `Set ${sets[c]}` : heading[c] || ' '}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="selectable">
            {body.slice(0, ROWS).map((row, r) => <tr key={r}>{row.map((cell, c) => <td key={c} className={roles[c] === 'skip' ? 'off' : ''}><span className="truncate">{cell}</span></td>)}</tr>)}
          </tbody>
        </table>
      </div>
      {body.length > ROWS && <p className="quiet-text">and {body.length - ROWS} more rows</p>}
      {numbers && plan.guess && <p className="imp-guess"><Icon name="flag" size={14} /><span>Nothing here says what the numbers are measured in, so this is a guess. {plan.guess}</span></p>}
      {numbers && (
        <div className="imp-units">
          <Field label="The numbers are in"><Select value={units.unit} options={UNITS} onChange={(unit) => setUnits({ unit })} /></Field>
          <Field label="Side to side counts from"><Select value={units.xFrom} options={X_FROM} onChange={(xFrom) => setUnits({ xFrom })} /></Field>
          <Field label="Front to back counts from"><Select value={units.yFrom} options={Y_FROM} onChange={(yFrom) => setUnits({ yFrom })} /></Field>
        </div>
      )}
    </div>
  )
}
