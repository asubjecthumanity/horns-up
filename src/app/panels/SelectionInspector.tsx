import { useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react'
import { loadOf, setTiming, spaceApart } from '@core/arrange'
import type { AssignMode } from '@core/assign'
import { allTheWalking, bestPaths, pairsTooClose } from '@core/fixes'
import { coordinateOf, describeX, describeY, pointOf, references, type Coordinate } from '@core/coords'
import { yardLines } from '@core/field'
import { centroid } from '@core/geometry'
import { compileShow } from '@core/motion'
import * as ops from '@core/ops'
import { gapsBetween, readRow } from '@core/rows'
import type { PerformerId, Pt, Show } from '@core/types'
import { directionWords, peopleWords, plural, sharedHeading, stepsWords, strideWords, tidy } from '@core/words'
import { run } from '@app/state/commands'
import { useSettings } from '@app/state/settings'
import { useStore } from '@app/state/store'
import { Button, Field, IconButton, NumberInput, Segmented, Select, Switch, TextInput } from '@app/ui/kit'
import { edit, editSpots, useSettledShow } from './actions'
import { MoveKinds, Timing } from './MoveInspector'
import { Block, Facts, Swatch } from './parts'

interface Props { show: Show; index: number; ids: PerformerId[] }

/** `within`: shown under a shape's or move's own controls, which already cover spacing and timing. */
export function SelectionInspector({ show, index, ids, within }: Props & { within?: 'form' | 'move' }): ReactNode {
  if (!ids.length) return null
  const one = ids.length === 1 ? ids[0]! : null
  return (
    <>
      {one ? <OnePerson key={one} show={show} index={index} id={one} /> : !within && <Group show={show} index={index} ids={ids} />}
      {index > 0 && within !== 'move' && <IntoSet show={show} index={index} ids={ids} />}
      {index > 0 && !one && <EasiestPaths index={index} ids={ids} />}
      <Facing show={show} index={index} ids={ids} />
      <OtherSets show={show} index={index} ids={ids} />
    </>
  )
}

// ───────────────────────── One person

function OnePerson({ show, index, id }: { show: Show; index: number; id: PerformerId }): ReactNode {
  const person = show.performers.find((p) => p.id === id)!
  const section = show.sections.find((s) => s.id === person.sectionId)
  const form = show.sets[index]!.forms.find((f) => f.slots.includes(id))
  return (
    <section className="section sp-block">
      <header className="sp-who">
        <Swatch section={section} />
        <h3>{ops.labelOf(show, person)}</h3>
        <span className="quiet-text truncate">{section?.name ?? 'No section'}{person.vacant ? ', open spot' : ''}</span>
      </header>
      <TextInput label="Name" placeholder="Add a name" value={person.name ?? ''} spellCheck={false} onCommit={(v) => edit(v.trim() ? 'Name performer' : 'Clear name', (s) => ops.updatePerformer(s, id, { name: v.trim() || undefined }))} />
      <Spot show={show} index={index} id={id} />
      {form && <p className="quiet-text">Standing on a shape with {plural(form.slots.filter(Boolean).length - 1, 'other')}. Typing a new spot takes them off it.</p>}
    </section>
  )
}

/** A dot, worded as on a dot sheet, with every word editable. */
function Spot({ show, index, id }: { show: Show; index: number; id: PerformerId }): ReactNode {
  const { field } = show
  const p = show.sets[index]!.positions[id]!
  const rounding = useSettings((s) => s.rounding)
  const c = coordinateOf(p, field, 0.01)
  const printed = coordinateOf(p, field, rounding)
  // Standing exactly on a line has no direction; remember which way the person last meant.
  const [meant, setMeant] = useState<{ side: 1 | 2; xDir: 'inside' | 'outside'; yDir: 'in front of' | 'behind' }>({ side: 1, xDir: 'outside', yDir: 'behind' })
  const xDir = c.xDir === 'on' ? meant.xDir : c.xDir
  const yDir = c.yDir === 'on' ? meant.yDir : c.yDir
  const side = c.side || meant.side
  const lines = yardLines(field).filter((l) => l.x >= 0)
  const middle = lines[0]!
  const lineOf = (l: { x: number; yard: number }): string => String(field.kind === 'floor' ? l.x : l.yard)
  const atMiddle = c.line === lineOf(middle)

  const move = (to: Pt): void => editSpots('Move', (s, i) => ops.setPositions(s, i, { [id]: to }), `spot:${id}`)
  const change = (patch: Partial<Coordinate>): void => {
    const next = { ...c, side, xDir, yDir, ...patch }
    setMeant({ side: next.side === 2 ? 2 : 1, xDir: next.xDir === 'inside' ? 'inside' : 'outside', yDir: next.yDir === 'in front of' ? 'in front of' : 'behind' })
    const to = pointOf(next, field)
    if (to) move(to)
  }
  const off = Math.abs(printed.xSteps - c.xSteps) > 0.011 || Math.abs(printed.ySteps - c.ySteps) > 0.011

  const span = compileShow(show).spans[index]!
  const passing = useStore((s) => (s.setIndex === index && s.count > span.start + 1e-6 && s.count < span.arrive - 1e-6 ? s.count : null))
  const now = passing === null ? null : coordinateOf(compileShow(show).at(id, passing), field, rounding)
  return (
    <div className="sp-spot">
      {now && <p className="sp-passing">On count {Math.floor(passing! - span.start)} of the move: {describeX(now, field)}, {describeY(now)}. Below is the dot in set {show.sets[index]!.name}.</p>}
      <Segmented label="Side of the field" value={c.side === 0 ? 'on' : String(side)} onChange={(v) => change({ side: v === '1' ? 1 : 2 })} options={[{ value: '1', label: 'Side 1' }, ...(c.side === 0 ? [{ value: 'on', label: field.kind === 'floor' ? 'On center' : `On the ${middle.yard}` }] : []), { value: '2', label: 'Side 2' }]} />
      <div className="sp-spot-row">
        <NumberInput label={field.kind === 'floor' ? 'Steps from the reference line' : 'Steps from the yard line'} unit="steps" value={c.xSteps} min={0} max={200} step={0.5} onChange={(v) => change({ xSteps: v })} />
        <Select label="Inside or outside" value={atMiddle ? 'outside' : xDir} disabled={atMiddle} options={[{ value: 'inside', label: 'inside' }, { value: 'outside', label: 'outside' }]} onChange={(v) => change({ xDir: v })} />
        <Select label={field.kind === 'floor' ? 'Reference line' : 'Yard line'} value={c.line} options={lines.map((l) => ({ value: lineOf(l), label: field.kind === 'floor' ? (l.x ? `${l.x}-step line` : 'center line') : l.yard ? `the ${l.yard}` : 'the goal line' }))} onChange={(v) => change({ line: v })} />
      </div>
      <div className="sp-spot-row">
        <NumberInput label={field.kind === 'floor' ? 'Steps from the edge' : 'Steps from the hash or side line'} unit="steps" value={c.ySteps} min={0} max={200} step={0.5} onChange={(v) => change({ ySteps: v })} />
        <Select label="In front or behind" value={yDir} options={[{ value: 'in front of', label: 'in front of' }, { value: 'behind', label: 'behind' }]} onChange={(v) => change({ yDir: v })} />
        <Select label={field.kind === 'floor' ? 'Edge' : 'Hash or side line'} value={c.ref} options={references(field).map((r) => ({ value: r.name, label: r.name.replace('side line', 'side') }))} onChange={(v) => change({ ref: v })} />
      </div>
      <div className="pair">
        <Field label={field.kind === 'floor' ? 'Steps across from center' : `Steps across from the ${middle.yard}`}><NumberInput label="Steps across, side 2 is positive" value={p.x} step={0.5} onChange={(x) => move({ x, y: p.y })} /></Field>
        <Field label="Steps back from the front"><NumberInput label="Steps back from the front side line" value={p.y} step={0.5} onChange={(y) => move({ x: p.x, y })} /></Field>
      </div>
      {off && (
        <div className="line">
          <p className="quiet-text grow">Cards round this to {describeX(printed, field).replace(/^Side \d: /, '')}, {describeY(printed)}.</p>
          <Button onClick={() => { const to = pointOf(printed, field); if (to) move(to) }}>Round it</Button>
        </div>
      )}
    </div>
  )
}

// ───────────────────────── A group

function Group({ show, index, ids }: Props): ReactNode {
  const set = show.sets[index]!
  const points = ids.map((id) => set.positions[id]!)
  const gaps = useMemo(() => gapsBetween(ids.map((id) => set.positions[id]!))!, [set.positions, ids])
  // In a crowd or several rows at once, one wide gap is no mistake.
  const inRow = useMemo(() => !!readRow(ids.map((id) => set.positions[id]!)), [set.positions, ids])
  const uneven = inRow && gaps.max - gaps.min > Math.max(0.3, gaps.typical * 0.12)
  const [turn, setTurn] = useState(15)
  const [size, setSize] = useState(110)
  const c = centroid(points)
  // Lining up a row or a block the wrong way would stack people on one spot.
  const stacks = (axis: 'x' | 'y'): boolean => new Set(points.map((p) => Math.round(p[axis] * 4))).size < points.length
  return (
    <section className="section sp-block">
      <header className="sp-who"><h3>{peopleWords(show, ids)}</h3></header>
      <div className="sp-gaps" role="group" aria-label="Distance to the nearest person">
        <div><span>Closest</span><b>{tidy(gaps.min)}</b></div>
        <div><span>Usual gap</span><b>{tidy(gaps.typical)}</b></div>
        <div data-odd={uneven}><span>Widest</span><b>{tidy(gaps.max)}</b></div>
      </div>
      <div className="sp-row">
        <Field label="Steps apart"><NumberInput label="Steps apart" value={gaps.typical} min={0.25} max={40} step={0.5} onChange={(v) => editSpots('Space apart', (s, i) => spaceApart(s, i, ids, v), 'space')} /></Field>
        <Button icon="spread" disabled={ids.length < 3 || (inRow && !uneven)} title="Makes the gaps equal along the line or arc. The two ends stay put." onClick={() => run('arrange.distribute')}>Spread evenly</Button>
      </div>
      <div className="sp-grid2">
        <Button icon="line" disabled={ids.length < 3} title="Brings everyone onto one straight line between the two ends" onClick={() => run('arrange.straighten')}>Straighten</Button>
        <Button icon="block" onClick={() => run('arrange.cover')}>Cover and dress</Button>
        <Button disabled={stacks('x')} title={stacks('x') ? 'Some would stand on the same spot' : undefined} onClick={() => run('arrange.alignY')}>Line up side to side</Button>
        <Button disabled={stacks('y')} title={stacks('y') ? 'Some would stand on the same spot' : undefined} onClick={() => run('arrange.alignX')}>Line up front to back</Button>
        <Button icon="mirror" onClick={() => run('arrange.mirror')}>{show.field.kind === 'floor' ? 'Mirror over center' : `Mirror over the ${yardLines(show.field).find((l) => l.x === 0)?.yard ?? 50}`}</Button>
        <Button onClick={() => editSpots('Flip', (s, i) => ops.mirrorSelection(s, i, ids, c.x))}>Flip in place</Button>
      </div>
      <div className="pair">
        <div className="sp-tool">
          <NumberInput label="Degrees to turn" unit="°" value={turn} min={0} max={360} step={5} onChange={setTurn} />
          <IconButton icon="undo" label={`Turn ${turn}° left`} onClick={() => editSpots('Turn', (s, i) => ops.rotateSelection(s, i, ids, -turn), 'turn')} />
          <IconButton icon="redo" label={`Turn ${turn}° right`} onClick={() => editSpots('Turn', (s, i) => ops.rotateSelection(s, i, ids, turn), 'turn')} />
        </div>
        <div className="sp-tool">
          <NumberInput label="Resize to, percent" unit="%" value={size} min={5} max={500} step={5} onChange={setSize} />
          <Button onClick={() => editSpots('Resize', (s, i) => ops.scaleSelection(s, i, ids, size / 100, size / 100))}>Resize</Button>
        </div>
      </div>
    </section>
  )
}

// ───────────────────────── The move into this set

function IntoSet({ show, index, ids }: Props): ReactNode {
  const set = show.sets[index]!
  const c = compileShow(show)
  const travels = c.travels(index)
  const load = loadOf(show, index, ids)
  const mine = ids.map((id) => travels[c.indexOf.get(id)!]!)
  const heading = sharedHeading(mine.map((t) => t.from), mine.map((t) => t.to))
  const facts: [string, ReactNode][] = []
  if (load.moving) {
    const far = Math.round(load.farthest * 10) / 10
    const near = Math.round(load.nearest * 10) / 10
    facts.push(['Distance', ids.length > 1 && near !== far ? `${near} to ${stepsWords(far)}` : stepsWords(far)])
    const limit = show.limits.minStepsToFive
    facts.push([ids.length > 1 ? 'Biggest step' : 'Step size', <span className="sp-stride" data-level={load.biggestStep < 4.99 ? 'stop' : load.biggestStep < limit - 0.01 ? 'look' : undefined}>{strideWords(load.biggestStep)}{ids.length > 1 && load.who ? `, ${ops.labelOf(show, show.performers[c.indexOf.get(load.who)!]!)}` : ''}</span>])
    facts.push(['Direction', heading === null ? 'Different ways' : `Toward ${directionWords(heading)}`])
  }
  return (
    <Block title={`Into set ${set.name}`} aside={plural(set.counts, 'count')}>
      {facts.length ? <Facts items={facts} /> : <p className="quiet-text">{ids.length === 1 ? 'Stands still' : 'They all stand still'} into this set.</p>}
      <MoveKinds show={show} index={index} ids={ids} />
      <Timing show={show} index={index} ids={ids} onChange={(label, timing) => edit(label, (s, i) => setTiming(s, i, ids, timing), 'timing')} />
    </Block>
  )
}

// ───────────────────────── Easiest paths

const MODES: { value: AssignMode; label: string; help: string }[] = [
  { value: 'easy', label: 'Nobody bumps', help: 'Keeps paths clear of each other first, then keeps the longest walk short.' },
  { value: 'fair', label: 'Nobody walks far', help: 'Makes the longest walk as short as it can be.' },
  { value: 'smooth', label: 'Shortest overall', help: 'Least walking added up, with the fewest crossings.' },
  { value: 'order', label: 'Keep neighbors', help: 'People stay beside the people they stood beside.' },
]

interface Cost { walk: number; total: number; step: number; hits: number; nextStep: number; nextHits: number }
const costOf = (show: Show, index: number, ids: PerformerId[]): Cost => {
  const into = loadOf(show, index, ids)
  const out = index + 1 < show.sets.length ? loadOf(show, index + 1, ids) : null
  return { walk: into.farthest, total: allTheWalking(show, index, ids), step: into.biggestStep, hits: pairsTooClose(show, index, ids), nextStep: out?.biggestStep ?? Infinity, nextHits: pairsTooClose(show, index + 1, ids) }
}

function EasiestPaths({ index, ids }: { index: number; ids: PerformerId[] }): ReactNode {
  return <Block title="Find the easiest paths" fold>{() => <Paths index={index} ids={ids} />}</Block>
}

function Paths({ index, ids }: { index: number; ids: PerformerId[] }): ReactNode {
  const show = useSettledShow()
  const [mode, setMode] = useState<AssignMode>('easy')
  const [within, setWithin] = useState(true)
  const [onward, setOnward] = useState(false)
  const [plan, setPlan] = useState<{ base: Show; next: Show; before: Cost; after: Cost } | null>(null)
  const later = index < show.sets.length - 1
  useEffect(() => {
    // Large groups take a moment to match up, so the panel paints first.
    const timer = window.setTimeout(() => {
      if (!show.sets[index]) return
      const next = bestPaths(show, index, ids, { mode, withinSections: within, onward: onward && later })
      setPlan({ base: show, next, before: costOf(show, index, ids), after: costOf(next, index, ids) })
    }, 40)
    return () => window.clearTimeout(timer)
  }, [show, index, ids, mode, within, onward, later])

  const same = !!plan && plan.next === plan.base
  const row = (name: string, a: ReactNode, b: ReactNode, better: number): ReactNode => (
    <tr><th scope="row">{name}</th><td>{a}</td><td data-better={better > 0 ? 'yes' : better < 0 ? 'no' : undefined}>{same ? a : b}</td></tr>
  )
  return (
    <>
      <p className="quiet-text">The picture stays the same. Only who stands where changes.</p>
      <Select label="What matters most" value={mode} options={MODES} onChange={setMode} />
      <p className="quiet-text">{MODES.find((m) => m.value === mode)!.help}</p>
      <Field label="Only trade within a section" row><Switch label="Only trade within a section" on={within} onChange={setWithin} /></Field>
      {later && <Field label="Keep the trades in later sets" row><Switch label="Keep the trades in later sets" on={onward} onChange={setOnward} /></Field>}
      {plan && (
        <table className="sp-compare">
          <thead><tr><td /><th scope="col">Now</th><th scope="col">After</th></tr></thead>
          <tbody>
            {mode === 'smooth' && row('Walking in all', stepsWords(Math.round(plan.before.total)), stepsWords(Math.round(plan.after.total)), plan.before.total - plan.after.total)}
            {row('Longest walk', stepsWords(Math.round(plan.before.walk * 10) / 10), stepsWords(Math.round(plan.after.walk * 10) / 10), plan.before.walk - plan.after.walk)}
            {row('Biggest step', strideWords(plan.before.step), strideWords(plan.after.step), plan.after.step - plan.before.step || 0)}
            {row('Pairs too close', plan.before.hits, plan.after.hits, plan.before.hits - plan.after.hits)}
            {(Math.abs(8 / plan.before.nextStep - 8 / plan.after.nextStep) > 0.01 || plan.before.nextHits !== plan.after.nextHits) && (
              <>
                <tr className="sp-then"><th scope="rowgroup" colSpan={3}>Then into set {show.sets[index + 1]?.name}</th></tr>
                {row('Biggest step', strideWords(plan.before.nextStep), strideWords(plan.after.nextStep), plan.after.nextStep - plan.before.nextStep || 0)}
                {row('Pairs too close', plan.before.nextHits, plan.after.nextHits, plan.before.nextHits - plan.after.nextHits)}
              </>
            )}
          </tbody>
        </table>
      )}
      <Button look="primary" icon="shuffle" wide disabled={!plan || same} onClick={() => plan && editSpots('Find the easiest paths', (s, i) => bestPaths(s, i, ids, { mode, withinSections: within, onward: onward && later }))}>
        {!plan ? 'Working it out' : same ? 'Already the easiest paths' : 'Use these paths'}
      </Button>
      {same && within && plan.before.hits > 0 && <p className="quiet-text">Trading inside a section cannot clear the {plural(plan.before.hits, 'pair')} left. Turn off “Only trade within a section” to try more.</p>}
    </>
  )
}

// ───────────────────────── Facing

/** Laid out as on the chart: the audience is at the bottom. */
const PAD: (number | null)[] = [225, 180, 135, 270, null, 90, 315, 0, 45]

function Facing({ show, index, ids }: Props): ReactNode {
  const [onward, setOnward] = useState(false)
  const facings = show.sets[index]!.facings
  const all = new Set(ids.map((id) => facings[id] ?? 0))
  const now = all.size === 1 ? [...all][0]! : null
  const later = index < show.sets.length - 1
  const face = (deg: number): void => edit('Change facing', (s, i) => ops.setFacing(s, i, ids, deg, onward && later), 'facing')
  const onKey = (e: KeyboardEvent<HTMLElement>): void => {
    const by = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 45 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -45 : 0
    if (!by) return
    e.preventDefault()
    e.stopPropagation()
    const deg = (((Math.round((now ?? 0) / 45) * 45 + by) % 360) + 360) % 360
    face(deg)
    e.currentTarget.querySelector<HTMLElement>(`[data-deg='${deg}']`)?.focus()
  }
  return (
    <Block title="Facing" fold aside={now === null ? 'Mixed' : `Toward ${directionWords(now)}`}>
      <div className="sp-facing">
        <div className="sp-pad" role="radiogroup" aria-label="Facing" onKeyDown={onKey}>
          {PAD.map((deg, i) => deg === null ? <span key={i} aria-hidden="true" /> : (
            <button key={i} type="button" role="radio" data-deg={deg} aria-checked={now === deg} aria-label={`Face ${directionWords(deg)}`} title={`Face ${directionWords(deg)}`} tabIndex={now === deg || (deg === 0 && (now === null || now % 45 !== 0)) ? 0 : -1} onClick={() => face(deg)}>
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" style={{ transform: `rotate(${-deg}deg)` }}><path d="M8 2v11M3.8 8.8 8 13l4.2-4.2" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
          ))}
        </div>
        <div className="grow sp-stack">
          <Field label="Degrees, turning to side 2"><NumberInput label="Facing in degrees" unit="°" value={now} step={15} onChange={face} /></Field>
          {later && <Field label="From here on" row><Switch label="Change facing in every later set too" on={onward} onChange={setOnward} /></Field>}
        </div>
      </div>
    </Block>
  )
}

// ───────────────────────── The same people in other sets

function OtherSets({ show, index, ids }: Props): ReactNode {
  const later = show.sets.slice(index + 1)
  const [until, setUntil] = useState('')
  const [onward, setOnward] = useState(true)
  const last = later.some((s) => s.id === until) ? until : (later[0]?.id ?? '')
  const set = show.sets[index]!
  const they = ids.length === 1 ? 'this spot' : 'these spots'
  if (show.sets.length < 2) return null
  return (
    <Block title={ids.length === 2 ? 'Swap and other sets' : 'Other sets'} fold>
      {ids.length === 2 && (
        <div className="sp-stack">
          {later.length > 0 && <Field label="Swap in every later set too" row><Switch label="Swap in every later set too" on={onward} onChange={setOnward} /></Field>}
          <Button icon="swap" wide onClick={() => editSpots('Swap', (s, i) => ops.swapPerformers(s, i, ids[0]!, ids[1]!, onward))}>Swap these two</Button>
        </div>
      )}
      {index > 0 && <Button icon="undo" wide onClick={() => editSpots('Hold from last set', (s, i) => ops.copyPositionsTo(s, i - 1, [i], ids))}>Stay where they were in set {show.sets[index - 1]!.name}</Button>}
      {later.length > 0 && (
        <div className="sp-row">
          <Field label={`Hold ${they} through`}><Select label="Hold through set" value={last} options={later.map((s) => ({ value: s.id, label: `Set ${s.name}` }))} onChange={setUntil} /></Field>
          <Button icon="lock" onClick={() => {
            const to = show.sets.findIndex((s) => s.id === last)
            edit('Hold spots', (s, i) => ops.copyPositionsTo(s, i, Array.from({ length: to - i }, (_, k) => i + 1 + k), ids))
            useStore.getState().toast(`Held from set ${set.name} through set ${show.sets[to]!.name}.`, 'good')
          }}>Hold</Button>
        </div>
      )}
    </Block>
  )
}
