/** Reading a handful of dots as a row: who is next to whom, and how far apart. */
import { bounds, dist } from './geometry'
import type { Pt } from './types'

/** A gap this much larger than the biggest neighbour gap still counts as the two ends of a loop meeting. */
const LOOP_CLOSES = 1.35
/** In a row, nobody further along may be as close as your neighbour is. Blocks and crowds fail this. */
const CLEARLY_NEXT = 1.05

export interface Row {
  /** Indexes into the points, end to end. */
  order: number[]
  closed: boolean
}

/** The order people stand in when they form one line, arc or loop; null for blocks and scatters. */
export function readRow(points: Pt[]): Row | null {
  const n = points.length
  if (n < 2) return null
  if (n === 2) return { order: startsFrom(points, 0, 1) ? [0, 1] : [1, 0], closed: false }
  const links = neighbourTree(points)
  if (links.some((l) => l.length > 2)) return null
  const ends = links.flatMap((l, i) => (l.length === 1 ? [i] : []))
  const first = startsFrom(points, ends[0]!, ends[1]!) ? ends[0]! : ends[1]!
  const order = [first]
  for (let last = -1, at = first; order.length < n; ) {
    const next = links[at]!.find((j) => j !== last)!
    last = at
    at = next
    order.push(at)
  }
  const gap = order.slice(1).map((k, i) => dist(points[order[i]!]!, points[k]!))
  const mouth = dist(points[order[0]!]!, points[order[n - 1]!]!)
  const closed = mouth <= LOOP_CLOSES * Math.max(...gap)
  for (let i = 0; i < n; i++)
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue
      if (dist(points[order[i]!]!, points[order[j]!]!) <= CLEARLY_NEXT * Math.max(gap[i]!, gap[j - 1]!)) return null
    }
  return { order, closed }
}

/** Reads from side 1 toward side 2, or front to back when the row runs straight back. */
const startsFrom = (points: Pt[], a: number, b: number): boolean => {
  const p = points[a]!
  const q = points[b]!
  return Math.abs(p.x - q.x) > 1e-6 ? p.x < q.x : p.y <= q.y
}

/** Shortest set of links that joins everyone (Prim). Neighbours in a row are always linked. */
export function neighbourTree(points: Pt[]): number[][] {
  const n = points.length
  const links: number[][] = points.map(() => [])
  const near = new Float64Array(n).fill(Infinity)
  const from = new Int32Array(n)
  const joined = new Uint8Array(n)
  let at = 0
  for (let k = 1; k < n; k++) {
    joined[at] = 1
    let next = -1
    for (let j = 0; j < n; j++) {
      if (joined[j]) continue
      const d = dist(points[at]!, points[j]!)
      if (d < near[j]!) {
        near[j] = d
        from[j] = at
      }
      if (next < 0 || near[j]! < near[next]!) next = j
    }
    links[next]!.push(from[next]!)
    links[from[next]!]!.push(next)
    at = next
  }
  return links
}

/** Row order when there is one; otherwise a walk from one corner, always to whoever is nearest. */
export function readingOrder(points: Pt[]): number[] {
  const row = readRow(points)
  if (row) return row.order
  const left = new Set(points.keys())
  if (!left.size) return []
  const b = bounds(points)
  let at = nearest(points, left, { x: b.minX, y: b.minY })
  const out: number[] = []
  while (left.size) {
    left.delete(at)
    out.push(at)
    if (left.size) at = nearest(points, left, points[at]!)
  }
  return out
}

function nearest(points: Pt[], among: Iterable<number>, p: Pt, except = -1): number {
  let best = -1
  let bestD = Infinity
  for (const i of among) {
    if (i === except) continue
    const d = dist(points[i]!, p)
    if (d < bestD) {
      bestD = d
      best = i
    }
  }
  return best
}

export interface Gaps {
  min: number
  /** The middle value, so one hole does not change the answer. */
  typical: number
  max: number
  /** Indexes of the two people with the widest gap between them. */
  widest: [number, number]
}

/** Distances between neighbours: along the row when people stand in one, otherwise to whoever is nearest. */
export function gapsBetween(points: Pt[]): Gaps | null {
  if (points.length < 2) return null
  const row = readRow(points)
  const pairs: [number, number][] = row
    ? row.order.slice(1).map((k, i) => [row.order[i]!, k])
    : points.map((p, i) => [i, nearest(points, points.keys(), p, i)])
  if (row?.closed) pairs.push([row.order.at(-1)!, row.order[0]!])
  const sized = pairs.map((pair) => ({ pair, d: dist(points[pair[0]]!, points[pair[1]]!) })).sort((a, b) => a.d - b.d)
  return { min: sized[0]!.d, typical: sized[sized.length >> 1]!.d, max: sized.at(-1)!.d, widest: sized.at(-1)!.pair }
}
