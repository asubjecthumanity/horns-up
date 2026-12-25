/** Repairs the app can offer for a problem. Each one is tried out first and only offered when it helps. */
import { reassignSet } from './assign'
import { setTiming, spreadOut } from './arrange'
import { problemsInto, strideOf, type Problem } from './checks'
import { resizeSet } from './counts'
import { compileShow } from './motion'
import * as ops from './ops'
import type { PerformerId, Show } from './types'
import { labelWords, plural } from './words'

export interface Fix {
  label: string
  /** What Undo calls it. */
  undo: string
  result: Show
  /** Said once it is done, when something else changed too. */
  done?: string
}

/** How bad a move is: things that cannot be marched count for much more. */
const trouble = (show: Show, index: number): number =>
  problemsInto(show, index).reduce((n, p) => n + (p.level === 'stop' ? 4 : 1), 0)

/** A trade changes the move after this one too, so both are weighed. */
const around = (show: Show, index: number): number => trouble(show, index) + trouble(show, index + 1)

/** Trades spots within sections if that leaves fewer problems; null when nothing helps. */
export function easierPaths(show: Show, index: number): Show | null {
  if (index < 1) return null
  const everyone = show.performers.map((p) => p.id)
  let best: Show | null = null
  let least = around(show, index)
  for (const onward of [false, true])
    for (const mode of ['easy', 'fair', 'smooth'] as const) {
      const next = reassignSet(show, index, everyone, { mode, withinSections: true, onward })
      const t = around(next, index)
      if (t < least) {
        best = next
        least = t
      }
    }
  return best
}

/** Fewest counts for this move that keep every step within its limit, or null when it already does. */
export function countsNeeded(show: Show, index: number): number | null {
  const c = compileShow(show)
  const set = show.sets[index]
  if (!set || index < 1) return null
  let need = set.counts
  for (const p of problemsInto(show, index)) {
    if (p.kind !== 'bigStep' && p.kind !== 'tooFast') continue
    const k = c.indexOf.get(p.performerIds[0]!)!
    const person = show.performers[k]!
    const t = c.travels(index)[k]!
    const { backwards } = strideOf(t, show.sets[index - 1]!.facings[person.id] ?? 0)
    const limit = backwards ? Math.max(show.limits.minStepsToFiveBack, person.minStepsToFive ?? 0) : (person.minStepsToFive ?? show.limits.minStepsToFive)
    need = Math.max(need, Math.ceil((t.pace * (t.arrive - t.leave) * limit) / 8 - 1e-6) + t.leave + (set.counts - t.arrive))
  }
  if (need <= set.counts) return null
  // Sets that sit on whole bars stay on whole bars.
  return set.counts % 4 === 0 ? Math.ceil(need / 4) * 4 : Math.ceil(need)
}

/** One person waits, or gets there early, so two paths no longer meet. */
function stagger(show: Show, p: Problem): Fix | null {
  const i = p.setIndex
  const set = show.sets[i]!
  const before = trouble(show, i)
  for (const key of ['delay', 'early'] as const)
    for (let by = 1; by <= Math.min(4, set.counts / 2); by++)
      for (const id of p.performerIds) {
        if (set.moves.some((m) => m.performerIds.includes(id) && (m.kind === 'gate' || m.kind === 'follow'))) continue
        const result = setTiming(show, i, [id], { [key]: by })
        if (trouble(result, i) < before && !problemsInto(result, i).some((q) => q.key === p.key))
          return { label: `${labelWords(show, [id])} ${key === 'delay' ? `waits ${plural(by, 'count')}` : `arrives ${plural(by, 'count')} early`}`, undo: key === 'delay' ? 'Wait' : 'Arrive early', result }
      }
  return null
}

function apart(show: Show, p: Problem): Fix | null {
  const result = spreadOut(show, p.setIndex, p.performerIds)
  return around(result, p.setIndex) < around(show, p.setIndex) ? { label: 'Spread them 2 steps apart', undo: 'Spread out', result } : null
}

function ontoField(show: Show, p: Problem): Fix {
  const { field } = show
  const half = field.width / 2 + field.endZone
  const set = show.sets[p.setIndex]!
  const spots = Object.fromEntries(p.performerIds.map((id: PerformerId) => {
    const q = set.positions[id]!
    return [id, { x: Math.max(-half, Math.min(half, q.x)), y: Math.max(0, Math.min(field.depth, q.y)) }]
  }))
  return { label: 'Bring them to the edge of the field', undo: 'Bring onto field', result: ops.setPositions(show, p.setIndex, spots) }
}

/** More counts for the move, with every later set sliding back to make room. */
export function moreCounts(show: Show, index: number): Fix | null {
  const counts = countsNeeded(show, index)
  const set = show.sets[index]
  if (!counts || !set || counts > set.counts * 4) return null
  const later = index < show.sets.length - 1
  return {
    label: `Give it ${counts} counts`,
    undo: 'Change counts',
    result: resizeSet(show, index, counts),
    done: `Set ${set.name} now has ${counts} counts.${later ? ` Everything after it moves ${plural(counts - set.counts, 'count')} later.` : ''}`,
  }
}

export function fixesFor(show: Show, p: Problem): Fix[] {
  const paths = (): Fix | null => {
    const result = easierPaths(show, p.setIndex)
    return result && { label: 'Find easier paths', undo: 'Find easier paths', result, done: 'People in the same section traded spots. The picture is unchanged.' }
  }
  const offers: (Fix | null)[] =
    p.kind === 'bigStep' || p.kind === 'tooFast' ? [paths(), moreCounts(show, p.setIndex)]
    : p.kind === 'collision' ? [paths(), stagger(show, p), apart(show, p)]
    : p.kind === 'sameSpot' ? [apart(show, p)]
    : p.kind === 'offField' ? [ontoField(show, p)]
    : [p.propId ? { label: 'People may stand on it', undo: 'Allow people on prop', result: ops.updateProp(show, p.propId, { walkable: true }) } : null]
  return offers.filter((f) => f !== null)
}
