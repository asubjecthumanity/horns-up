import { describe, expect, it } from 'vitest'
import { reassignSet } from '@core/assign'
import { findProblems, problemsInto, type Problem, type ProblemKind } from '@core/checks'
import { newShow, SECTION_LIBRARY } from '@core/create'
import { bestPaths, countsNeeded, pairsTooClose, repairsFor, whatToTry, type Fix } from '@core/fixes'
import { dist } from '@core/geometry'
import * as ops from '@core/ops'
import type { Form, Pt, Show } from '@core/types'
import { showWith } from './helpers'

const at = (...p: [number, number][]): Pt[] => p.map(([x, y]) => ({ x, y }))
const place = (show: Show, i: number, ids: string[], p: Pt[]): Show => ops.setPositions(show, i, Object.fromEntries(ids.map((id, k) => [id, p[k]!])))
const form = (id: string, kind: Form['kind'], slots: string[], points: Pt[], over: Partial<Form> = {}): Form => ({ id, kind, slots, points, spacing: 'fit', interval: 2, ...over })
const repairs = (show: Show, list: Problem[]): Fix[] => [...repairsFor(show, list)].filter((f) => f !== null)
const of = (show: Show, i: number, ...kinds: ProblemKind[]): Problem[] => problemsInto(show, i).filter((p) => kinds.includes(p.kind))

/** A band standing nowhere in particular yet: people by section code. */
function band(groups: Record<string, number>): { show: Show; ids: Record<string, string[]>; all: string[] } {
  let show = newShow()
  const ids: Record<string, string[]> = {}
  for (const [code, n] of Object.entries(groups)) {
    show = ops.addSection(show, { ...SECTION_LIBRARY.find((s) => s.code === code)!, id: code })
    const r = ops.addPerformers(show, code, n)
    show = r.show
    ids[code] = r.ids
  }
  return { show, ids, all: Object.values(ids).flat() }
}

/** Three big crossing moves for one band: a block, two arcs, a mixed block that everyone has to cut through, two lines. */
function crossingShow(groups: Record<string, number>): Show {
  const { show, all } = band(groups)
  const n = all.length
  const half = Math.ceil(n / 2)
  const files = Math.round(Math.sqrt(n * 2))
  const mixed = [0, 1, 2, 3].flatMap((k) => all.filter((_, i) => i % 4 === k))
  let s = ops.addForm(show, 0, form('block', 'block', all, at([-22, 24], [22, 24]), { files, fileGap: 2, rowGap: 2 }))
  s = ops.addSet(s, 0, 16)
  s = ops.addForm(s, 1, form('front', 'arc', all.slice(0, half), at([-half, 16], [0, 40], [half, 16])))
  s = ops.addForm(s, 1, form('back', 'arc', all.slice(half), at([-half, 26], [0, 50], [half, 26])))
  s = ops.addSet(s, 1, 16)
  s = ops.addForm(s, 2, form('mixed', 'block', mixed, at([-22, 24], [22, 24]), { files, fileGap: 2, rowGap: 2 }))
  s = ops.addSet(s, 2, 16)
  s = ops.addForm(s, 3, form('up', 'line', all.slice(0, half), at([-half, 12], [half, 40])))
  return ops.addForm(s, 3, form('down', 'line', all.slice(half), at([-half, 42], [half, 14])))
}

describe('small repairs', () => {
  it('trades two people who cross, or gives more counts', () => {
    const { ids, show: s0 } = showWith(2)
    const crossed = place(ops.addSet(s0, 0, 8), 1, ids, at([2, 20], [0, 20]))
    const fixes = repairs(crossed, problemsInto(crossed, 1).slice(0, 1))
    expect(fixes.map((f) => f.label)).toEqual(['T1 and T2 trade spots'])
    expect(problemsInto(fixes[0]!.result, 1)).toEqual([])
    const far = ops.nudge(ops.addSet(s0, 0, 8), 1, ids, 0, -15)
    expect(countsNeeded(far, 1)).toBe(12)
    const more = repairs(far, problemsInto(far, 1)).find((f) => f.label === 'Give it 12 counts')!
    expect(more.change).toBe('2 big steps now, none after.')
    expect(problemsInto(more.result, 1)).toEqual([])
  })
  it('has one person wait when a trade would not help', () => {
    const { show: s0, ids } = band({ T: 1, C: 1 })
    const two = [...ids.T!, ...ids.C!]
    let show = place(ops.addSet(s0, 0, 16), 0, two, at([-6, 20], [0, 14]))
    show = place(show, 1, two, at([6, 20], [0, 26]))
    const [fix] = repairs(show, of(show, 1, 'collision'))
    expect(fix!.label).toMatch(/^[TC]1 waits/)
    expect(problemsInto(fix!.result, 1)).toEqual([])
  })
  it('never pulls two people together who only meet on the way', () => {
    // The tips of two diagonals, 12 steps apart on arrival, whose paths cross at the 50.
    const { show: s0, ids } = band({ T: 13, B: 13 })
    const [t, b] = [ids.T!, ids.B!]
    let show = place(s0, 0, [...t, ...b], [...t.map((_, i) => ({ x: 24 - i * 2, y: 20 })), ...b.map((_, i) => ({ x: -24 + i * 2, y: 24 }))])
    show = ops.addSet(show, 0, 16)
    show = ops.addForm(show, 1, form('left', 'line', t, at([-40, 20], [-6, 50])))
    show = ops.addForm(show, 1, form('right', 'line', b.slice().reverse(), at([6, 50], [40, 20])))
    const hits = of(show, 1, 'collision')
    expect(hits.length).toBeGreaterThan(3)
    for (const list of [hits, ...hits.map((p) => [p])])
      for (const f of repairs(show, list)) {
        const after = f.result.sets[1]!
        expect(Object.values(after.positions).map((p) => `${p.x},${p.y}`).sort()).toEqual(Object.values(show.sets[1]!.positions).map((p) => `${p.x},${p.y}`).sort())
        expect(after.forms.map((x) => x.slots.length)).toEqual([13, 13])
        expect(findProblems(f.result).length).toBeLessThan(findProblems(show).length)
      }
  })
})

describe('people on one spot', () => {
  const crowd = (): { show: Show; ids: string[] } => {
    const { show, ids } = showWith(8)
    return { ids, show: place(ops.addForm(show, 0, form('row', 'line', ids.slice(0, 6), at([0, 20], [10, 20]))), 0, ids.slice(6), at([4, 20], [30, 40])) }
  }
  it('moves whoever is loose, and leaves the shape whole', () => {
    const { show, ids } = crowd()
    const [fix] = repairs(show, of(show, 0, 'sameSpot'))
    expect(fix!.label).toBe('Move T7 2 steps over')
    const { positions, forms } = fix!.result.sets[0]!
    expect(forms).toEqual(show.sets[0]!.forms)
    expect(dist(positions[ids[6]!]!, { x: 4, y: 20 })).toBeCloseTo(2)
    expect(problemsInto(fix!.result, 0)).toEqual([])
  })
  it('sorts out several people at once', () => {
    const { show, ids } = showWith(6)
    const pile = place(show, 0, ids, at([0, 20], [0, 20], [0, 20], [20, 30], [20, 30], [24, 30]))
    const fix = repairs(pile, of(pile, 0, 'sameSpot'))[0]!
    expect(problemsInto(fix.result, 0)).toEqual([])
    for (const id of ids) expect(dist(fix.result.sets[0]!.positions[id]!, pile.sets[0]!.positions[id]!)).toBeLessThanOrEqual(4)
  })
  it('says what to do when two shapes cross', () => {
    const { show, ids } = showWith(6)
    let s = ops.addForm(show, 0, form('a', 'line', ids.slice(0, 3), at([-4, 20], [4, 20])))
    s = ops.addForm(s, 0, form('b', 'line', ids.slice(3), at([0, 16], [0, 24])))
    const list = of(s, 0, 'sameSpot')
    expect(list).toHaveLength(1)
    expect(repairs(s, list)).toEqual([])
    expect(whatToTry('sameSpot', [])).toMatch(/^Two shapes cross here/)
  })
})

describe('people off the field', () => {
  it('slides a whole shape back, and one person alone', () => {
    const { show, ids } = showWith(6)
    const s = place(ops.addForm(show, 0, form('a', 'line', ids.slice(0, 5), at([80, 30], [100, 30]))), 0, ids.slice(5), at([0, 90]))
    const list = of(s, 0, 'offField')
    const [fix] = repairs(s, list)
    const set = fix!.result.sets[0]!
    expect(set.forms[0]!.points).toEqual(at([76, 30], [96, 30]))
    expect(set.positions[ids[5]!]).toEqual({ x: 0, y: show.field.depth })
  })
})

describe('big crossing moves', () => {
  const sizes: Record<string, Record<string, number>> = {
    'sixty': { F: 8, C: 10, A: 8, T: 12, M: 6, B: 8, U: 4, S: 4 },
    'a hundred and thirty': { F: 14, C: 18, A: 12, T: 20, M: 10, B: 14, E: 8, U: 8, S: 6, G: 20 },
  }
  it.each(Object.keys(sizes))('get better with every repair taken and end clear, with %s people', (size) => {
    let show = crossingShow(sizes[size]!)
    const spots = show.sets.map((s) => Object.values(s.positions).map((p) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`).sort())
    const start = findProblems(show).length
    expect(start).toBeGreaterThan(200)
    let now = start
    for (let i = 1; i < show.sets.length; i++)
      for (const kinds of [['collision'], ['tooFast'], ['bigStep']] as ProblemKind[][]) {
        const list = of(show, i, ...kinds)
        if (!list.length) continue
        const fixes = repairs(show, list)
        for (const f of fixes) {
          const is = findProblems(f.result).length
          expect(is).toBeLessThan(now)
          expect(of(f.result, i, 'collision').length).toBeLessThanOrEqual(of(show, i, 'collision').length)
        }
        const best = fixes.sort((a, b) => a.left - b.left)[0]
        if (!best) continue
        show = best.result
        now = findProblems(show).length
      }
    expect(now).toBeLessThanOrEqual(3)
    // Only who stands where has changed, never the picture.
    expect(show.sets.map((s) => Object.values(s.positions).map((p) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`).sort())).toEqual(spots)
  }, 60_000)
  it('says what each trade does, and asks more of the picture only when it helps more', () => {
    const show = crossingShow(sizes['a hundred and thirty']!)
    const fixes = repairs(show, of(show, 1, 'collision')).filter((f) => f.change)
    expect(fixes.at(-1)!.label).toBe('Trade spots between all sections')
    expect(fixes.map((f) => f.left)).toEqual(fixes.map((f) => f.left).sort((a, b) => b - a))
    expect(fixes.at(-1)!.change).toMatch(/^\d+ pairs too close now, none after\./)
    expect(whatToTry('collision', fixes)).toBeNull()
    expect(whatToTry('collision', [])).toMatch(/^Trading spots does not clear this/)
  })
  it('keeps people in a follow the leader, and drum majors, where they are', () => {
    const { show: s0, ids, all } = band({ T: 10, C: 10, DM: 1 })
    let show = place(s0, 0, all, [...ids.T!.map((_, i) => ({ x: i * 2, y: 20 })), ...ids.C!.map((_, i) => ({ x: i * 2, y: 32 })), { x: 9, y: 1 }])
    show = ops.addSet(show, 0, 16)
    show = place(show, 1, all, [...ids.T!.map((_, i) => ({ x: i * 2, y: 32 })), ...ids.C!.map((_, i) => ({ x: i * 2, y: 20 })), { x: 9, y: 1 }])
    const drawn = ops.putMove(show, 1, { id: 'm', kind: 'follow', performerIds: ids.T!.slice(0, 3), path: at([0, 20], [-20, 20]), smooth: false })
    for (const f of repairs(drawn, of(drawn, 1, 'collision'))) {
      expect(f.result.sets[1]!.moves).toEqual(drawn.sets[1]!.moves)
      for (const id of [...ids.T!.slice(0, 3), ...ids.DM!]) expect(f.result.sets[1]!.positions[id]).toEqual(drawn.sets[1]!.positions[id])
    }
  })
  it('does not send people back in a set nobody has written yet', () => {
    const { show: s0, ids } = showWith(12)
    let show = ops.addSet(s0, 0, 16)
    show = place(show, 1, ids, ids.map((_, i) => ({ x: 22 - i * 2, y: 30 })))
    show = ops.addSet(show, 1, 16)
    const fix = repairs(show, of(show, 1, 'collision')).at(-1)!
    expect(findProblems(fix.result)).toEqual([])
    expect(fix.result.sets[2]!.positions).toEqual(fix.result.sets[1]!.positions)
  })
})

describe('the easiest paths', () => {
  it('are never offered when more people would bump', () => {
    // Matching each section by itself is blind to the other one: the shortest walks here cut through each other.
    const { show: s0, ids, all } = band({ T: 10, C: 10 })
    let show = ops.addForm(s0, 0, form('a', 'line', ids.T!, at([-20, 20], [0, 20])))
    show = ops.addSet(ops.addForm(show, 0, form('b', 'line', ids.C!, at([10, 30], [10, 50]))), 0, 16)
    show = ops.addForm(show, 1, form('c', 'line', ids.T!, at([10, 24], [10, 44])))
    show = ops.addForm(show, 1, form('d', 'line', ids.C!, at([-20, 36], [0, 30])))
    expect(pairsTooClose(show, 1, all)).toBe(0)
    expect(pairsTooClose(reassignSet(show, 1, all, { mode: 'easy', withinSections: true }), 1, all)).toBeGreaterThan(0)
    expect(pairsTooClose(bestPaths(show, 1, all, { mode: 'easy', withinSections: true }), 1, all)).toBe(0)
  })
  it('never clear the next set by making this one worse, or the other way round', () => {
    const show = crossingShow({ F: 6, C: 8, A: 6, T: 8, B: 6 })
    const all = show.performers.map((p) => p.id)
    for (const index of [1, 2, 3])
      for (const withinSections of [true, false])
        for (const onward of [true, false]) {
          const next = bestPaths(show, index, all, { mode: 'easy', withinSections, onward })
          for (const i of [index, index + 1]) expect(pairsTooClose(next, i, all)).toBeLessThanOrEqual(pairsTooClose(show, i, all))
        }
  }, 30_000)
  it('leave the show alone when nothing gets better', () => {
    const { show: s0, ids } = showWith(4)
    const show = ops.nudge(ops.addSet(s0, 0, 8), 1, ids, 0, 8)
    for (const mode of ['easy', 'fair', 'smooth'] as const) expect(bestPaths(show, 1, ids, { mode, withinSections: true })).toBe(show)
  })
})

describe('what the writer meant', () => {
  it('is not flagged again', () => {
    const { ids, show: s0 } = showWith(2)
    const show = place(ops.addSet(s0, 0, 8), 1, ids, at([2, 20], [0, 20]))
    const key = problemsInto(show, 1)[0]!.key
    expect(problemsInto({ ...show, limits: { ...show.limits, quiet: [key] } }, 1)).toEqual([])
  })
})
