/** Who goes where: matching people to spots so nobody walks further than they need to. */
import type { DrillSet, Form, PerformerId, Pt, Show } from './types'
import { dist } from './geometry'
import { formSpots, isClosed } from './forms'
import { readingOrder, readLine } from './lines'
import { mapSet } from './ops'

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

/** Can everyone reach a spot within `limit`? Augmenting-path matching on the allowed pairs. */
function feasible(d: Float64Array, n: number, limit: number): boolean {
  const owner = new Int32Array(n).fill(-1)
  const seen = new Int32Array(n).fill(-1)
  const tryFrom = (i: number, stamp: number): boolean => {
    for (let j = 0; j < n; j++) {
      if (d[i * n + j]! > limit || seen[j] === stamp) continue
      seen[j] = stamp
      if (owner[j]! < 0 || tryFrom(owner[j]!, stamp)) {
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
  const d = new Float64Array(n * n)
  const cost = new Float64Array(n * n)
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const x = dist(from[i]!, to[j]!)
      d[i * n + j] = x
      cost[i * n + j] = x * x
    }
  if (mode === 'fair') {
    const options = Float64Array.from(d).sort()
    let lo = 0
    let hi = options.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (feasible(d, n, options[mid]!)) hi = mid
      else lo = mid + 1
    }
    const limit = options[lo]! + 1e-9
    // Large enough to rule a pair out, small enough to keep the arithmetic exact.
    const wall = (options[options.length - 1]! ** 2 + 1) * n
    for (let k = 0; k < cost.length; k++) if (d[k]! > limit) cost[k] = wall
  }
  return Array.from(solveAssignment(cost, n))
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
}

/**
 * Keeps the picture in set `index` exactly as it is but changes who stands where, for the easiest move from the set
 * before. Forms keep their shape; only their slots change hands.
 */
export function reassignSet(show: Show, index: number, ids: PerformerId[], opts: ReassignOptions): Show {
  const prev = show.sets[index - 1]
  const cur = show.sets[index]
  if (!prev || !cur) return show
  const sectionOf = new Map(show.performers.map((p) => [p.id, p.sectionId]))
  const groups = new Map<string, PerformerId[]>()
  for (const id of ids) {
    if (!cur.positions[id]) continue
    const key = opts.withinSections ? (sectionOf.get(id) ?? '') : ''
    const g = groups.get(key)
    if (g) g.push(id)
    else groups.set(key, [id])
  }
  /** person → person whose spot they take */
  const takes = new Map<PerformerId, PerformerId>()
  for (const g of groups.values()) {
    // Keeping neighbours together only means something when both ends are read as lines.
    const read = (set: DrillSet): PerformerId[] => (opts.mode === 'order' ? readingOrder(g.map((id) => set.positions[id]!)).map((k) => g[k]!) : g)
    const walkers = read(prev)
    const spots = read(cur)
    const map = assign(walkers.map((id) => prev.positions[id]!), spots.map((id) => cur.positions[id]!), opts.mode, opts.mode === 'order' && !!readLine(spots.map((id) => cur.positions[id]!))?.closed)
    walkers.forEach((id, i) => {
      const spot = spots[map[i]!]!
      if (spot !== id) takes.set(id, spot)
    })
  }
  if (!takes.size) return show
  const heir = new Map<PerformerId, PerformerId>([...takes].map(([who, spot]) => [spot, who]))
  return mapSet(show, index, (set): DrillSet => {
    const positions = { ...set.positions }
    const facings = { ...set.facings }
    for (const [who, spot] of takes) {
      positions[who] = set.positions[spot]!
      if (set.facings[spot] === undefined) delete facings[who]
      else facings[who] = set.facings[spot]!
    }
    const moved = new Set(takes.keys())
    return {
      ...set,
      positions,
      facings,
      forms: set.forms.map((f) => (f.slots.some((s) => s && heir.has(s)) ? { ...f, slots: f.slots.map((s) => (s ? (heir.get(s) ?? s) : s)) } : f)),
      // A move shaped for one person's path makes no sense for another's.
      moves: set.moves
        .map((m) => (m.performerIds.some((id) => moved.has(id)) ? { ...m, performerIds: m.performerIds.filter((id) => !moved.has(id)) } : m))
        .filter((m) => m.performerIds.length > 0),
    }
  })
}
