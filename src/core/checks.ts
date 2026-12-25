/** Can people actually march this? Finds steps that are too big, collisions, and dots in the wrong place. */
import type { DrillSet, Id, Performer, PerformerId, Pt, Show } from './types'
import { compileShow, type Travel } from './motion'
import { headingOf, turnBetween } from './geometry'

export type ProblemKind = 'bigStep' | 'collision' | 'sameSpot' | 'offField' | 'prop' | 'tooFast'

export interface Problem {
  key: string
  kind: ProblemKind
  /** 'stop' cannot be marched as written; 'look' deserves a second look. */
  level: 'stop' | 'look'
  setIndex: number
  /** Running count at which it is worst. */
  count: number
  performerIds: PerformerId[]
  propId?: Id
  /** Steps-to-5 for big steps; distance in steps for collisions. */
  value: number
  at: Pt
}

interface SetReport { problems: Omit<Problem, 'count' | 'setIndex'>[]; counts: number[] }

const cache = new WeakMap<DrillSet, { prev: DrillSet | undefined; performers: readonly Performer[]; limits: Show['limits']; field: Show['field']; props: Show['props']; report: SetReport }>()

export function findProblems(show: Show): Problem[] {
  const out: Problem[] = []
  for (let i = 0; i < show.sets.length; i++) out.push(...problemsInto(show, i))
  return out
}

export function problemsInto(show: Show, index: number): Problem[] {
  const compiled = compileShow(show)
  const set = show.sets[index]
  const span = compiled.spans[index]
  if (!set || !span) return []
  const prev = show.sets[index - 1]
  const hit = cache.get(set)
  let report: SetReport
  if (hit && hit.prev === prev && hit.performers === show.performers && hit.limits === show.limits && hit.field === show.field && hit.props === show.props) report = hit.report
  else {
    report = inspect(show, prev, set, compiled.travels(index))
    cache.set(set, { prev, performers: show.performers, limits: show.limits, field: show.field, props: show.props, report })
  }
  const quiet = show.limits.quiet?.length ? new Set(show.limits.quiet) : null
  const found = report.problems.map((p, k) => ({ ...p, setIndex: index, count: span.start + report.counts[k]! }))
  return quiet ? found.filter((p) => !quiet.has(p.key)) : found
}

/** Biggest step of one trip, in steps-to-5, and whether it is walked mostly backwards or sideways. */
export function strideOf(t: Travel, facing: number): { stepsToFive: number; backwards: boolean } {
  if (t.length < 1e-6) return { stepsToFive: Infinity, backwards: false }
  const heading = headingOf(t.to.x - t.from.x, t.to.y - t.from.y)
  const backwards = Math.abs(turnBetween(facing, heading)) > 100
  return { stepsToFive: t.pace > 0 ? 8 / t.pace : Infinity, backwards }
}

function inspect(show: Show, prev: DrillSet | undefined, set: DrillSet, travels: Travel[]): SetReport {
  const problems: SetReport['problems'] = []
  const counts: number[] = []
  const people = show.performers
  const add = (p: SetReport['problems'][number], count: number): void => {
    problems.push(p)
    counts.push(count)
  }

  // Steps
  if (prev) {
    people.forEach((person, k) => {
      const t = travels[k]!
      if (t.length < 0.05) return
      const { stepsToFive, backwards } = strideOf(t, prev.facings[person.id] ?? 0)
      const own = person.minStepsToFive
      const limit = backwards ? Math.max(show.limits.minStepsToFiveBack, own ?? 0) : (own ?? show.limits.minStepsToFive)
      if (stepsToFive < limit - 0.01) {
        const mid = t.at((t.leave + t.arrive) / 2)
        const bad = stepsToFive < 4.99
        add({ key: `step:${set.id}:${person.id}`, kind: bad ? 'tooFast' : 'bigStep', level: bad ? 'stop' : 'look', performerIds: [person.id], value: stepsToFive, at: mid }, (t.leave + t.arrive) / 2)
      }
    })
  }

  // Off the field, on arrival
  const half = show.field.width / 2 + show.field.endZone
  people.forEach((person) => {
    const p = set.positions[person.id]!
    if (p.x < -half - 0.01 || p.x > half + 0.01 || p.y > show.field.depth + 0.01 || p.y < -12)
      add({ key: `off:${set.id}:${person.id}`, kind: 'offField', level: 'look', performerIds: [person.id], value: 0, at: p }, set.counts)
  })

  // Collisions: walk the move in half counts; within each slice everyone moves in a straight line, so the closest
  // approach of a pair has an exact answer.
  const clear = show.limits.clearance
  const slices = prev ? Math.max(1, set.counts * 2) : 0
  const n = people.length
  const worst = new Map<number, { d: number; t: number; at: Pt }>()
  let a: Pt[] = travels.map((t) => t.at(0))
  const cell = Math.max(2, clear * 2)
  for (let s = 0; s < slices; s++) {
    const t0 = s / 2
    const b = travels.map((t) => t.at(t0 + 0.5))
    const grid = new Map<number, number[]>()
    for (let i = 0; i < n; i++) {
      // A slice can cover several steps, so list the person in every cell they touch.
      const x0 = Math.floor((Math.min(a[i]!.x, b[i]!.x) - clear / 2) / cell)
      const x1 = Math.floor((Math.max(a[i]!.x, b[i]!.x) + clear / 2) / cell)
      const y0 = Math.floor((Math.min(a[i]!.y, b[i]!.y) - clear / 2) / cell)
      const y1 = Math.floor((Math.max(a[i]!.y, b[i]!.y) + clear / 2) / cell)
      for (let gx = x0; gx <= x1; gx++)
        for (let gy = y0; gy <= y1; gy++) {
          const key = gx * 100003 + gy
          const list = grid.get(key)
          if (!list) grid.set(key, [i])
          else {
            for (const j of list) {
              const hit = closest(a[j]!, b[j]!, a[i]!, b[i]!)
              if (hit.d >= clear - 0.02) continue
              const pair = j * n + i
              const old = worst.get(pair)
              if (!old || hit.d < old.d - 1e-9) worst.set(pair, { d: hit.d, t: t0 + hit.u / 2, at: hit.at })
            }
            list.push(i)
          }
        }
    }
    a = b
  }
  for (const [pair, w] of worst) {
    const i = pair % n
    const j = (pair - i) / n
    // Already this close before the move began and no closer now: that is the design, not a crash.
    const start = Math.hypot(travels[i]!.from.x - travels[j]!.from.x, travels[i]!.from.y - travels[j]!.from.y)
    const end = Math.hypot(travels[i]!.to.x - travels[j]!.to.x, travels[i]!.to.y - travels[j]!.to.y)
    if (w.d >= Math.min(start, end) - 0.02 && Math.min(start, end) >= 0.5) continue
    if (end < 0.5 && w.d >= end - 0.02) continue // Reported once, as sharing a spot.
    add({ key: `hit:${set.id}:${people[j]!.id}:${people[i]!.id}`, kind: 'collision', level: w.d < clear * 0.6 ? 'stop' : 'look', performerIds: [people[j]!.id, people[i]!.id], value: w.d, at: w.at }, w.t)
  }

  // Two people on one dot
  const spots = new Map<string, number[]>()
  people.forEach((p, i) => {
    const q = set.positions[p.id]!
    const key = `${Math.round(q.x * 2)},${Math.round(q.y * 2)}`
    const list = spots.get(key)
    if (list) list.push(i)
    else spots.set(key, [i])
  })
  for (const list of spots.values())
    if (list.length > 1) add({ key: `same:${set.id}:${people[list[0]!]!.id}`, kind: 'sameSpot', level: 'stop', performerIds: list.map((i) => people[i]!.id), value: 0, at: set.positions[people[list[0]!]!.id]! }, set.counts)

  // Standing inside a prop
  for (const prop of show.props) {
    const at = set.props[prop.id]
    if (!at || at.hidden || prop.walkable) continue
    const r = (at.rotation * Math.PI) / 180
    const inside = people.filter((p) => {
      const q = set.positions[p.id]!
      const dx = q.x - at.x
      const dy = q.y - at.y
      const lx = dx * Math.cos(r) - dy * Math.sin(r)
      const ly = dx * Math.sin(r) + dy * Math.cos(r)
      return prop.shape === 'ellipse' ? (2 * lx / prop.width) ** 2 + (2 * ly / prop.depth) ** 2 < 1 : Math.abs(lx) < prop.width / 2 && Math.abs(ly) < prop.depth / 2
    })
    if (inside.length) add({ key: `prop:${set.id}:${prop.id}`, kind: 'prop', level: 'look', performerIds: inside.map((p) => p.id), propId: prop.id, value: 0, at }, set.counts)
  }
  return { problems, counts }
}

/** Closest approach of two people moving a0→a1 and b0→b1 over the same time. */
function closest(a0: Pt, a1: Pt, b0: Pt, b1: Pt): { d: number; u: number; at: Pt } {
  const px = b0.x - a0.x
  const py = b0.y - a0.y
  const vx = b1.x - b0.x - (a1.x - a0.x)
  const vy = b1.y - b0.y - (a1.y - a0.y)
  const vv = vx * vx + vy * vy
  const u = vv < 1e-12 ? 0 : Math.max(0, Math.min(1, -(px * vx + py * vy) / vv))
  const at = { x: (a0.x + (a1.x - a0.x) * u + b0.x + (b1.x - b0.x) * u) / 2, y: (a0.y + (a1.y - a0.y) * u + b0.y + (b1.y - b0.y) * u) / 2 }
  return { d: Math.hypot(px + vx * u, py + vy * u), u, at }
}
