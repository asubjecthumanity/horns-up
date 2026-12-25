import { describe, expect, it } from 'vitest'
import * as ops from '@core/ops'
import { reassignSet } from '@core/assign'
import { dist } from '@core/geometry'
import { compileShow, isGentle } from '@core/motion'
import type { FollowMove, Move, Pt, Show } from '@core/types'
import { sampleShow } from '@core/sample/show'
import { showWith } from './helpers'

const at = (...p: [number, number][]): Pt[] => p.map(([x, y]) => ({ x, y }))

/** People standing at these spots, and a 16-count set to walk into. */
function group(spots: Pt[], counts = 16): { show: Show; ids: string[] } {
  const { show, ids } = showWith(spots.length)
  const placed = ops.setPositions(show, 0, Object.fromEntries(ids.map((id, i) => [id, spots[i]!])))
  return { show: ops.addSet(placed, 0, counts), ids }
}
const row = (n: number): Pt[] => Array.from({ length: n }, (_, i) => ({ x: -2 * i, y: 20 }))

/** Everyone's spot on every half count, by person. */
const walks = (show: Show, ids: string[]): Pt[][] => {
  const c = compileShow(show)
  return ids.map((id) => Array.from({ length: c.total * 2 }, (_, k) => c.at(id, k / 2)))
}
const furthest = (a: Pt[][], b: Pt[][], step = 1): number => Math.max(...a.map((list, i) => Math.max(...list.map((p, k) => (k % step ? 0 : dist(p, b[i]![k]!))))))

const corner = at([0, 20], [0, 30], [12, 30])
const follow = (ids: string[], extra: Partial<FollowMove> = {}): Move => ({ id: 'm', kind: 'follow', performerIds: ids, path: corner, smooth: false, ...extra })

describe('follow the leader', () => {
  it('starts from where the leader stands after the set before is changed', () => {
    const { show: s0, ids } = group(row(5))
    const show = ops.putMove(s0, 1, follow(ids))
    const moved = ops.nudge(show, 0, ids, 3, 0)
    const c = compileShow(moved)
    // Straight from the new dot to the first corner that was clicked: never back to the old dot.
    const lead = Array.from({ length: 17 }, (_, k) => c.at(ids[0]!, k))
    expect(Math.min(...lead.map((p) => dist(p, { x: 0, y: 20 })))).toBeGreaterThan(1)
    expect(moved.sets[1]!.positions).toEqual(show.sets[1]!.positions)
    // The others still end on their dots without cutting across: past the first corner they are on the drawn line.
    for (const id of ids) for (let k = 12; k < 16; k++) if (c.at(id, k).y > 29.99) expect(c.at(id, k).y).toBeCloseTo(30, 1)
  })
  it('keeps everyone else on the drawn ground when two people in the line trade', () => {
    const { show: s0, ids } = group(at([0, 20], [0, 18], [-2, 18], [-4, 18], [-4, 16], [-4, 14]))
    const show = ops.putMove(s0, 1, follow(ids))
    for (const [a, b] of [[0, 3], [2, 4], [0, 1], [1, 5]] as const) {
      const next = ops.swapPerformers(show, 1, ids[a]!, ids[b]!, false)
      const rest = ids.filter((_, i) => i !== a && i !== b)
      expect(furthest(walks(show, rest), walks(next, rest))).toBeLessThan(1e-6)
      expect(next.sets[1]!.positions[ids[a]!]).toEqual(show.sets[1]!.positions[ids[b]!])
    }
  })
  it('keeps everyone else on the drawn ground when the leader is given another path', () => {
    const { show: s0, ids } = group(row(6))
    const show = ops.putMove(s0, 1, follow(ids, { smooth: true }))
    const next = ops.addStops(show, 1, 8, { [ids[0]!]: { x: 20, y: 20 } })
    expect(furthest(walks(show, ids.slice(1)), walks(next, ids.slice(1)))).toBeLessThan(1e-6)
  })
  it('keeps the line when only some of it is drawn onto a shape', () => {
    const { show: s0, ids } = group(row(6))
    const show = ops.putMove(s0, 1, follow(ids))
    const next = ops.addForm(show, 1, { id: 'f', kind: 'line', slots: ids.slice(4), spacing: 'fit', interval: 2, points: at([-20, 40], [-18, 40]) })
    expect(next.sets[1]!.moves[0]!.performerIds).toEqual(ids.slice(0, 4))
    expect(furthest(walks(show, ids.slice(0, 4)), walks(next, ids.slice(0, 4)))).toBeLessThan(1e-6)
  })
  it('walks back over its own ground without jumping', () => {
    const { show: s0, ids } = group(row(4), 32)
    const show = ops.putMove(s0, 1, follow(ids, { path: at([0, 20], [0, 30], [10, 30], [10, 24], [-10, 24]) }))
    for (const list of walks(show, ids)) list.forEach((p, k) => k && expect(dist(p, list[k - 1]!)).toBeLessThan(0.8))
  })
  it('takes a sharp turn as a corner and gentle ones as a curve', () => {
    expect(isGentle(corner)).toBe(false)
    expect(isGentle(at([0, 0], [4, 1], [8, 4], [10, 8]))).toBe(true)
    expect(isGentle(at([0, 0], [8, 0]))).toBe(false)
  })
})

describe('splitting a set', () => {
  const spots = row(8)
  const cases: Record<string, (ids: string[]) => Move> = {
    follow: (ids) => follow(ids),
    'smooth follow': (ids) => follow(ids, { smooth: true, delay: 2, early: 1 }),
    curve: (ids) => ({ id: 'm', kind: 'curve', performerIds: ids, bend: 4 }),
    'curve with waits': (ids) => ({ id: 'm', kind: 'curve', performerIds: ids, bend: -3, delay: 3, early: 2 }),
    gate: (ids) => ({ id: 'm', kind: 'gate', performerIds: ids, pivot: { x: 2, y: 20 }, degrees: 90, delay: 2 }),
    wait: (ids) => ({ id: 'm', kind: 'straight', performerIds: ids, delay: 4, early: 3 }),
    ripple: (ids) => ({ id: 'm', kind: 'straight', performerIds: ids, ripple: 1 }),
    'rippled curve': (ids) => ({ id: 'm', kind: 'curve', performerIds: ids, bend: 2, ripple: 1 }),
    'rippled gate': (ids) => ({ id: 'm', kind: 'gate', performerIds: ids, pivot: { x: 2, y: 20 }, degrees: -90, ripple: 0.5 }),
    stops: (ids) => ({ id: 'm', kind: 'waypoints', performerIds: ids, delay: 1, stops: Object.fromEntries(ids.map((id, i) => [id, [{ count: 5, at: { x: -2 * i, y: 26 } }, { count: 11, at: { x: 4 - 2 * i, y: 30 } }]])) }),
  }
  for (const [name, make] of Object.entries(cases))
    it(`leaves everyone where they were on every count: ${name}`, () => {
      const { show: s0, ids } = group(spots)
      const show = ops.putMove(ops.nudge(s0, 1, ids, 6, 12), 1, make(ids))
      for (const cut of [1, 3, 5, 8, 12, 15]) {
        const next = ops.splitSet(show, 1, cut)
        expect(next.sets).toHaveLength(3)
        expect(furthest(walks(show, ids), walks(next, ids), 2), `cut at ${cut}`).toBeLessThan(0.1)
        expect(next.sets[2]!.positions).toBe(show.sets[1]!.positions)
      }
    })
  it('keeps the kind of move, so each half can still be edited', () => {
    const { show: s0, ids } = group(spots)
    for (const kind of ['follow', 'curve', 'gate', 'wait'] as const) {
      const show = ops.putMove(ops.nudge(s0, 1, ids, 6, 12), 1, cases[kind]!(ids))
      const next = ops.splitSet(show, 1, 8)
      expect([next.sets[1]!.moves.length, next.sets[2]!.moves.length], kind).toEqual([1, 1])
      expect(next.sets[2]!.moves[0]!.kind).toBe(show.sets[1]!.moves[0]!.kind)
      expect(next.sets[1]!.moves[0]!.kind).toBe(show.sets[1]!.moves[0]!.kind)
    }
  })
  it('keeps people exact when their dots were moved off the path by hand', () => {
    const { show: s0, ids } = group(spots)
    for (const make of [cases.follow!, cases.gate!]) {
      const put = ops.putMove(s0, 1, make(ids))
      const show = ops.nudge(put, 1, ids.slice(2, 5), 1.5, -2)
      expect(furthest(walks(show, ids), walks(ops.splitSet(show, 1, 7), ids), 2)).toBeLessThan(0.1)
    }
  })
  it('leaves a sliding prop where it was half way', () => {
    const { show: s0 } = group(spots)
    const { show: s1, id } = ops.addProp(s0, { shape: 'rect', name: 'Box', width: 4, depth: 4, height: 2, color: '#888888', walkable: false }, { x: 0, y: 40, rotation: 0 })
    const show = ops.placeProp(s1, 1, id, { x: 32, rotation: 90 })
    expect(ops.splitSet(show, 1, 8).sets[1]!.props[id]).toMatchObject({ x: 16, y: 40, rotation: 45 })
  })
})

describe('trading dots', () => {
  it('keeps waits and the drawn line for everyone', () => {
    const { show: s0, ids } = group(row(6))
    const waiting = ops.putMove(ops.nudge(s0, 1, ids, 0, 8), 1, { id: 'm', kind: 'straight', performerIds: ids, delay: 4 })
    expect(ops.swapPerformers(waiting, 1, ids[0]!, ids[1]!, false).sets[1]!.moves[0]!.performerIds).toEqual(ids)
    const crossed = ops.setPositions(waiting, 1, Object.fromEntries(ids.map((id, i) => [id, waiting.sets[1]!.positions[ids[5 - i]!]!])))
    const eased = reassignSet(crossed, 1, ids, { mode: 'easy', withinSections: true })
    expect(eased).not.toBe(crossed)
    expect(eased.sets[1]!.moves[0]!.performerIds).toEqual(ids)
  })
})

describe('the sample show', () => {
  it('can be split on any count of any set without moving anyone', () => {
    const show = sampleShow()
    const ids = show.performers.map((p) => p.id)
    const whole = compileShow(show)
    const before = Array.from({ length: whole.total }, (_, c) => whole.frame(c))
    let kept = 0
    show.sets.forEach((set, i) => {
      for (let cut = 3; i && cut < set.counts; cut += 5) {
        const next = ops.splitSet(show, i, cut)
        const c = compileShow(next)
        const { start } = whole.spans[i]!
        for (let k = start; k < start + set.counts; k++) {
          const now = c.frame(k)
          ids.forEach((_, n) => expect(Math.hypot(now[n * 3]! - before[k]![n * 3]!, now[n * 3 + 1]! - before[k]![n * 3 + 1]!)).toBeLessThan(0.1))
        }
        kept += [...next.sets[i]!.moves, ...next.sets[i + 1]!.moves].filter((m) => m.kind !== 'waypoints').length
      }
    })
    expect(kept).toBeGreaterThan(20)
  })
})
