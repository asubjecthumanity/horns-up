import { describe, expect, it } from 'vitest'
import * as arrange from '@core/arrange'
import { describeX, coordinateOf } from '@core/coords'
import { FIELD_PRESETS, snapTo } from '@core/field'
import { formSpots } from '@core/forms'
import { dist } from '@core/geometry'
import * as ops from '@core/ops'
import { coverAndDress } from '@core/tidy'
import type { Form, Pt, Show } from '@core/types'
import { showWith } from './helpers'

function standing(spots: Pt[]): { show: Show; ids: string[] } {
  const { show, ids } = showWith(spots.length)
  return { show: ops.setPositions(show, 0, Object.fromEntries(ids.map((id, i) => [id, spots[i]!]))), ids }
}
const where = (show: Show, ids: string[]): Pt[] => ids.map((id) => show.sets[0]!.positions[id]!)
const gaps = (p: Pt[]): number[] => p.slice(1).map((q, i) => dist(p[i]!, q))

describe('snapping', () => {
  it('lands on hashes that fall between two steps', () => {
    for (const key of ['college', 'nfl', 'canadian', 'highSchoolExact'] as const) {
      const field = FIELD_PRESETS[key]
      for (const h of field.hashes) for (const grid of [0.5, 1, 2, 4]) expect(snapTo({ x: 3.1, y: h.y + 0.02 }, grid, field).y).toBe(h.y)
      expect(snapTo({ x: 3.1, y: field.depth + 0.1 }, 1, field)).toEqual({ x: 3, y: field.depth })
    }
  })
  it('still finds the whole steps either side of a hash', () => {
    const { nfl } = FIELD_PRESETS
    const y = nfl.hashes[0]!.y
    expect(snapTo({ x: 0, y: Math.floor(y) }, 1, nfl).y).toBe(Math.floor(y))
    expect(snapTo({ x: 0, y: Math.ceil(y) }, 1, nfl).y).toBe(Math.ceil(y))
  })
  it('leaves people alone who already stand on a hash', () => {
    const { show, ids } = standing([{ x: 0, y: FIELD_PRESETS.nfl.hashes[1]!.y }])
    const pro = { ...show, field: FIELD_PRESETS.nfl }
    expect(ops.snapSelection(pro, 0, ids, 1)).toBe(pro)
  })
})

describe('spreading evenly', () => {
  const arc = (angles: number[]): Pt[] => angles.map((a) => ({ x: 20 * Math.sin((a * Math.PI) / 180), y: 30 - 20 * Math.cos((a * Math.PI) / 180) }))
  it('keeps an arc an arc', () => {
    const { show, ids } = standing(arc([-60, -50, -43, -30, -22, -10, 5, 14, 31, 40, 48, 60]))
    const after = where(arrange.spreadEvenly(show, 0, ids)!, ids)
    const g = gaps(after)
    expect(Math.max(...g) - Math.min(...g)).toBeLessThan(0.1)
    for (const p of after) expect(Math.abs(dist(p, { x: 0, y: 30 }) - 20)).toBeLessThan(0.3)
    expect([after[0], after.at(-1)]).toEqual([where(show, ids)[0], where(show, ids).at(-1)])
  })
  it('closes the holes in a shape and leaves the shape alive', () => {
    const { show: s0, ids } = showWith(6)
    const form: Form = { id: 'f', kind: 'arc', slots: ids, spacing: 'fit', interval: 2, points: [{ x: -10, y: 20 }, { x: 0, y: 28 }, { x: 10, y: 20 }] }
    const show = ops.nudge(ops.addForm(s0, 0, form), 0, [ids[2]!], 0, 9)
    const rest = ids.filter((_, i) => i !== 2)
    const next = arrange.spreadEvenly(show, 0, rest)!
    expect(next.sets[0]!.forms[0]!.slots).toEqual(rest)
    expect(new Set(gaps(where(next, rest)).map((g) => g.toFixed(1))).size).toBe(1)
  })
  it('says no to a block instead of flattening it', () => {
    const { show, ids } = standing(Array.from({ length: 12 }, (_, i) => ({ x: (i % 4) * 2, y: 20 + Math.floor(i / 4) * 2 })))
    expect(arrange.spreadEvenly(show, 0, ids)).toBeNull()
  })
  it('straightens only when asked to', () => {
    const { show, ids } = standing([{ x: 0, y: 20 }, { x: 3, y: 21 }, { x: 5, y: 19 }, { x: 9, y: 20 }])
    expect(where(arrange.straighten(show, 0, ids), ids)).toEqual([0, 3, 6, 9].map((x) => ({ x, y: 20 })))
  })
})

describe('tidying people on a shape', () => {
  it('lets the shape go instead of leaving it full of holes', () => {
    const { show: s0, ids } = showWith(9)
    const show = ops.addForm(s0, 0, { id: 'f', kind: 'circle', slots: ids, spacing: 'fit', interval: 2, points: [{ x: 0, y: 30 }, { x: 7.3, y: 30 }] })
    expect(ops.snapSelection(show, 0, ids, 1).sets[0]!.forms).toEqual([])
    expect(coverAndDress(show, 0, ids).sets[0]!.forms).toEqual([])
    // One person dragged off is different: their place stays open.
    expect(ops.nudge(show, 0, [ids[0]!], 0, 5).sets[0]!.forms[0]!.slots[0]).toBeNull()
  })
  it('keeps an exact interval when a line becomes a block', () => {
    const { ids } = showWith(20)
    const line: Form = { id: 'f', kind: 'line', slots: ids, spacing: 'interval', interval: 3, points: [{ x: -30, y: 20 }, { x: 30, y: 20 }] }
    const block = arrange.formAs(line, 'block')
    const spots = formSpots(block)
    expect(dist(spots[0]!, spots[1]!)).toBeCloseTo(3)
    expect(dist(spots[0]!, spots[block.files!]!)).toBeCloseTo(3)
    expect(spots[0]!.x + spots[block.files! - 1]!.x).toBeCloseTo(0)
  })
  it('keeps everyone on a spiral that is made larger', () => {
    const { show: s0, ids } = showWith(16)
    const show = ops.addForm(s0, 0, { id: 'f', kind: 'spiral', slots: ids, spacing: 'fit', interval: 2, turns: 2, points: [{ x: 0, y: 40 }, { x: 24, y: 40 }] })
    const big = ops.scaleSelection(show, 0, ids, 1.5, 1.5)
    formSpots(big.sets[0]!.forms[0]!).forEach((p, i) => expect(dist(p, where(big, ids)[i]!)).toBeLessThan(0.05))
  })
})

it('calls the end of the field the goal line', () => {
  const hs = FIELD_PRESETS.highSchool
  expect(describeX(coordinateOf({ x: -80, y: 10 }, hs), hs)).toBe('Side 1: on the goal line')
  expect(describeX(coordinateOf({ x: 78, y: 10 }, hs), hs)).toBe('Side 2: 2 steps inside the goal line')
})
