import type { Travel } from '@core/motion'

/** A spot and the moment, in counts from the start of the set, when someone is on it. */
export interface Timed { t: number; x: number; y: number }

/**
 * A walk as a few straight legs that never stray more than `tolerance` steps from the real path at any moment.
 * Straight walks at a steady speed need only their two ends.
 */
export function legsOf(travel: Travel, tolerance: number): Timed[] {
  const from = { t: travel.leave, ...travel.from }
  const to = { t: travel.arrive, ...travel.to }
  if (travel.straight || travel.arrive <= travel.leave) return [from, to]
  const n = Math.max(16, Math.ceil((travel.arrive - travel.leave) * 8))
  const all: Timed[] = [from]
  for (let k = 1; k < n; k++) {
    const t = travel.leave + ((travel.arrive - travel.leave) * k) / n
    all.push({ t, ...travel.at(t) })
  }
  all.push(to)
  const keep = new Set([0, n])
  const todo: [number, number][] = [[0, n]]
  for (let range = todo.pop(); range; range = todo.pop()) {
    const [a, b] = [all[range[0]]!, all[range[1]]!]
    let worst = tolerance
    let split = -1
    for (let i = range[0] + 1; i < range[1]; i++) {
      const p = all[i]!
      const u = (p.t - a.t) / (b.t - a.t)
      const off = Math.hypot(p.x - a.x - (b.x - a.x) * u, p.y - a.y - (b.y - a.y) * u)
      if (off > worst) [worst, split] = [off, i]
    }
    if (split > 0) {
      keep.add(split)
      todo.push([range[0], split], [split, range[1]])
    }
  }
  return all.filter((_, i) => keep.has(i))
}
