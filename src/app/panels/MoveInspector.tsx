import { useState, type ReactNode } from 'react'
import { editMove, fitFollow, followLoad, loadOf, moveStop, removeStop, reverseFollow, rippleOrder, setTiming, type RippleOrder, type Timing as Times } from '@core/arrange'
import { coordinateOf, shortCoordinate } from '@core/coords'
import { resizeSet } from '@core/counts'
import { centroid, dist, samePt } from '@core/geometry'
import { newId } from '@core/ids'
import { compileShow } from '@core/motion'
import * as ops from '@core/ops'
import type { CurveMove, FollowMove, GateMove, Move, PerformerId, Pt, Show, WaypointMove } from '@core/types'
import { describeMove, labelWords, MOVE_NAMES, peopleWords, plural, stepsWords, strideWords } from '@core/words'
import { useSettings } from '@app/state/settings'
import { useStore } from '@app/state/store'
import { Button, Field, IconButton, NumberInput, Segmented, Select, Switch } from '@app/ui/kit'
import { edit } from './actions'
import { Block, Facts } from './parts'

interface Props { show: Show; index: number }

// ───────────────────────── The groups that do something other than walk straight

export function MoveList({ show, index, selected }: Props & { selected: string | null }): ReactNode {
  const set = show.sets[index]!
  if (!index || !set.moves.length) return null
  return (
    <Block title={`Special moves into set ${set.name}`}>
      <ul className="sp-list">
        {set.moves.map((m) => (
          <li key={m.id}>
            <button type="button" className="sp-row-btn" aria-pressed={m.id === selected} onClick={() => useStore.getState().setUi({ selection: m.performerIds, selectedMoveId: m.id, selectedFormId: null, selectedPropId: null, tool: 'select' })}>
              <b>{MOVE_NAMES[m.kind]}</b>
              <span>{peopleWords(show, m.performerIds, 2)}</span>
              <span className="quiet-text">{describeMove(show, set, m)}</span>
            </button>
          </li>
        ))}
      </ul>
    </Block>
  )
}

// ───────────────────────── Giving people a way in

/** Straight, curve, follow, gate. The last two are drawn on the field, so they hand over to their tool. */
export function MoveKinds({ show, index, ids }: Props & { ids: PerformerId[] }): ReactNode {
  const tool = useStore((s) => s.tool)
  const set = show.sets[index]!
  const kinds = new Set(ids.map((id) => set.moves.find((m) => m.performerIds.includes(id))?.kind ?? 'straight'))
  const now = kinds.size === 1 ? [...kinds][0]! : null
  const pick = (kind: 'straight' | 'curve'): void => {
    if (kind === now) return
    if (kind === 'straight') return edit('Walk straight', (s, i) => ops.putMove(s, i, { id: newId('move'), kind, performerIds: ids }))
    const id = newId('move')
    const bend = Math.max(2, Math.round(loadOf(show, index, ids).farthest * 0.15))
    edit('Curve', (s, i) => ops.putMove(s, i, { id, kind, performerIds: ids, bend }))
    useStore.getState().setUi({ selectedMoveId: id, selectedFormId: null })
  }
  const draw = (t: 'follow' | 'gate'): void => useStore.getState().setUi({ tool: tool === t ? 'select' : t })
  return (
    <div className="sp-kinds" role="group" aria-label="Way into this set">
      <button type="button" aria-pressed={now === 'straight'} onClick={() => pick('straight')}>Straight</button>
      <button type="button" aria-pressed={now === 'curve'} onClick={() => pick('curve')}>Curve</button>
      <button type="button" aria-pressed={tool === 'follow' || now === 'follow'} disabled={ids.length < 2} title="Follow the leader: draw the path on the field" onClick={() => draw('follow')}>Follow</button>
      <button type="button" aria-pressed={tool === 'gate' || now === 'gate'} title="Gate: click the pivot on the field, then swing" onClick={() => draw('gate')}>Gate</button>
    </div>
  )
}

const RIPPLES: { value: RippleOrder; label: string }[] = [
  { value: 'side1', label: 'From side 1' },
  { value: 'side2', label: 'From side 2' },
  { value: 'front', label: 'From the front' },
  { value: 'back', label: 'From the back' },
  { value: 'middle', label: 'From the middle out' },
  { value: 'ends', label: 'From the ends in' },
]

/** When people step off and arrive. */
export function Timing({ show, index, ids, onChange }: Props & { ids: PerformerId[]; onChange: (label: string, t: Times) => void }): ReactNode {
  const set = show.sets[index]!
  const moves = ids.map((id) => set.moves.find((m) => m.performerIds.includes(id)))
  const value = (key: keyof Times): number | null => {
    const all = new Set(moves.map((m) => m?.[key] ?? 0))
    return all.size === 1 ? [...all][0]! : null
  }
  const chosen = new Set(ids)
  const tied = new Set(moves.filter((m) => m?.kind === 'gate' || m?.kind === 'follow').flatMap((m) => m!.performerIds.filter((id) => !chosen.has(id))))
  const shared = new Set(moves).size === 1 ? moves[0] : undefined
  const from = show.sets[index - 1]!.positions
  const ripple = value('ripple')
  const runs = shared && RIPPLES.find((r) => rippleOrder(shared.performerIds, from, r.value).every((id, i) => id === shared.performerIds[i]))?.value
  return (
    <>
      <div className={ids.length > 1 ? 'triple' : 'pair'}>
        <Field label="Wait first"><NumberInput label="Counts to wait before stepping off" value={value('delay')} min={0} max={set.counts - 1} onChange={(delay) => onChange('Wait', { delay })} /></Field>
        <Field label="Arrive early"><NumberInput label="Counts to arrive early by" value={value('early')} min={0} max={set.counts - 1} onChange={(early) => onChange('Arrive early', { early })} /></Field>
        {ids.length > 1 && <Field label="Ripple"><NumberInput label="Counts between one person stepping off and the next" value={ripple} min={0} max={set.counts} step={0.5} onChange={(r) => onChange('Ripple', { ripple: r })} /></Field>}
      </div>
      {!!ripple && shared && shared.kind !== 'follow' && (
        <Field label="Ripple runs" row><span className="sp-ripple"><Select<RippleOrder> label="Ripple runs" value={runs || ''} options={RIPPLES} onChange={(order) => edit('Ripple order', (s, i) => editInPlace(s, i, shared.id, (m) => ({ ...m, performerIds: rippleOrder(m.performerIds, from, order) })))} /></span></Field>
      )}
      {tied.size > 0 && <p className="quiet-text">{plural(tied.size, 'other person', 'other people')} in the same move will change too.</p>}
    </>
  )
}

/** For changes that cannot alter where anyone ends up, so hand-moved dots stay put. */
const editInPlace = (show: Show, index: number, id: string, f: (m: Move) => Move): Show =>
  ops.mapSet(show, index, (set) => ({ ...set, moves: set.moves.map((m) => (m.id === id ? f(m) : m)) }))

// ───────────────────────── One move

export function MoveInspector({ show, index, move }: Props & { move: Move }): ReactNode {
  const load = loadOf(show, index, move.performerIds)
  const slow = countsFor(show, index, load.farthest, move)
  return (
    <Block title={MOVE_NAMES[move.kind]} aside={peopleWords(show, move.performerIds, 2)}>
      {move.kind === 'curve' && <Curve move={move} />}
      {move.kind === 'follow' && <Follow show={show} index={index} move={move} />}
      {move.kind === 'gate' && <Gate show={show} index={index} move={move} />}
      {move.kind === 'waypoints' && <Stops show={show} index={index} move={move} />}
      {move.kind !== 'follow' && load.moving > 0 && <Facts items={[[move.kind === 'gate' ? 'Outside end' : 'Biggest step', `${strideWords(load.biggestStep)}, ${stepsWords(Math.round(load.farthest * 10) / 10)}`]]} />}
      {slow !== null && <Button wide onClick={() => edit('Change counts', (s, i) => resizeSet(s, i, slow))}>{`Give this set ${slow} counts, for ${strideWords(show.limits.minStepsToFive)}`}</Button>}
      <Timing show={show} index={index} ids={move.performerIds} onChange={(label, timing) => edit(label, (s, i) => setTiming(s, i, move.performerIds, timing), 'timing')} />
      <Button icon="trash" look="quiet" onClick={() => edit('Remove move', (s, i) => ops.removeMove(s, i, move.id))}>Remove, and walk straight</Button>
    </Block>
  )
}

/** Counts that would bring the longest walk back within the limit, on whole bars when the set is; null when it already is. */
function countsFor(show: Show, index: number, steps: number, move: Move): number | null {
  const { counts } = show.sets[index]!
  const waiting = (move.delay ?? 0) + (move.early ?? 0) + (move.ripple ?? 0) * (move.performerIds.length - 1)
  const need = Math.ceil((steps * show.limits.minStepsToFive) / 8 - 0.01 + waiting)
  if (need <= counts || need > counts * 3) return null
  return counts % 4 === 0 ? Math.ceil(need / 4) * 4 : need
}

function Curve({ move }: { move: CurveMove }): ReactNode {
  const set = (bend: number): void => edit('Curve', (s, i) => editMove(s, i, move.id, (m) => ({ ...m, bend }) as CurveMove), 'bend')
  return (
    <div className="sp-row">
      <Field label="Bow at the middle"><NumberInput label="Steps off the straight line at the middle" unit="steps" value={Math.abs(move.bend)} min={0} max={60} step={0.5} onChange={(v) => set(move.bend < 0 ? -v : v)} /></Field>
      <Button onClick={() => set(-move.bend)}>Bow the other way</Button>
    </div>
  )
}

function Follow({ show, index, move }: Props & { move: FollowMove }): ReactNode {
  const { steps, counts } = followLoad(show, index, move)
  const stride = steps > 0 ? (8 * counts) / steps : Infinity
  const [want, setWant] = useState(8)
  return (
    <>
      <Facts items={[
        ['Leader', labelWords(show, move.performerIds.slice(0, 1))],
        ['Path', `${stepsWords(Math.round(steps * 10) / 10)} in ${plural(counts, 'count')}`],
        ['Step size', <span className="sp-stride" data-level={stride < 4.99 ? 'stop' : stride < show.limits.minStepsToFive - 0.01 ? 'look' : undefined}>{strideWords(stride)}</span>],
      ]} />
      <div className="sp-row">
        <Field label="Step size to end on"><NumberInput label="Steps to 5" unit="to 5" value={want} min={4} max={32} step={1} onChange={setWant} /></Field>
        <Button onClick={() => edit('Fit path', (s, i) => fitFollow(s, i, move.id, want))}>{`End at ${want} to 5`}</Button>
      </div>
      <Field label="Round the corners" row><Switch label="Round the corners" on={move.smooth} onChange={(smooth) => edit(smooth ? 'Round corners' : 'Square corners', (s, i) => editMove(s, i, move.id, (m) => ({ ...m, smooth }) as FollowMove))} /></Field>
      <div className="sp-grid2">
        <Button icon="swap" onClick={() => edit('Change leader', (s, i) => reverseFollow(s, i, move.id))}>{`Let ${labelWords(show, move.performerIds.slice(-1))} lead`}</Button>
        <Button icon="follow" onClick={() => useStore.getState().setUi({ tool: 'follow', selection: move.performerIds })}>Draw it again</Button>
      </div>
    </>
  )
}

function Gate({ show, index, move }: Props & { move: GateMove }): ReactNode {
  const from = show.sets[index - 1]!.positions
  const members = move.performerIds.filter((id) => from[id])
  const middle = centroid(members.map((id) => from[id]!))
  const on = members.find((id) => samePt(from[id]!, move.pivot, 0.01))
  const where = on ?? (dist(middle, move.pivot) < 0.01 ? 'middle' : 'spot')
  const people = new Map(show.performers.map((p) => [p.id, p]))
  const set = (patch: Partial<GateMove>): void => edit('Gate', (s, i) => editMove(s, i, move.id, (m) => ({ ...m, ...patch }) as GateMove), 'gate')
  const pivot = (p: Pt): void => set({ pivot: p })
  return (
    <>
      <div className="sp-row">
        <Field label="Turn"><NumberInput label="Degrees" unit="°" value={Math.abs(move.degrees)} min={1} max={1080} step={15} onChange={(v) => set({ degrees: move.degrees < 0 ? -v : v })} /></Field>
        <Segmented label="Direction" value={move.degrees < 0 ? 'left' : 'right'} onChange={(d) => set({ degrees: d === 'left' ? -Math.abs(move.degrees) : Math.abs(move.degrees) })} options={[{ value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }]} />
      </div>
      <Field label="Pivot"><Select label="Pivot" value={where} onChange={(v) => v !== 'spot' && pivot(v === 'middle' ? middle : from[v]!)} options={[
        ...(where === 'spot' ? [{ value: 'spot', label: 'A spot on the field' }] : []),
        { value: 'middle', label: 'Middle of the group' },
        ...members.map((id) => ({ value: id, label: ops.labelOf(show, people.get(id)!) })),
      ]} /></Field>
      <div className="pair">
        <Field label="Pivot, steps across"><NumberInput label="Pivot, steps across" value={move.pivot.x} step={0.5} onChange={(x) => pivot({ ...move.pivot, x })} /></Field>
        <Field label="Pivot, steps back"><NumberInput label="Pivot, steps back" value={move.pivot.y} step={0.5} onChange={(y) => pivot({ ...move.pivot, y })} /></Field>
      </div>
    </>
  )
}

function Stops({ show, index, move }: Props & { move: WaypointMove }): ReactNode {
  const set = show.sets[index]!
  const span = compileShow(show).spans[index]!
  const rounding = useSettings((s) => s.rounding)
  const by = new Map<number, PerformerId[]>()
  for (const [id, list] of Object.entries(move.stops)) for (const s of list) by.set(s.count, [...(by.get(s.count) ?? []), id])
  const stops = [...by].sort((a, b) => a[0] - b[0])
  const one = move.performerIds.length === 1 ? move.performerIds[0]! : null
  // A free count nearest the middle, for the next stop.
  const free = Array.from({ length: set.counts - 1 }, (_, i) => i + 1).filter((c) => !by.has(c)).sort((a, b) => Math.abs(a - set.counts / 2) - Math.abs(b - set.counts / 2))[0]
  const add = (): void => {
    const spots = Object.fromEntries(move.performerIds.map((id) => [id, compileShow(show).at(id, span.start + free!)]))
    edit('Add a stop', (s, i) => {
      const next = ops.addStops(s, i, free!, spots)
      return ops.mapSet(next, i, (x) => ({ ...x, moves: x.moves.map((m) => (m.kind === 'waypoints' && m.performerIds.length === move.performerIds.length && m.performerIds[0] === move.performerIds[0] ? { ...m, id: move.id, delay: move.delay, early: move.early, ripple: move.ripple } : m)) }))
    })
    useStore.getState().goToCount(span.start + free!)
  }
  return (
    <>
      <ul className="sp-list">
        {stops.map(([count, ids]) => (
          <li key={count} className="sp-stop">
            <Field label="Count"><NumberInput label={`Stop on count ${count}. Change the count`} value={count} min={1} max={set.counts - 1} decimals={0} onChange={(v) => edit('Move stop', (s, i) => moveStop(s, i, move.id, count, v), `stop:${move.id}`)} /></Field>
            <button type="button" className="sp-link grow" onClick={() => useStore.getState().goToCount(span.start + count)}>
              {one ? shortCoordinate(coordinateOf(move.stops[one]!.find((s) => s.count === count)!.at, show.field, rounding)) : plural(ids.length, 'person', 'people')}
              <span className="visually-hidden">. Go to this count</span>
            </button>
            <IconButton icon="trash" label={`Remove the stop on count ${count}`} onClick={() => edit('Remove stop', (s, i) => removeStop(s, i, move.id, count))} />
          </li>
        ))}
      </ul>
      <p className="quiet-text">Go to a stop, then drag people on the field to change where they pass through.</p>
      <Button icon="add" disabled={free === undefined} onClick={add}>Add a stop</Button>
    </>
  )
}
