import { describe, expect, it } from 'vitest'
import { assign, reassignSet, solveAssignment } from '@core/assign'
import { problemsInto } from '@core/checks'
import { dist } from '@core/geometry'
import * as ops from '@core/ops'
import type { Pt } from '@core/types'
import { coverAndDress } from '@core/tidy'
import { showWith } from './helpers'

const rand = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32)

describe('assignment', () => {
  it('matches brute force on small cases', () => {
    const r = rand(7)
    const perms = (a: number[]): number[][] => (a.length < 2 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p])))
    for (let round = 0; round < 40; round++) {
      const n = 6
      const c = Float64Array.from({ length: n * n }, () => Math.floor(r() * 100))
      const total = (m: ArrayLike<number>): number => Array.from(m).reduce((s, j, i) => s + c[i * n + j]!, 0)
      expect(total(solveAssignment(c, n))).toBe(Math.min(...perms([0, 1, 2, 3, 4, 5]).map(total)))
    }
  })
  it('easy mode clears the near misses fair mode leaves, without the longest walk smooth mode asks for', () => {
    // A 36-person block opening into a ring.
    const from = Array.from({ length: 36 }, (_, i) => ({ x: (i % 6) * 2, y: Math.floor(i / 6) * 2 }))
    const to = Array.from({ length: 36 }, (_, i) => ({ x: 20 + 14 * Math.cos((i / 18) * Math.PI), y: 10 + 14 * Math.sin((i / 18) * Math.PI) }))
    const longest = (map: number[]): number => Math.max(...map.map((j, i) => dist(from[i]!, to[j]!)))
    const misses = (map: number[]): number => {
      const at = (i: number, u: number): Pt => ({ x: from[i]!.x + (to[map[i]!]!.x - from[i]!.x) * u, y: from[i]!.y + (to[map[i]!]!.y - from[i]!.y) * u })
      let n = 0
      for (let i = 0; i < 36; i++)
        for (let j = i + 1; j < 36; j++) for (let k = 1; k < 200; k++) if (dist(at(i, k / 200), at(j, k / 200)) < 0.98) { n++; break }
      return n
    }
    const easy = assign(from, to, 'easy')
    expect(new Set(easy).size).toBe(36)
    expect(misses(assign(from, to, 'fair'))).toBeGreaterThan(0)
    expect(misses(easy)).toBe(0)
    expect(longest(easy)).toBeLessThan(longest(assign(from, to, 'smooth')))
  })
  it('fair mode has the shortest possible longest walk', () => {
    const r = rand(3)
    const from: Pt[] = Array.from({ length: 40 }, () => ({ x: r() * 60, y: r() * 40 }))
    const to: Pt[] = Array.from({ length: 40 }, () => ({ x: r() * 60, y: r() * 40 }))
    const longest = (m: number[]): number => Math.max(...m.map((j, i) => dist(from[i]!, to[j]!)))
    expect(longest(assign(from, to, 'fair'))).toBeLessThanOrEqual(longest(assign(from, to, 'smooth')) + 1e-9)
    expect(new Set(assign(from, to, 'fair')).size).toBe(40)
  })
  it('stays quick for a very large band', () => {
    const r = rand(5)
    const pts = (): Pt[] => Array.from({ length: 300 }, () => ({ x: r() * 160, y: r() * 80 }))
    const t = performance.now()
    assign(pts(), pts(), 'fair')
    expect(performance.now() - t).toBeLessThan(3000)
  })
  it('keeps neighbours together when asked', () => {
    const from = [0, 1, 2, 3].map((x) => ({ x, y: 0 }))
    const to = [3, 2, 1, 0].map((x) => ({ x, y: 5 }))
    expect(assign(from, to, 'order')).toEqual([3, 2, 1, 0])
  })
  it('untangles a crossed set without changing the picture', () => {
    const { ids, show: s0 } = showWith(6)
    let show = ops.addSet(s0, 0, 8)
    const flipped = Object.fromEntries(ids.map((id, i) => [id, { x: (5 - i) * 2, y: 28 }]))
    show = ops.setPositions(show, 1, flipped)
    expect(problemsInto(show, 1).some((p) => p.kind === 'collision')).toBe(true)
    const fixed = reassignSet(show, 1, ids, { mode: 'smooth', withinSections: true })
    expect(problemsInto(fixed, 1)).toEqual([])
    const picture = (s: typeof show): string[] => Object.values(s.sets[1]!.positions).map((p) => `${p.x},${p.y}`).sort()
    expect(picture(fixed)).toEqual(picture(show))
  })
})

describe('checks', () => {
  it('flags steps that are too big, and worse ones as impossible', () => {
    const { ids, show: s0 } = showWith(1)
    const move = (steps: number) => problemsInto(ops.nudge(ops.addSet(s0, 0, 8), 1, ids, 0, -steps), 1)
    expect(move(8)).toEqual([])
    expect(move(12)[0]).toMatchObject({ kind: 'bigStep', level: 'look' })
    expect(move(16)[0]).toMatchObject({ kind: 'tooFast', level: 'stop' })
  })
  it('is stricter going backwards', () => {
    const { ids, show: s0 } = showWith(1)
    expect(problemsInto(ops.nudge(ops.addSet(s0, 0, 8), 1, ids, 0, 10), 1)[0]?.kind).toBe('bigStep')
    expect(problemsInto(ops.nudge(ops.addSet(s0, 0, 8), 1, ids, 0, -10), 1)).toEqual([])
  })
  it('finds a head-on crossing at the right count', () => {
    const { ids, show: s0 } = showWith(2)
    let show = ops.setPositions(s0, 0, { [ids[0]!]: { x: 0, y: 20 }, [ids[1]!]: { x: 8, y: 20 } })
    show = ops.setPositions(ops.addSet(show, 0, 8), 1, { [ids[0]!]: { x: 8, y: 20 }, [ids[1]!]: { x: 0, y: 20 } })
    const hit = problemsInto(show, 1).find((p) => p.kind === 'collision')!
    expect(hit.count).toBeCloseTo(4)
    expect(hit.value).toBeCloseTo(0)
    expect(hit.at.x).toBeCloseTo(4)
  })
  it('does not complain about tight blocks that stay tight', () => {
    const { ids, show: s0 } = showWith(4)
    const tight = Object.fromEntries(ids.map((id, i) => [id, { x: i * 0.8, y: 20 }]))
    const show = ops.nudge(ops.addSet(ops.setPositions(s0, 0, tight), 0, 8), 1, ids, 4, 0)
    expect(problemsInto(show, 1)).toEqual([])
  })
  it('reports two people on one dot', () => {
    const { ids, show: s0 } = showWith(2)
    const show = ops.setPositions(s0, 0, { [ids[1]!]: { x: 0, y: 20 } })
    expect(problemsInto(show, 0)[0]).toMatchObject({ kind: 'sameSpot', performerIds: ids })
  })
})

describe('cover and dress', () => {
  it('straightens a messy block and leaves people who belong elsewhere', () => {
    const { ids, show: s0 } = showWith(5)
    const messy = ops.setPositions(s0, 0, Object.fromEntries([[0.2, 20.1], [2.1, 19.8], [-0.2, 22.2], [1.9, 22], [9, 30]].map(([x, y], i) => [ids[i]!, { x: x!, y: y! }])))
    const p = coverAndDress(messy, 0, ids).sets[0]!.positions
    expect(ids.map((id) => [p[id]!.x, p[id]!.y])).toEqual([[0, 20], [2, 20], [0, 22], [2, 22], [9, 30]])
  })
})
