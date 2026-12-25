import { describe, expect, it } from 'vitest'
import { coordinateOf, describeX, describeY, stepsToFive } from '@core/coords'
import { FIELD_PRESETS, yardLines } from '@core/field'
import { formSpots } from '@core/forms'
import { dist, headingOf, rotate, turnBetween } from '@core/geometry'
import { newShow, SECTION_LIBRARY } from '@core/create'
import { compileShow } from '@core/motion'
import * as ops from '@core/ops'
import { packShow, unpackShow } from '@core/package'
import type { Form, Show } from '@core/types'

const hs = FIELD_PRESETS.highSchool

export function showWith(n: number): { show: Show; ids: string[] } {
  let show = ops.addSection(newShow(), { ...SECTION_LIBRARY[6]!, id: 'tpt' })
  const r = ops.addPerformers(show, 'tpt', n, { x: 0, y: 20 })
  show = r.show
  return { show, ids: r.ids }
}

describe('field', () => {
  it('uses rulebook measurements', () => {
    expect(hs.depth).toBeCloseTo(85.333, 3)
    expect(hs.hashes[0]!.y).toBeCloseTo(28.444, 3)
    expect(FIELD_PRESETS.college.hashes[0]!.y).toBeCloseTo(32, 6)
    expect(yardLines(hs)).toHaveLength(21)
    expect(yardLines(hs)[0]!.yard).toBe(0)
    expect(yardLines(hs)[10]!.yard).toBe(50)
    expect(yardLines(FIELD_PRESETS.canadian)[11]!.yard).toBe(55)
  })
})

describe('coordinates', () => {
  it('reads like a dot sheet', () => {
    const c = coordinateOf({ x: -18.5, y: 32 }, FIELD_PRESETS.college)
    expect(describeX(c, hs)).toBe('Side 1: 2.5 steps outside the 40')
    expect(describeY(c)).toBe('on the front hash')
    const d = coordinateOf({ x: 14, y: 12 }, FIELD_PRESETS.college)
    expect(describeX(d, hs)).toBe('Side 2: 2 steps inside the 40')
    expect(describeY(d)).toBe('12 steps behind the front side line')
    expect(describeX(coordinateOf({ x: 0, y: 0 }, hs), hs)).toBe('on the 50')
    expect(describeX(coordinateOf({ x: 1, y: 0 }, hs), hs)).toBe('Side 2: 1 step outside the 50')
  })
  it('measures step size', () => {
    expect(stepsToFive(8, 8)).toBe(8)
    expect(stepsToFive(16, 8)).toBe(4)
    expect(stepsToFive(0, 8)).toBe(Infinity)
  })
})

describe('geometry', () => {
  it('turns clockwise with the audience at the bottom', () => {
    const p = rotate({ x: 0, y: 1 }, { x: 0, y: 0 }, 90)
    expect(p.x).toBeCloseTo(1)
    expect(p.y).toBeCloseTo(0)
    expect(headingOf(0, -1)).toBe(0)
    expect(headingOf(1, 0)).toBe(90)
    expect(turnBetween(350, 10)).toBe(20)
  })
})

describe('forms', () => {
  const base = { id: 'f', slots: ['a', 'b', 'c', 'd', 'e'], spacing: 'fit', interval: 2 } as const
  it('spreads people evenly', () => {
    const line = formSpots({ ...base, kind: 'line', slots: [...base.slots], points: [{ x: 0, y: 0 }, { x: 8, y: 0 }] })
    expect(line.map((p) => p.x)).toEqual([0, 2, 4, 6, 8])
    const circle = formSpots({ ...base, kind: 'circle', slots: [...base.slots], points: [{ x: 0, y: 0 }, { x: 0, y: 10 }] } as Form)
    for (const p of circle) expect(dist(p, { x: 0, y: 0 })).toBeCloseTo(10, 1)
    expect(dist(circle[0]!, circle[1]!)).toBeCloseTo(dist(circle[3]!, circle[4]!), 2)
  })
  it('builds blocks away from the audience', () => {
    const block = formSpots({ ...base, kind: 'block', slots: [...base.slots], files: 3, points: [{ x: 0, y: 10 }, { x: 4, y: 10 }] } as Form)
    expect(block[3]).toEqual({ x: 0, y: 12 })
  })
})

describe('motion', () => {
  it('marches straight by default and holds', () => {
    const { ids, show: s0 } = showWith(2)
    let show = ops.addSet(s0, 0, 8)
    show = ops.nudge(show, 1, ids, 0, 8)
    show = ops.updateSet(show, 1, { hold: 4 })
    const c = compileShow(show)
    expect(c.total).toBe(12)
    expect(c.at(ids[0]!, 4).y).toBeCloseTo(24)
    expect(c.at(ids[0]!, 10).y).toBeCloseTo(28)
  })
  it('follows the leader over the same ground', () => {
    const { ids, show: s0 } = showWith(4) // x = 0, 2, 4, 6 at y 20; leader on the right
    const line = ids.slice().reverse()
    let show = ops.addSet(s0, 0, 8)
    show = ops.putMove(show, 1, { id: 'm', kind: 'follow', performerIds: line, path: [{ x: 6, y: 20 }, { x: 6, y: 28 }], smooth: false })
    const end = show.sets[1]!.positions
    expect(end[line[0]!]).toEqual({ x: 6, y: 28 })
    expect(end[line[3]!]!.x).toBeCloseTo(6)
    expect(end[line[3]!]!.y).toBeCloseTo(22)
    const c = compileShow(show)
    // Halfway, the last person has only reached x = 4.
    expect(c.at(line[3]!, 4).x).toBeCloseTo(4)
    expect(c.at(line[3]!, 4).y).toBeCloseTo(20)
    expect(c.travels(1)[c.indexOf.get(line[3]!)!]!.pace).toBeCloseTo(1, 1)
  })
  it('swings a gate about its pivot', () => {
    const { ids, show: s0 } = showWith(3)
    let show = ops.addSet(s0, 0, 8)
    show = ops.putMove(show, 1, { id: 'g', kind: 'gate', performerIds: ids, pivot: { x: 0, y: 20 }, degrees: 90 })
    const c = compileShow(show)
    expect(dist(c.at(ids[2]!, 4), { x: 0, y: 20 })).toBeCloseTo(4)
    expect(show.sets[1]!.positions[ids[2]!]!.y).toBeCloseTo(16)
  })
  it('hits waypoints on their counts and ripples', () => {
    const { ids, show: s0 } = showWith(2)
    let show = ops.nudge(ops.addSet(s0, 0, 8), 1, ids, 0, 8)
    show = ops.putMove(show, 1, { id: 'w', kind: 'waypoints', performerIds: [ids[0]!], stops: { [ids[0]!]: [{ count: 4, at: { x: -4, y: 20 } }] } })
    show = ops.putMove(show, 1, { id: 'r', kind: 'straight', performerIds: [ids[1]!], delay: 2 })
    const c = compileShow(show)
    expect(c.at(ids[0]!, 4)).toEqual({ x: -4, y: 20 })
    expect(c.at(ids[1]!, 2).y).toBeCloseTo(20)
    expect(c.at(ids[1]!, 8 - 1e-9).y).toBeCloseTo(28)
  })
})

describe('edits', () => {
  it('keeps a form alive when its people are moved together, and lets one go when dragged alone', () => {
    const { ids, show: s0 } = showWith(4)
    let show = ops.addForm(s0, 0, { id: 'f', kind: 'line', slots: ids, spacing: 'fit', interval: 2, points: [{ x: 0, y: 0 }, { x: 12, y: 0 }] })
    expect(show.sets[0]!.positions[ids[1]!]!.x).toBe(4)
    show = ops.nudge(show, 0, ids, 0, 5)
    expect(show.sets[0]!.forms[0]!.points[0]!.y).toBe(5)
    show = ops.nudge(show, 0, [ids[1]!], 0, 5)
    expect(show.sets[0]!.forms[0]!.slots[1]).toBeNull()
  })
  it('closes the hole when someone leaves', () => {
    const { ids, show: s0 } = showWith(5)
    const show = ops.addForm(s0, 0, { id: 'f', kind: 'line', slots: ids, spacing: 'fit', interval: 2, points: [{ x: 0, y: 0 }, { x: 12, y: 0 }] })
    const after = ops.removePerformers(show, [ids[2]!], 'close')
    expect(Object.values(after.sets[0]!.positions).map((p) => p.x)).toEqual([0, 4, 8, 12])
    const gap = ops.removePerformers(show, [ids[2]!], 'gap')
    expect(Object.values(gap.sets[0]!.positions).map((p) => p.x)).toEqual([0, 3, 9, 12])
  })
  it('splits a move without changing where people walk', () => {
    const { ids, show: s0 } = showWith(2)
    const show = ops.nudge(ops.addSet(s0, 0, 16), 1, ids, 8, 8)
    const split = ops.splitSet(show, 1, 6)
    expect(split.sets.map((s) => s.name)).toEqual(['1', '1A', '2'])
    for (const t of [0, 3, 6, 9, 16]) expect(dist(compileShow(split).at(ids[0]!, t), compileShow(show).at(ids[0]!, t))).toBeLessThan(1e-6)
  })
  it('swaps two people from a set onward', () => {
    const { ids, show: s0 } = showWith(2)
    let show = ops.addSet(ops.addSet(s0, 0, 8), 1, 8)
    show = ops.swapPerformers(show, 1, ids[0]!, ids[1]!, true)
    expect(show.sets[0]!.positions[ids[0]!]!.x).toBe(0)
    expect(show.sets[1]!.positions[ids[0]!]!.x).toBe(2)
    expect(show.sets[2]!.positions[ids[0]!]!.x).toBe(2)
  })
  it('knows which dots changed since a version', () => {
    const { ids, show: s0 } = showWith(3)
    const v1 = ops.takeRevision(s0, 'Camp')
    const v2 = ops.nudge(v1, 0, [ids[1]!], 1, 0)
    expect(ops.changesSince(v2, v2.revisions[0]!).map((c) => c.performerId)).toEqual([ids[1]])
  })
  it('slides a boundary without moving later sets', () => {
    const { show: s0 } = showWith(1)
    let show = ops.addSet(ops.addSet(s0, 0, 16), 1, 16)
    show = ops.slideBoundary(show, 1, -4)
    expect(show.sets.map((s) => s.counts)).toEqual([0, 12, 20])
  })
})

describe('file', () => {
  it('round-trips a show with its audio', () => {
    const { show } = showWith(3)
    const media = { a: { name: 'opener.mp3', type: 'audio/mpeg', data: new Uint8Array([1, 2, 3]) } }
    const back = unpackShow(packShow(show, media))
    expect(back.show).toEqual(show)
    expect(back.media).toEqual(media)
  })
  it('explains a damaged file', () => {
    expect(() => unpackShow(new Uint8Array([1, 2, 3]))).toThrow(/damaged/)
  })
})
