import type { DrillSet, FollowMove, Id, Move, Performer, PerformerId, Pt, Show } from './types'
import { dist, headingOf, lerp, makeTrack, rotate, smoothPath, trackAt, trackNear, trackSlice, turnBetween, type Track } from './geometry'

/** Where every set falls on the running count. */
export interface SetSpan {
  index: number
  /** Count at which the move into this set begins. */
  start: number
  /** Count at which everyone has arrived. */
  arrive: number
  /** Count at which the hold ends and the next move begins. */
  end: number
}

export function setSpans(sets: readonly Pick<DrillSet, 'counts' | 'hold'>[]): SetSpan[] {
  let at = 0
  return sets.map((s, index) => {
    const start = at
    const arrive = start + s.counts
    at = arrive + s.hold
    return { index, start, arrive, end: at }
  })
}

export const totalCounts = (sets: readonly DrillSet[]): number => sets.reduce((n, s) => n + s.counts + s.hold, 0)

/** The set being marched into, or held, at this count. Arrival belongs to the set itself. */
export function setIndexAt(spans: SetSpan[], count: number): number {
  for (let i = 0; i < spans.length; i++) if (count < spans[i]!.end - 1e-9) return i
  return Math.max(0, spans.length - 1)
}

/** One performer's path into one set. */
export interface Travel {
  from: Pt
  to: Pt
  /** Counts after the set starts at which this person steps off and arrives. */
  leave: number
  arrive: number
  /** Ground covered, in steps. */
  length: number
  /** Fastest stretch, in steps of ground per count. 1 = 8-to-5. */
  pace: number
  at: (t: number) => Pt
  straight: boolean
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v)

/** How far off the line a dot may be and still count as standing on it: under a tenth of the finest printed step. */
const ON_LINE = 0.05

export interface FollowLine {
  /** Tail (last follower), through the leader, to the end of the leader's route. */
  track: Track
  /** How far along the track each person starts, leader first. */
  starts: number[]
  /** Ground the leader covers. */
  travel: number
}

/** The ground a follow-the-leader walks, from where its people stand now. */
export function followTrack(line: Pt[], { path, smooth, trail }: Pick<FollowMove, 'path' | 'smooth' | 'trail'>): FollowLine {
  const leader = line[0]!
  const route = path.slice(1)
  const points: Pt[] = []
  const starts = new Array<number>(line.length).fill(0)
  let s = 0
  const step = (p: Pt): void => {
    if (points.length) s += dist(points.at(-1)!, p)
    points.push(p)
  }
  // Between two people who still stand on the old trail the line keeps its bends; anyone since moved is walked to directly.
  const ground = trail && trail.length > 1 ? makeTrack(trail) : null
  let behind: number | null = null
  for (let i = line.length - 1; i >= 0; i--) {
    const spot: { s: number; off: number } | null = ground ? trackNear(ground, line[i]!, behind ?? 0, ON_LINE) : null
    const here: number | null = spot && spot.off <= ON_LINE ? spot.s : null
    if (ground && behind !== null && here !== null) trackSlice(ground, behind, here).slice(1, -1).forEach(step)
    step(line[i]!)
    starts[i] = s
    behind = here
  }
  // The line everyone already stands on stays as it is; only the leader's route is rounded.
  points.push(...(smooth && route.length > 1 ? smoothPath([leader, ...route]).slice(1) : route))
  const track = makeTrack(points)
  return { track, starts, travel: Math.max(0, track.total - s) }
}

/**
 * Whether a drawn path reads as a curve. A sharp turn was meant as a corner, and rounding one would swing the line
 * outside the ground that was clicked.
 */
export function isGentle(path: Pt[]): boolean {
  for (let i = 2; i < path.length; i++) {
    const [a, b, c] = [path[i - 2]!, path[i - 1]!, path[i]!]
    if (Math.abs(turnBetween(headingOf(b.x - a.x, b.y - a.y), headingOf(c.x - b.x, c.y - b.y))) > 50) return false
  }
  return path.length > 2
}

/**
 * The stretch of the line one person covers. Their dot decides where they stop: if it is on the line they never leave
 * the line, even when the set before has changed and the walk is longer or shorter than it was drawn. `off` is what is
 * left over for a dot that was moved off the line by hand.
 */
export function followStretch(f: FollowLine, order: number, to: Pt): { from: number; to: number; off: Pt } {
  const from = f.starts[order] ?? 0
  const end = trackNear(f.track, to, from, ON_LINE, from + f.travel).s
  const p = trackAt(f.track, end)
  return { from, to: end, off: { x: to.x - p.x, y: to.y - p.y } }
}

/** Where a move leaves everyone when nothing else changes their spot. Only for moves that decide it themselves. */
export function naturalEnds(move: Move, before: Record<PerformerId, Pt>): Record<PerformerId, Pt> | null {
  if (move.kind === 'gate') {
    const out: Record<PerformerId, Pt> = {}
    for (const id of move.performerIds) if (before[id]) out[id] = rotate(before[id]!, move.pivot, move.degrees)
    return out
  }
  if (move.kind === 'follow') {
    const ids = move.performerIds.filter((id) => before[id])
    if (!ids.length) return {}
    const { track, starts, travel } = followTrack(ids.map((id) => before[id]!), move)
    const out: Record<PerformerId, Pt> = {}
    ids.forEach((id, i) => (out[id] = trackAt(track, starts[i]! + travel)))
    return out
  }
  return null
}

function window(move: Move | undefined, order: number, counts: number): [number, number] {
  let leave = Math.max(0, (move?.delay ?? 0) + (move?.ripple ?? 0) * order)
  let arrive = counts - Math.max(0, move?.early ?? 0)
  if (leave > counts - 1) leave = Math.max(0, counts - 1)
  if (arrive < leave + 1) arrive = Math.min(counts, leave + 1)
  return [leave, arrive]
}

export function travelsInto(prev: DrillSet | undefined, set: DrillSet, ids: readonly PerformerId[]): Travel[] {
  const moveOf = new Map<PerformerId, { move: Move; order: number }>()
  for (const move of set.moves) move.performerIds.forEach((id, order) => moveOf.set(id, { move, order }))
  const follows = new Map<Id, FollowLine & { ids: PerformerId[] }>()

  return ids.map((id): Travel => {
    const to = set.positions[id] ?? prev?.positions[id] ?? { x: 0, y: 0 }
    const from = prev?.positions[id] ?? to
    const hit = moveOf.get(id)
    const move = hit?.move
    const [leave, arrive] = window(move, hit?.order ?? 0, set.counts)
    const span = arrive - leave
    const progress = (t: number): number => (span > 0 ? clamp01((t - leave) / span) : t >= arrive ? 1 : 0)
    const make = (length: number, at: (u: number) => Pt, straight = false, pace?: number): Travel => ({
      from,
      to,
      leave,
      arrive,
      length,
      pace: pace ?? (span > 0 ? length / span : length > 1e-6 ? Infinity : 0),
      at: (t) => at(progress(t)),
      straight,
    })
    const straight = (): Travel => make(dist(from, to), (u) => lerp(from, to, u), true)

    if (!move || move.kind === 'straight' || !prev) return straight()

    if (move.kind === 'curve') {
      const d = dist(from, to)
      if (d < 1e-6 || Math.abs(move.bend) < 1e-6) return straight()
      const nx = -(to.y - from.y) / d
      const ny = (to.x - from.x) / d
      const c = { x: (from.x + to.x) / 2 + nx * 2 * move.bend, y: (from.y + to.y) / 2 + ny * 2 * move.bend }
      const pts: Pt[] = []
      for (let k = 0; k <= 32; k++) {
        const u = k / 32
        pts.push(lerp(lerp(from, c, u), lerp(c, to, u), u))
      }
      const track = makeTrack(pts)
      return make(track.total, (u) => trackAt(track, u * track.total))
    }

    if (move.kind === 'gate') {
      const natural = rotate(from, move.pivot, move.degrees)
      const drift = { x: to.x - natural.x, y: to.y - natural.y }
      const at = (u: number): Pt => {
        const p = rotate(from, move.pivot, move.degrees * u)
        return { x: p.x + drift.x * u, y: p.y + drift.y * u }
      }
      return make(sampledLength(at), at)
    }

    if (move.kind === 'follow') {
      let f = follows.get(move.id)
      if (!f) {
        const members = move.performerIds.filter((m) => prev.positions[m])
        f = { ...followTrack(members.map((m) => prev.positions[m]!), move), ids: members }
        follows.set(move.id, f)
      }
      const { track } = f
      const walk = followStretch(f, f.ids.indexOf(id), to)
      const at = (u: number): Pt => {
        const p = trackAt(track, walk.from + (walk.to - walk.from) * u)
        return { x: p.x + walk.off.x * u, y: p.y + walk.off.y * u }
      }
      return make(sampledLength(at), at)
    }

    // waypoints
    const stops = (move.stops[id] ?? [])
      .filter((s) => s.count > 0 && s.count < set.counts)
      .sort((a, b) => a.count - b.count)
    if (!stops.length) return straight()
    const legs = [{ count: leave, at: from }, ...stops.filter((s) => s.count > leave && s.count < arrive), { count: arrive, at: to }]
    let length = 0
    let pace = 0
    for (let i = 1; i < legs.length; i++) {
      const d = dist(legs[i - 1]!.at, legs[i]!.at)
      length += d
      pace = Math.max(pace, d / Math.max(1e-6, legs[i]!.count - legs[i - 1]!.count))
    }
    const travel = make(length, () => to, false, pace)
    travel.at = (t) => {
      if (t <= leave) return from
      for (let i = 1; i < legs.length; i++) {
        const a = legs[i - 1]!
        const b = legs[i]!
        if (t <= b.count) return lerp(a.at, b.at, (t - a.count) / (b.count - a.count))
      }
      return to
    }
    return travel
  })
}

function sampledLength(at: (u: number) => Pt): number {
  let n = 0
  let last = at(0)
  for (let k = 1; k <= 32; k++) {
    const p = at(k / 32)
    n += dist(last, p)
    last = p
  }
  return n
}

/** A show ready to be played: ask for any count, get everyone's spot. */
export interface Compiled {
  show: Show
  ids: PerformerId[]
  indexOf: Map<PerformerId, number>
  spans: SetSpan[]
  total: number
  /** Travels into set i, in performer order. */
  travels: (setIndex: number) => Travel[]
  /** Writes x, y, facing for every performer into `out` (length = 3 × performers). */
  frame: (count: number, out?: Float64Array) => Float64Array
  at: (performer: PerformerId, count: number) => Pt
}

const travelCache = new WeakMap<DrillSet, { prev: DrillSet | undefined; performers: readonly Performer[]; travels: Travel[] }>()
let lastCompiled: Compiled | null = null

export function compileShow(show: Show): Compiled {
  if (lastCompiled && lastCompiled.show.sets === show.sets && lastCompiled.show.performers === show.performers) {
    return lastCompiled.show === show ? lastCompiled : (lastCompiled = { ...lastCompiled, show })
  }
  const ids = show.performers.map((p) => p.id)
  const indexOf = new Map(ids.map((id, i) => [id, i]))
  const spans = setSpans(show.sets)
  const sets = show.sets
  const performers = show.performers

  const travels = (i: number): Travel[] => {
    const set = sets[i]
    if (!set) return []
    const prev = sets[i - 1]
    const hit = travelCache.get(set)
    if (hit && hit.prev === prev && hit.performers === performers) return hit.travels
    const made = travelsInto(prev, set, ids)
    travelCache.set(set, { prev, performers, travels: made })
    return made
  }

  const frame = (count: number, out: Float64Array = new Float64Array(ids.length * 3)): Float64Array => {
    const i = setIndexAt(spans, count)
    const span = spans[i]
    const set = sets[i]
    if (!span || !set) return out
    const prev = sets[i - 1]
    const list = travels(i)
    const t = Math.max(0, count - span.start)
    for (let k = 0; k < ids.length; k++) {
      const p = list[k]!.at(t)
      const id = ids[k]!
      const f0 = prev?.facings[id] ?? (prev ? 0 : (set.facings[id] ?? 0))
      const f1 = set.facings[id] ?? 0
      // People turn on the last count of the move.
      const turn = set.counts <= 0 ? 1 : clamp01(t - (set.counts - 1))
      out[k * 3] = p.x
      out[k * 3 + 1] = p.y
      out[k * 3 + 2] = f0 === f1 ? f1 : (f0 + turnBetween(f0, f1) * turn + 360) % 360
    }
    return out
  }

  const at = (id: PerformerId, count: number): Pt => {
    const k = indexOf.get(id)
    const i = setIndexAt(spans, count)
    if (k === undefined || !spans[i]) return { x: 0, y: 0 }
    return travels(i)[k]!.at(Math.max(0, count - spans[i]!.start))
  }

  const compiled: Compiled = { show, ids, indexOf, spans, total: spans.at(-1)?.end ?? 0, travels, frame, at }
  lastCompiled = compiled
  return compiled
}

/** Props slide from set to set alongside the people, turning the short way round. */
export function propAt(show: Show, compiled: Compiled, id: string, count: number, setIndex: number): (Pt & { rotation: number }) | null {
  const to = show.sets[setIndex]?.props[id]
  if (!to || to.hidden) return null
  const from = show.sets[setIndex - 1]?.props[id]
  const span = compiled.spans[setIndex]!
  const u = span.arrive > span.start ? Math.max(0, Math.min(1, (count - span.start) / (span.arrive - span.start))) : 1
  if (!from || from.hidden || u >= 1) return to
  return { x: from.x + (to.x - from.x) * u, y: from.y + (to.y - from.y) * u, rotation: from.rotation + turnBetween(from.rotation, to.rotation) * u }
}
