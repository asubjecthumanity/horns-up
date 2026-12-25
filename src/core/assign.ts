/** Who goes where: matching people to spots so nobody walks further than they need to. */
import type { DrillSet, Form, PerformerId, Pt, Show } from './types'
import { dist } from './geometry'
import { formSpots, isClosed } from './forms'
import { readingOrder, readRow } from './rows'

/**
 * Hungarian method (shortest augmenting paths), O(n³). cost[i * n + j] = cost of person i taking spot j.
 * Returns spot index per person.
 */
export function solveAssignment(cost: Float64Array, n: number): Int32Array {
  const u = new Float64Array(n + 1)
  const v = new Float64Array(n + 1)
  const match = new Int32Array(n + 1) // spot → person, 1-based
  const way = new Int32Array(n + 1)
  const minv = new Float64Array(n + 1)
  const used = new Uint8Array(n + 1)
  for (let i = 1; i <= n; i++) {
    match[0] = i
    let j0 = 0
    minv.fill(Infinity)
    used.fill(0)
    do {
      used[j0] = 1
      const i0 = match[j0]!
      let delta = Infinity
      let j1 = 0
      const row = (i0 - 1) * n
      for (let j = 1; j <= n; j++) {
        if (used[j]) continue
        const cur = cost[row + j - 1]! - u[i0]! - v[j]!
        if (cur < minv[j]!) {
          minv[j] = cur
          way[j] = j0
        }
        if (minv[j]! < delta) {
          delta = minv[j]!
          j1 = j
        }
      }
      for (let j = 0; j <= n; j++) {
        if (used[j]) {
          u[match[j]!]! += delta
          v[j]! -= delta
        } else minv[j]! -= delta
      }
      j0 = j1
    } while (match[j0] !== 0)
    do {
      const j1 = way[j0]!
      match[j0] = match[j1]!
      j0 = j1
    } while (j0)
  }
  const out = new Int32Array(n)
  for (let j = 1; j <= n; j++) out[match[j]! - 1] = j - 1
  return out
}

/** Can everyone reach a spot within `limit`? Augmenting-path matching on the allowed pairs, nearest spots first. */
function feasible(d: Float64Array, near: Int32Array[], n: number, limit: number): boolean {
  const owner = new Int32Array(n).fill(-1)
  const seen = new Int32Array(n).fill(-1)
  const tryFrom = (i: number, stamp: number): boolean => {
    const row = near[i]!
    // A free spot in reach saves unseating anyone.
    for (let k = 0; k < n && d[i * n + row[k]!]! <= limit; k++)
      if (owner[row[k]!]! < 0) {
        owner[row[k]!] = i
        return true
      }
    for (let k = 0; k < n && d[i * n + row[k]!]! <= limit; k++) {
      const j = row[k]!
      if (seen[j] === stamp) continue
      seen[j] = stamp
      if (tryFrom(owner[j]!, stamp)) {
        owner[j] = i
        return true
      }
    }
    return false
  }
  for (let i = 0; i < n; i++) if (!tryFrom(i, i)) return false
  return true
}

export type AssignMode =
  /** Nobody brushes past anybody if that can be managed, and then nobody walks far. The one to reach for first. */
  | 'easy'
  /** Smallest total of squared distances. Straight paths rarely cross and never swap head-on. */
  | 'smooth'
  /** Makes the longest walk as short as it can be, then smooths the rest. */
  | 'fair'
  /** Keeps neighbours next to each other, choosing only where the line starts and which way it runs. */
  | 'order'

/** Spot index for each person. `from` and `to` must be the same length. */
export function assign(from: Pt[], to: Pt[], mode: AssignMode, closed = false): number[] {
  const n = from.length
  if (n !== to.length) throw new Error('People and spots must match')
  if (n < 2) return from.map((_, i) => i)
  if (mode === 'order') return keepOrder(from, to, closed)
  if (mode === 'easy') return easiest(from, to)
  const { d, cost } = costs(from, to)
  if (mode === 'smooth') return Array.from(solveAssignment(cost, n))
  return within(d, cost, n, shortestLongest(d, n))
}

function costs(from: Pt[], to: Pt[]): { d: Float64Array; cost: Float64Array } {
  const n = from.length
  const d = new Float64Array(n * n)
  const cost = new Float64Array(n * n)
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const x = dist(from[i]!, to[j]!)
      d[i * n + j] = x
      cost[i * n + j] = x * x
    }
  return { d, cost }
}

/** The shortest that the longest walk can be. */
function shortestLongest(d: Float64Array, n: number): number {
  const near = Array.from({ length: n }, (_, i) => Int32Array.from({ length: n }, (_, j) => j).sort((a, b) => d[i * n + a]! - d[i * n + b]!))
  // Nobody can walk less than the way to their own nearest spot, and every spot needs somebody.
  let least = 0
  for (let i = 0; i < n; i++) {
    let someone = Infinity
    for (let k = 0; k < n; k++) someone = Math.min(someone, d[k * n + i]!)
    least = Math.max(least, someone, d[i * n + near[i]![0]!]!)
  }
  const options = d.filter((x) => x >= least).sort()
  let lo = 0
  let hi = options.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (feasible(d, near, n, options[mid]!)) hi = mid
    else lo = mid + 1
  }
  return options[lo]!
}

/** The smoothest answer in which nobody walks further than `limit`. */
function within(d: Float64Array, cost: Float64Array, n: number, limit: number): number[] {
  let far = 0
  for (const x of d) if (x > far) far = x
  // Large enough to rule a pair out, small enough to keep the arithmetic exact.
  const wall = (far * far + 1) * n
  return Array.from(solveAssignment(cost.map((c, k) => (d[k]! > limit + 1e-9 ? wall : c)), n))
}

/** Closer than this in passing, in steps, and two people brush shoulders. */
const BRUSH = 1

/**
 * Smooth paths keep clear of each other but can send one person a long way; fair paths do the opposite. This looks at
 * both ends and a few answers between, and takes the shortest longest walk among those with the fewest near misses.
 */
function easiest(from: Pt[], to: Pt[]): number[] {
  const n = from.length
  const { d, cost } = costs(from, to)
  const longest = (map: number[]): number => map.reduce((most, j, i) => Math.max(most, d[i * n + j]!), 0)
  const low = shortestLongest(d, n)
  let best = within(d, cost, n, low)
  let bestMisses = nearMisses(from, to, best)
  if (!bestMisses) return best
  const smooth = Array.from(solveAssignment(cost, n))
  const high = longest(smooth)
  // The answers between cost a moment each, and with this many people on one form a moment starts to show.
  for (const u of n > 150 ? [1] : [0.25, 0.5, 0.75, 1]) {
    const map = u === 1 ? smooth : within(d, cost, n, low + (high - low) * u)
    const misses = nearMisses(from, to, map)
    if (misses < bestMisses) {
      best = map
      bestMisses = misses
    }
    if (!misses) break
  }
  return best
}

/** Pairs who come within a shoulder's width when everyone walks straight and arrives together. */
function nearMisses(from: Pt[], to: Pt[], map: number[]): number {
  let count = 0
  for (let i = 0; i < from.length; i++)
    for (let j = i + 1; j < from.length; j++) {
      const px = from[j]!.x - from[i]!.x
      const py = from[j]!.y - from[i]!.y
      const [a, b] = [to[map[i]!]!, to[map[j]!]!]
      const vx = b.x - a.x - px
      const vy = b.y - a.y - py
      const vv = vx * vx + vy * vy
      const u = vv < 1e-12 ? 0 : Math.max(0, Math.min(1, -(px * vx + py * vy) / vv))
      // Starting or ending that close is the picture itself, whoever stands there.
      if (u > 0 && u < 1 && (px + vx * u) ** 2 + (py + vy * u) ** 2 < BRUSH * BRUSH) count++
    }
  return count
}

function keepOrder(from: Pt[], to: Pt[], closed: boolean): number[] {
  const n = from.length
  let best: number[] = []
  let bestCost = Infinity
  for (const flip of [false, true])
    for (let shift = 0; shift < (closed ? n : 1); shift++) {
      const map = from.map((_, i) => {
        const k = (i + shift) % n
        return flip ? n - 1 - k : k
      })
      let c = 0
      for (let i = 0; i < n && c < bestCost; i++) c += dist(from[i]!, to[map[i]!]!) ** 2
      if (c < bestCost) {
        bestCost = c
        best = map
      }
    }
  return best
}

/** Orders people along a form so their walk from the previous set is as easy as possible. */
export function seatOnForm(form: Form, ids: PerformerId[], from: Record<PerformerId, Pt>, mode: AssignMode): Form {
  const blank = { ...form, slots: ids.slice() as (string | null)[] }
  const spots = formSpots(blank)
  const map = assign(ids.map((id, i) => from[id] ?? spots[i]!), spots, mode, isClosed(form))
  const slots: (string | null)[] = new Array(ids.length).fill(null)
  map.forEach((spot, i) => (slots[spot] = ids[i]!))
  return { ...form, slots }
}

export interface ReassignOptions {
  mode: AssignMode
  /** People may only trade with others in their own section, so the instrument picture stays the same. */
  withinSections: boolean
  /** Keep the trades for the rest of the show: later moves stay exactly as they were, with new people walking them. */
  onward?: boolean
}

/** Who should take whose spot in set `index` for the easiest walk from the set before: person → owner of the spot. */
function findTrades(show: Show, index: number, ids: PerformerId[], opts: ReassignOptions): Map<PerformerId, PerformerId> {
  const takes = new Map<PerformerId, PerformerId>()
  const prev = show.sets[index - 1]
  const cur = show.sets[index]
  if (!prev || !cur) return takes
  const sectionOf = new Map(show.performers.map((p) => [p.id, p.sectionId]))
  const groups = new Map<string, PerformerId[]>()
  for (const id of ids) {
    if (!cur.positions[id]) continue
    const key = opts.withinSections ? (sectionOf.get(id) ?? '') : ''
    const g = groups.get(key)
    if (g) g.push(id)
    else groups.set(key, [id])
  }
  for (const g of groups.values()) {
    const at = (set: DrillSet) => (id: PerformerId): Pt => set.positions[id]!
    // Keeping neighbours together only means something when both ends are read as lines.
    const read = (set: DrillSet): PerformerId[] => (opts.mode === 'order' ? readingOrder(g.map(at(set))).map((k) => g[k]!) : g)
    const walkers = read(prev)
    const spots = read(cur)
    const loop = opts.mode === 'order' && !!readRow(spots.map(at(cur)))?.closed
    const map = assign(walkers.map(at(prev)), spots.map(at(cur)), opts.mode, loop)
    walkers.forEach((id, i) => {
      const spot = spots[map[i]!]!
      if (spot !== id) takes.set(id, spot)
    })
  }
  return takes
}

/**
 * Keeps the picture in set `index` exactly as it is but changes who stands where, for the easiest move from the set
 * before. Forms keep their shape; only their slots change hands.
 */
export function reassignSet(show: Show, index: number, ids: PerformerId[], opts: ReassignOptions): Show {
  const takes = findTrades(show, index, ids, opts)
  if (!takes.size) return show
  const heir = new Map<PerformerId, PerformerId>([...takes].map(([who, spot]) => [spot, who]))
  const trade = (id: PerformerId): PerformerId => heir.get(id) ?? id
  const sets = show.sets.map((set, i): DrillSet => {
    if (i < index || (i > index && !opts.onward)) return set
    const positions = { ...set.positions }
    const facings = { ...set.facings }
    for (const [who, spot] of takes) {
      positions[who] = set.positions[spot]!
      if (set.facings[spot] === undefined) delete facings[who]
      else facings[who] = set.facings[spot]!
    }
    return {
      ...set,
      positions,
      facings,
      forms: set.forms.map((f) => (f.slots.some((s) => s && heir.has(s)) ? { ...f, slots: f.slots.map((s) => (s ? trade(s) : s)) } : f)),
      moves:
        i > index
          ? set.moves.map((m) => {
              const performerIds = m.performerIds.map(trade)
              return m.kind === 'waypoints' ? { ...m, performerIds, stops: Object.fromEntries(Object.entries(m.stops).map(([id, list]) => [trade(id), list])) } : { ...m, performerIds }
            })
          : // A move shaped for one person's path makes no sense for another's.
            set.moves
              .map((m) => (m.performerIds.some((id) => takes.has(id)) ? { ...m, performerIds: m.performerIds.filter((id) => !takes.has(id)) } : m))
              .filter((m) => m.performerIds.length > 0),
    }
  })
  return { ...show, sets }
}
