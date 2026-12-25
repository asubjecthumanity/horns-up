import { useMemo, useState, type ReactNode } from 'react'
import { SECTION_LIBRARY } from '@core/create'
import { FIELD_PRESETS } from '@core/field'
import { dist } from '@core/geometry'
import { buildShow, guessCounts, guessField, type Built, type CountsAre, type Finding, type FindingLine } from '@core/import/build'
import { ImportError } from '@core/import/parsed'
import { findAllForms } from '@core/import/recognize'
import { groupSections, type SectionGroup } from '@core/import/sections'
import { readTable, type TablePlan } from '@core/import/table'
import { labelOf } from '@core/ops'
import type { FieldPresetId, FieldSpec, PerformerId, Show } from '@core/types'
import { plural, stepInches } from '@core/words'
import { Icon } from '@app/ui/Icon'
import { Field, IconButton, Select, Switch, TextInput } from '@app/ui/kit'
import { UNITS } from './Columns'
import { Preview } from './Preview'
import type { Source } from './read'

type Preset = Exclude<FieldPresetId, 'custom'>
export interface Choices { title: string | null; preset: Preset; countsAre: CountsAre; mirrored: boolean; shapes: boolean; groups: SectionGroup[]; fieldWhy: string }

const COUNTS: { value: CountsAre; label: string }[] = [
  { value: 'toHere', label: 'Counts to get to the set' },
  { value: 'toNext', label: 'Counts until the next set' },
  { value: 'running', label: 'Counts since the show began' },
]
const parsedOf = (source: Source, field: FieldSpec) => (source.kind === 'dots' ? source.parsed : source.kind === 'table' ? readTable(source.plan, field) : null)

/** The best first guesses for a file, before anyone has changed anything. */
export function firstChoices(source: Source): Choices {
  const parsed = parsedOf(source, FIELD_PRESETS.highSchool)
  if (!parsed) return { title: null, preset: 'highSchool', countsAre: 'toHere', mirrored: false, shapes: true, groups: [], fieldWhy: '' }
  const field = guessField(parsed)
  return { title: null, preset: field.preset, countsAre: guessCounts(parsed), mirrored: false, shapes: true, groups: groupSections(parsed.people), fieldWhy: field.why }
}

/** `moved` is the furthest anyone went, in steps, to stand exactly on a shape. */
type Shaped = Built & { shapes: number; moved: number }
export type Result = Shaped | { problem: string }

export function useResult(source: Source, c: Choices): Result {
  const { preset, countsAre, mirrored, groups, shapes } = c
  const built = useMemo((): Built | { problem: string } => {
    if (source.kind === 'show') return { show: source.show, findings: source.left.map((text) => ({ key: 'unread', level: 'note', text, lines: [] })) }
    try {
      const field = FIELD_PRESETS[preset]
      return buildShow(parsedOf(source, field)!, { field, title: '', countsAre, mirrored, groups })
    } catch (e) {
      if (e instanceof ImportError) return { problem: e.message }
      throw e
    }
  }, [source, preset, countsAre, mirrored, groups])
  return useMemo(() => {
    if ('problem' in built) return built
    const { show, found } = shapes ? findAllForms(built.show) : { show: built.show, found: 0 }
    const moved = Math.max(0, ...show.sets.map((s, i) => show.performers.reduce((far, p) => Math.max(far, dist(s.positions[p.id]!, built.show.sets[i]!.positions[p.id]!)), 0)))
    return { ...built, show, shapes: found, moved }
  }, [built, shapes])
}

const STEP_INCHES = stepInches(8)

/** A finding this short is shown whole; a longer one starts with three lines. */
const SHORT = 4

export function Review({ source, result, choices, onChange, onSource }: { source: Source; result: Shaped; choices: Choices; onChange: (patch: Partial<Choices>) => void; onSource: (source: Source) => void }): ReactNode {
  const { show, findings, shapes, moved } = result
  const [at, setAt] = useState(0)
  // Kept as labels: every change of a choice builds the show again, with new ids for the same people.
  const [labels, setLabels] = useState<string[]>([])
  const marked = useMemo(() => show.performers.filter((p) => labels.includes(labelOf(show, p))).map((p) => p.id), [show, labels])
  const setMarked = (ids: PerformerId[]): void => setLabels(show.performers.filter((p) => ids.includes(p.id)).map((p) => labelOf(show, p)))
  const index = Math.min(at, show.sets.length - 1)
  const go = (i: number): void => {
    setAt(i)
    // One person can be followed through the show, to check them against their sheet.
    if (marked.length > 1) setMarked([])
  }
  const look = (line: FindingLine): void => {
    if (line.set !== undefined) setAt(line.set)
    setMarked(line.people ?? [])
  }
  const checks = findings.filter((f) => f.level === 'check')
  const notes = findings.filter((f) => f.level === 'note')
  const counts = show.sets.reduce((n, s) => n + s.counts + s.hold, 0)
  return (
    <div className="imp-review">
      <div className="imp-look">
        <Preview show={show} index={index} marked={marked} />
        {source.kind === 'table' && source.plan.roles.includes('x') && source.plan.roles.includes('y') && <Measured plan={source.plan} onChange={(plan) => onSource({ ...source, plan })} />}
        <div className="line">
          <IconButton icon="left" label="Set before" disabled={!index} onClick={() => go(index - 1)} />
          <span className="imp-set"><Select label="Set" value={String(index)} options={show.sets.map((s, i) => ({ value: String(i), label: `Set ${s.name}` }))} onChange={(v) => go(Number(v))} /></span>
          <IconButton icon="right" label="Next set" disabled={index === show.sets.length - 1} onClick={() => go(index + 1)} />
          <span className="quiet-text grow">{timing(show, index)}</span>
          <span className="imp-who"><Select label="Performer to check" value={marked.length === 1 ? marked[0]! : 'nobody'} options={[{ value: 'nobody', label: 'Pick a performer' }, ...show.performers.map((p) => ({ value: p.id, label: [labelOf(show, p), p.name].filter(Boolean).join(', ') }))]} onChange={(id) => setMarked(id === 'nobody' ? [] : [id])} /></span>
        </div>
      </div>

      <div className="imp-side">
        <section>
          <Field label="Title"><TextInput value={choices.title ?? show.title} maxLength={120} onCommit={(title) => onChange({ title })} /></Field>
          <p className="imp-sum">{plural(show.performers.length, 'performer')}, {plural(show.sets.length, 'set')}, {plural(counts, 'count')}</p>
        </section>

        {checks.length > 0 && <section><h3>Check these</h3><Findings list={checks} onLook={look} /></section>}
        {notes.length > 0 && <section><h3>{source.kind === 'show' ? 'Not brought in' : 'Good to know'}</h3><Findings list={notes} onLook={look} /></section>}

        <section>
          <h3>How to read it</h3>
          {source.kind !== 'show' && (
            <>
              <Field label="Field" help={choices.fieldWhy}><Select value={choices.preset} options={Object.values(FIELD_PRESETS).map((f) => ({ value: f.preset as Preset, label: f.name }))} onChange={(preset) => onChange({ preset, fieldWhy: '' })} /></Field>
              <Field label="Numbers in the counts column are"><Select value={choices.countsAre} options={COUNTS} onChange={(countsAre) => onChange({ countsAre })} /></Field>
              <Field label="Swap left and right" row><Switch label="Swap left and right" on={choices.mirrored} onChange={(mirrored) => onChange({ mirrored })} /></Field>
            </>
          )}
          <Field label="Find lines, arcs and blocks" row help={choices.shapes ? shapeWords(shapes, moved) : undefined}>
            <Switch label="Find lines, arcs and blocks" on={choices.shapes} onChange={(on) => onChange({ shapes: on })} />
          </Field>
        </section>

        {source.kind !== 'show' && <Sections groups={choices.groups} onChange={(groups) => onChange({ groups })} />}
      </div>
    </div>
  )
}

function shapeWords(shapes: number, moved: number): string {
  if (!shapes) return 'No clear shapes were found.'
  const inches = Math.ceil(moved * STEP_INCHES - 0.01)
  return `${plural(shapes, 'shape')} found, so you can drag each one as a whole. ${inches ? `Fitting them moved people ${plural(inches, 'inch', 'inches')} at most, so a few dots may read differently from the paper.` : 'Nobody had to move.'}`
}

/** The size of the picture hangs on the unit, so a guess is owned up to right beside it. */
function Measured({ plan, onChange }: { plan: TablePlan; onChange: (plan: TablePlan) => void }): ReactNode {
  return (
    <div className="line imp-measured">
      <span className="imp-unit"><Select label="The numbers are in" value={plan.units.unit} options={UNITS} onChange={(unit) => onChange({ ...plan, units: { ...plan.units, unit }, guess: null })} /></span>
      <p className={plan.guess ? 'imp-guess' : 'quiet-text'}>
        {plan.guess
          ? <><Icon name="flag" size={14} /><span>The unit is a guess, because the file does not name one. {plan.guess} If the band looks too big or too small, change it here.</span></>
          : <span>The unit the numbers are read in. It sets the size of the whole picture.</span>}
      </p>
    </div>
  )
}

function timing(show: Show, index: number): string {
  const { counts, hold } = show.sets[index]!
  const parts = [...(index ? [`${plural(counts, 'count')} to get here`] : ['Opening set']), ...(hold ? [`hold for ${hold}`] : [])]
  return parts.join(', then ')
}

function Findings({ list, onLook }: { list: Finding[]; onLook: (line: FindingLine) => void }): ReactNode {
  return <ul className="imp-findings">{list.map((f, i) => <FindingItem key={`${f.key}${i}`} finding={f} onLook={onLook} />)}</ul>
}

function FindingItem({ finding: { text, level, lines }, onLook }: { finding: Finding; onLook: (line: FindingLine) => void }): ReactNode {
  const [all, setAll] = useState(false)
  const shown = all ? lines.slice(0, 200) : lines.slice(0, lines.length > SHORT ? 3 : SHORT)
  return (
    <li className={level}>
      <p>{level === 'check' && <Icon name="flag" size={14} />}<span>{text}</span></p>
      {lines.length > 0 && (
        <ul>
          {shown.map((line, i) => (
            <li key={i}>
              {line.set !== undefined || line.people
                ? <button type="button" onClick={() => onLook(line)}>{line.text}</button>
                : <span className="selectable">{line.text}</span>}
            </li>
          ))}
          {!all && lines.length > shown.length && <li><button type="button" className="imp-more" onClick={() => setAll(true)}>Show {lines.length > 200 ? 'the first 200' : `all ${lines.length}`}</button></li>}
        </ul>
      )}
    </li>
  )
}

const KINDS = [...SECTION_LIBRARY.map((s, i) => ({ value: String(i), label: s.name })), { value: '-1', label: 'Something else' }]

function Sections({ groups, onChange }: { groups: SectionGroup[]; onChange: (groups: SectionGroup[]) => void }): ReactNode {
  const patch = (key: string, next: Partial<SectionGroup>): void => onChange(groups.map((g) => (g.key === key ? { ...g, ...next } : g)))
  return (
    <section>
      <h3>Sections</h3>
      <p className="quiet-text">Guessed from the letters. Fix any that are wrong.</p>
      <ul className="imp-sections">
        {groups.map((g) => (
          <li key={g.key}>
            <span className="imp-code" title={plural(g.people, 'performer')}><strong>{g.code || '?'}</strong> {g.people}</span>
            <Select label={`What ${g.code || 'these performers'} play`} value={String(g.kind)} options={KINDS} onChange={(v) => {
              const kind = Number(v)
              // The name follows the choice, unless someone already gave it their own.
              const own = g.name !== SECTION_LIBRARY[g.kind]?.name && g.kind >= 0
              patch(g.key, { kind, name: SECTION_LIBRARY[kind]?.name ?? (own ? g.name : `Section ${g.code}`.trim()) })
            }} />
            <TextInput label={`Name for ${g.code || 'these performers'}`} value={g.name} maxLength={40} onCommit={(name) => name.trim() && patch(g.key, { name: name.trim() })} />
          </li>
        ))}
      </ul>
    </section>
  )
}
