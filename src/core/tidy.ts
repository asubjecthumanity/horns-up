import type { PerformerId, Pt, Show } from './types'
import { setPositions } from './ops'

/** Groups values that sit closer together than `gap`, then replaces each with its group's average. */
function gather(values: number[], gap: number, grid: number): number[] {
  const order = values.map((_, i) => i).sort((a, b) => values[a]! - values[b]!)
  const out = values.slice()
  let group: number[] = []
  const settle = (): void => {
    if (!group.length) return
    const mean = group.reduce((n, i) => n + values[i]!, 0) / group.length
    const at = grid > 0 ? Math.round(mean / grid) * grid : mean
    for (const i of group) out[i] = at
  }
  for (const i of order) {
    // Measured from the first of the group, so a slanted line is not pulled flat one neighbour at a time.
    if (group.length && values[i]! - values[group[0]!]! > gap) {
      settle()
      group = []
    }
    group.push(i)
  }
  settle()
  return out
}

/**
 * "Cover and dress": files line up front to back, ranks line up side to side. People within `reach` steps of being
 * lined up are; anyone further off was meant to be somewhere else and stays.
 */
export function coverAndDress(show: Show, index: number, ids: PerformerId[], reach = 1, grid = 0.25): Show {
  const set = show.sets[index]
  if (!set) return show
  const at = ids.map((id) => set.positions[id]!)
  const xs = gather(at.map((p) => p.x), reach, grid)
  const ys = gather(at.map((p) => p.y), reach, grid)
  const next: Record<PerformerId, Pt> = {}
  const seen = new Set<string>()
  ids.forEach((id, i) => {
    const spot = { x: xs[i]!, y: ys[i]! }
    const key = `${spot.x},${spot.y}`
    // Two people drawn onto one spot were never one spot.
    next[id] = seen.has(key) ? at[i]! : spot
    seen.add(key)
  })
  return setPositions(show, index, next, { letGo: true })
}
