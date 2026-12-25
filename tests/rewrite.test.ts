import { describe, expect, it } from 'vitest'
import { newShow, SECTION_LIBRARY } from '@core/create'
import { dist } from '@core/geometry'
import { placeOf } from '@core/lines'
import { compileShow } from '@core/motion'
import * as ops from '@core/ops'
import { packShow, unpackShow } from '@core/package'
import { choicesFor, costInWords, describeSituation, makeRewriter, recommend, sparePeople, suggestTakers, type Choice, type Option, type Situation } from '@core/rewrite'
import type { Form, Pt, Show } from '@core/types'
import { changedSince, makeSheet } from '@share/words'
import { showWith } from './helpers'

/** Trumpets standing wherever `spots` says, not on any form, in `sets` identical sets. */
function loose(spots: Pt[], sets = 1): { show: Show; ids: string[] } {
  const { show: s0, ids } = showWith(spots.length)
  let show = ops.setPositions(s0, 0, Object.fromEntries(ids.map((id, i) => [id, spots[i]!])))
  for (let i = 1; i < sets; i++) show = ops.addSet(show, i - 1, 8)
  return { show, ids }
}
const row = (n: number, gap = 2, y = 20): Pt[] => Array.from({ length: n }, (_, i) => ({ x: i * gap, y }))
const form = (over: Partial<Form> & Pick<Form, 'kind' | 'points' | 'slots'>): Form => ({ id: 'f', spacing: 'fit', interval: 2, ...over })
const leaves = (show: Show, ids: string[], takers = suggestTakers(show, ids)): Situation => ({ kind: 'leave', ids, takers })
const joins = (sectionId: string, over: Partial<Extract<Situation, { kind: 'join' }>> = {}): Situation => ({ kind: 'join', sectionId, names: ['Ava Lopez'], spots: [], beside: null, ...over })
const planOf = (show: Show, s: Situation, option: Option, overrides?: Record<string, Choice>) => makeRewriter(show, s).plan(option, overrides)
const moved = (plan: ReturnType<typeof planOf>, set = 0): string[] => plan.sets[set]!.moves.filter((m) => m.from && m.to).map((m) => m.id)
const freeze = <T>(o: T): T => {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o)
    Object.values(o).forEach(freeze)
  }
  return o
}
const complete = (show: Show): void => {
  const ids = new Set(show.performers.map((p) => p.id))
  for (const set of show.sets) {
    expect(new Set(Object.keys(set.positions))).toEqual(ids)
    for (const p of Object.values(set.positions)) expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true)
    for (const f of set.forms) for (const s of f.slots) if (s) expect(ids.has(s)).toBe(true)
    for (const m of set.moves) for (const id of m.performerIds) expect(ids.has(id)).toBe(true)
  }
}

describe('reading the picture', () => {
  const one = () => 'tpt'
  const at = (show: Show, id: string) => placeOf(show.sets[0]!, id, one)
  it('finds a line and where someone stands in it', () => {
    const { show, ids } = loose(row(9))
    const p = at(show, ids[2]!)
    expect(p.kind).toBe('row')
    if (p.kind === 'row') expect([p.ids.length, Math.min(p.at, 8 - p.at), p.closed]).toEqual([9, 2, false])
  })
  it('finds a line for the person at its end', () => {
    const { show, ids } = loose(row(6))
    const p = at(show, ids[0]!)
    expect(p.kind === 'row' && p.ids.length).toBe(6)
  })
  it('follows a curve', () => {
    const { show, ids } = loose(Array.from({ length: 12 }, (_, i) => ({ x: 20 * Math.cos((i * Math.PI) / 11), y: 30 + 20 * Math.sin((i * Math.PI) / 11) })))
    const p = at(show, ids[5]!)
    expect(p.kind === 'row' && p.ids.length).toBe(12)
  })
  it('knows a ring from a line', () => {
    const { show, ids } = loose(Array.from({ length: 16 }, (_, i) => ({ x: 10 * Math.cos((i * Math.PI) / 8), y: 30 + 10 * Math.sin((i * Math.PI) / 8) })))
    const p = at(show, ids[3]!)
    expect(p.kind === 'row' && p.closed && p.ids.length).toBe(16)
  })
  it('knows a block, and which way is back', () => {
    const { show, ids } = loose(Array.from({ length: 20 }, (_, i) => ({ x: (i % 5) * 2, y: 20 + Math.floor(i / 5) * 2 })))
    const p = at(show, ids[7]!)
    expect(p.kind).toBe('block')
    if (p.kind === 'block') expect([p.behind, p.ahead]).toEqual([[ids[12], ids[17]], [ids[2]]])
  })
  it('reads two ranks as lines, not a block', () => {
    const { show, ids } = loose([...row(8, 2, 20), ...row(8, 2, 24)])
    const p = at(show, ids[3]!)
    expect(p.kind === 'row' && p.ids.length).toBe(8)
  })
  it('leaves scattered people alone', () => {
    const { show, ids } = loose([{ x: 0, y: 10 }, { x: 9, y: 23 }, { x: -17, y: 31 }, { x: 21, y: 44 }, { x: -30, y: 12 }])
    expect(at(show, ids[1]!).kind).toBe('apart')
  })
})

describe('someone leaves', () => {
  it('re-spaces a living form end to end', () => {
    const { show: s0, ids } = showWith(9)
    const show = freeze(ops.addForm(s0, 0, form({ kind: 'line', points: [{ x: 0, y: 20 }, { x: 16, y: 20 }], slots: ids })))
    const plan = planOf(show, leaves(show, [ids[4]!]), 'close')
    complete(plan.show)
    const xs = plan.show.performers.map((p) => plan.show.sets[0]!.positions[p.id]!.x)
    expect(xs[0]).toBeCloseTo(0)
    expect(xs[7]).toBeCloseTo(16)
    for (let i = 1; i < 8; i++) expect(xs[i]! - xs[i - 1]!).toBeCloseTo(16 / 7)
    expect(plan.sets[0]!.largestShift).toBeLessThan(2)
  })
  it('moves nobody when the end of a form leaves', () => {
    const { show: s0, ids } = showWith(6)
    const show = ops.addForm(s0, 0, form({ kind: 'arc', points: [{ x: -10, y: 20 }, { x: 0, y: 26 }, { x: 10, y: 20 }], slots: ids }))
    const plan = planOf(show, leaves(show, [ids[5]!]), 'close')
    expect(plan.newDots).toBe(0)
    expect(plan.people).toEqual([])
    complete(plan.show)
  })
  it('closes a living block from the back of the file', () => {
    const { show: s0, ids } = showWith(15)
    const show = ops.addForm(s0, 0, form({ kind: 'block', files: 5, points: [{ x: 0, y: 20 }, { x: 8, y: 20 }], slots: ids }))
    const plan = planOf(show, leaves(show, [ids[1]!]), 'close')
    expect(moved(plan).sort()).toEqual([ids[6], ids[11]].sort())
    expect(plan.show.sets[0]!.positions[ids[6]!]).toEqual({ x: 2, y: 20 })
    expect(plan.show.sets[0]!.positions[ids[11]!]).toEqual({ x: 2, y: 22 })
    expect(plan.show.sets[0]!.forms[0]!.slots[11]).toBeNull()
    complete(plan.show)
  })
  it('slides only the shorter side of a loose line', () => {
    const { show, ids } = loose(row(10))
    const plan = planOf(show, leaves(show, [ids[2]!]), 'close')
    expect(moved(plan).sort()).toEqual([ids[0], ids[1]].sort())
    expect(plan.show.sets[0]!.positions[ids[1]!]).toEqual({ x: 4, y: 20 })
    expect(plan.show.sets[0]!.positions[ids[0]!]).toEqual({ x: 2, y: 20 })
  })
  it('closes the same way every time when both sides are even', () => {
    const { show, ids } = loose(row(9), 3)
    const flipped = ops.setPositions(show, 1, Object.fromEntries(ids.map((id, i) => [id, { x: 16 - i * 2, y: 40 }])))
    const plan = planOf(flipped, leaves(flipped, [ids[4]!]), 'close')
    expect(moved(plan, 0).sort()).toEqual(moved(plan, 1).sort())
    expect(moved(plan, 0)).toHaveLength(4)
  })
  it('evens out a loose ring', () => {
    const { show, ids } = loose(Array.from({ length: 16 }, (_, i) => ({ x: 10 * Math.cos((i * Math.PI) / 8), y: 30 + 10 * Math.sin((i * Math.PI) / 8) })))
    const plan = planOf(show, leaves(show, [ids[3]!]), 'close')
    const left = ids.filter((_, i) => i !== 3).map((id) => plan.show.sets[0]!.positions[id]!)
    const gaps = left.map((p, i) => dist(p, left[(i + 1) % left.length]!))
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(0.15)
    expect(plan.sets[0]!.largestShift).toBeLessThan(2.2)
    // The far side of the ring hardly notices.
    expect(dist(plan.show.sets[0]!.positions[ids[11]!]!, show.sets[0]!.positions[ids[11]!]!)).toBeLessThan(0.3)
  })
  it('covers down a loose block and touches nobody else', () => {
    const { show, ids } = loose(Array.from({ length: 20 }, (_, i) => ({ x: (i % 5) * 2, y: 20 + Math.floor(i / 5) * 2 })))
    const plan = planOf(show, leaves(show, [ids[7]!]), 'close')
    expect(moved(plan).sort()).toEqual([ids[12], ids[17]].sort())
  })
  it('leaves scattered pictures alone', () => {
    const { show, ids } = loose([{ x: 0, y: 10 }, { x: 9, y: 23 }, { x: -17, y: 31 }, { x: 21, y: 44 }, { x: -30, y: 12 }])
    expect(planOf(show, leaves(show, [ids[1]!]), 'close').newDots).toBe(0)
  })
  it('does not pull people off another form', () => {
    const { show: s0, ids } = showWith(12)
    const spots = row(12)
    let show = ops.setPositions(s0, 0, Object.fromEntries(ids.map((id, i) => [id, spots[i]!])))
    show = ops.addForm(show, 0, form({ kind: 'line', points: [spots[6]!, spots[11]!], slots: ids.slice(6) }))
    const plan = planOf(show, leaves(show, [ids[3]!]), 'close')
    expect(plan.show.sets[0]!.forms[0]!.slots).toEqual(ids.slice(6))
    expect(moved(plan).every((id) => ids.indexOf(id) < 6)).toBe(true)
  })
  it('keeps an open spot when the hole stays, without touching a single dot', () => {
    const { show, ids } = loose(row(8), 4)
    const named = ops.updatePerformer(show, ids[3]!, { name: 'Sam', notes: 'Knee brace', minStepsToFive: 8 })
    const plan = planOf(named, leaves(named, [ids[3]!]), 'hole')
    expect(plan.show.sets).toBe(named.sets)
    const spot = plan.show.performers.find((p) => p.id === ids[3])!
    expect(spot).toEqual({ id: ids[3], sectionId: 'tpt', number: 4, vacant: true })
    expect(plan.gapSets).toBe(4)
    expect(plan.people).toEqual([])
    expect(costInWords(plan, leaves(named, [ids[3]!]))).toBe('Nobody gets new dots')
  })
  it('changes exactly one person when someone takes the spot', () => {
    const { show: s0, ids } = showWith(10)
    let show = ops.addForm(s0, 0, form({ kind: 'line', points: [{ x: 0, y: 20 }, { x: 18, y: 20 }], slots: ids }))
    show = ops.addSet(show, 0, 16)
    show = ops.addForm(show, 1, form({ id: 'g', kind: 'circle', points: [{ x: 0, y: 40 }, { x: 0, y: 50 }], slots: ids }))
    show = ops.setFacing(show, 1, [ids[3]!], 90)
    show = freeze(ops.putMove(show, 1, { id: 'm', kind: 'curve', bend: 3, performerIds: [ids[3]!] }))
    const situation = leaves(show, [ids[3]!], { [ids[3]!]: ids[9]! })
    const plan = planOf(show, situation, 'fill')
    complete(plan.show)
    expect(plan.people).toEqual([ids[9]])
    expect([plan.newDots, plan.setsTouched]).toEqual([2, 2])
    for (const i of [0, 1]) expect(plan.show.sets[i]!.positions[ids[9]!]).toEqual(show.sets[i]!.positions[ids[3]!])
    expect(plan.show.sets[1]!.facings[ids[9]!]).toBe(90)
    expect(plan.show.sets[1]!.moves[0]!.performerIds).toEqual([ids[9]])
    expect(plan.show.sets[0]!.forms[0]!.slots[3]).toBe(ids[9])
    expect(costInWords(plan, situation)).toBe('One person, 2 sets')
  })
  it('lets one set answer differently', () => {
    const { show, ids } = loose(row(9), 3)
    const situation = leaves(show, [ids[2]!])
    const plan = planOf(show, situation, 'close', { [show.sets[1]!.id]: 'hole' })
    complete(plan.show)
    expect(plan.sets.map((s) => s.changed)).toEqual([2, 0, 2])
    expect(plan.sets.map((s) => s.gaps.length)).toEqual([0, 1, 0])
    expect(plan.show.performers).toHaveLength(8)
    const mixed = planOf(show, situation, 'hole', { [show.sets[2]!.id]: 'fill' })
    complete(mixed.show)
    expect(mixed.sets.map((s) => s.changed)).toEqual([0, 0, 1])
  })
  it('handles several people at once', () => {
    const { show, ids } = loose(row(12), 2)
    const situation = leaves(show, [ids[4]!, ids[5]!])
    const close = planOf(show, situation, 'close')
    complete(close.show)
    const xs = close.show.performers.map((p) => close.show.sets[0]!.positions[p.id]!.x).sort((a, b) => a - b)
    for (let i = 1; i < xs.length; i++) expect(xs[i]! - xs[i - 1]!).toBeCloseTo(2)
    const fill = planOf(show, situation, 'fill')
    complete(fill.show)
    expect(fill.people).toHaveLength(2)
    expect(new Set(Object.values(suggestTakers(show, situation.kind === 'leave' ? situation.ids : []))).size).toBe(2)
  })
  it('agrees with the change list that gets printed', () => {
    const { show, ids } = loose(row(11), 3)
    const before = ops.takeRevision(show, 'Before')
    for (const option of ['close', 'fill', 'hole'] as const) {
      const plan = planOf(show, leaves(show, [ids[3]!]), option)
      const changes = changedSince(makeSheet(plan.show, 0.25), before.revisions[0]!)
      expect(changes.people).toEqual(new Set(plan.people))
      expect([...changes.sets.values()].reduce((n, sets) => n + sets.size, 0)).toBe(plan.newDots)
    }
  })
  it('slides mid-move spots along with the people', () => {
    const { show: s0, ids } = loose(row(9), 2)
    const back = ops.setPositions(s0, 1, Object.fromEntries(ids.map((id, i) => [id, { x: i * 2, y: 40 }])))
    const show = ops.addStops(back, 1, 4, { [ids[1]!]: { x: 2, y: 34 }, [ids[8]!]: { x: 16, y: 34 } })
    const plan = planOf(show, leaves(show, [ids[2]!]), 'close')
    const m = plan.show.sets[1]!.moves[0]!
    expect(m.kind === 'waypoints' && [m.stops[ids[1]!]![0]!.at, m.stops[ids[8]!]![0]!.at]).toEqual([{ x: 4, y: 34 }, { x: 16, y: 34 }])
  })
})

describe('someone joins', () => {
  it('falls in at the end of a loose line', () => {
    const { show, ids } = loose(row(6), 2)
    const plan = planOf(show, joins('tpt'), 'end')
    complete(plan.show)
    expect(plan.newDots).toBe(0)
    const ava = plan.show.performers.find((p) => p.name === 'Ava Lopez')!
    expect(ava.number).toBe(7)
    expect([-2, 12]).toContain(plan.show.sets[0]!.positions[ava.id]!.x)
    expect(plan.show.sets[0]!.positions[ava.id]!.y).toBeCloseTo(20)
    expect(plan.people).toEqual([ava.id])
    expect(costInWords(plan, joins('tpt'))).toBe('Nobody else gets new dots')
    expect(ids.every((id) => plan.show.sets[1]!.positions[id])).toBe(true)
  })
  it('opens up beside a chosen person, moving the shorter side', () => {
    const { show, ids } = loose(row(10))
    const plan = planOf(show, joins('tpt', { beside: ids[7]! }), 'beside')
    complete(plan.show)
    expect(moved(plan).sort()).toEqual([ids[8], ids[9]].sort())
    const ava = plan.show.performers.at(-1)!
    expect(plan.show.sets[0]!.positions[ava.id]).toEqual({ x: 16, y: 20 })
  })
  it.each([
    ['line', [{ x: 0, y: 20 }, { x: 14, y: 20 }]],
    ['arc', [{ x: -8, y: 20 }, { x: 0, y: 25 }, { x: 8, y: 20 }]],
  ] as const)('grows a living %s by one interval', (kind, points) => {
    const { show: s0, ids } = showWith(8)
    const show = ops.addForm(s0, 0, form({ kind, points: [...points], slots: ids }))
    const plan = planOf(show, joins('tpt'), 'end')
    complete(plan.show)
    expect(plan.newDots).toBe(0)
    expect(plan.show.sets[0]!.forms[0]!.slots).toHaveLength(9)
    const beside = planOf(show, joins('tpt', { beside: ids[5]! }), 'beside')
    complete(beside.show)
    expect(beside.newDots).toBe(2)
  })
  it('re-spaces a ring', () => {
    const { show: s0, ids } = showWith(8)
    const show = ops.addForm(s0, 0, form({ kind: 'circle', points: [{ x: 0, y: 40 }, { x: 0, y: 50 }], slots: ids }))
    const plan = planOf(show, joins('tpt', { beside: ids[2]! }), 'beside')
    complete(plan.show)
    const slots = plan.show.sets[0]!.forms[0]!.slots
    expect(slots).toHaveLength(9)
    expect(slots[3]).toBe(plan.show.performers.at(-1)!.id)
  })
  it('joins a block at the back', () => {
    const { show: s0, ids } = showWith(12)
    const show = ops.addForm(s0, 0, form({ kind: 'block', files: 4, points: [{ x: 0, y: 20 }, { x: 6, y: 20 }], slots: ids }))
    const plan = planOf(show, joins('tpt', { beside: ids[2]! }), 'beside')
    complete(plan.show)
    expect(plan.newDots).toBe(0)
    expect(plan.show.sets[0]!.positions[plan.show.performers.at(-1)!.id]).toEqual({ x: 4, y: 26 })
  })
  it('takes an open spot and its number', () => {
    const { show: s0, ids } = loose(row(8), 3)
    const gone = planOf(s0, leaves(s0, [ids[3]!]), 'hole').show
    const situation = joins('tpt', { spots: [ids[3]!] })
    const plan = planOf(gone, situation, 'spot')
    complete(plan.show)
    const ava = plan.show.performers.find((p) => p.name === 'Ava Lopez')!
    expect([ava.number, ava.vacant, plan.newDots, plan.show.performers.length]).toEqual([4, undefined, 0, 8])
    expect(plan.show.sets[2]!.positions[ava.id]).toEqual(s0.sets[2]!.positions[ids[3]!])
    expect(choicesFor(situation, 'spot')).toContain('end')
    const mixed = planOf(gone, situation, 'spot', { [gone.sets[1]!.id]: 'end' })
    complete(mixed.show)
  })
  it('gives new people the move their neighbour makes', () => {
    const { show: s0, ids } = loose(row(6), 2)
    const show = ops.putMove(s0, 1, { id: 'm', kind: 'follow', smooth: false, performerIds: [...ids].reverse(), path: [{ x: 10, y: 20 }, { x: 10, y: 36 }] })
    const plan = planOf(show, joins('tpt', { beside: ids[0]! }), 'beside')
    complete(plan.show)
    const ava = plan.show.performers.at(-1)!.id
    expect(plan.show.sets[0]!.positions[ava]).toEqual({ x: -2, y: 20 })
    expect(plan.show.sets[1]!.moves[0]!.performerIds.at(-1)).toBe(ava)
  })
  it('stays on the field and off other people', () => {
    const { show } = loose(row(41, 4, 83).map((p) => ({ x: p.x - 80, y: p.y })))
    const plan = planOf(show, joins('tpt', { names: ['', '', ''] }), 'end')
    complete(plan.show)
    const pts = Object.values(plan.show.sets[0]!.positions)
    pts.forEach((p, i) => pts.slice(i + 1).forEach((q) => expect(dist(p, q)).toBeGreaterThan(1.3)))
    for (const p of pts) expect(Math.abs(p.x) <= 80 && p.y <= 84).toBe(true)
  })
  it('works for the first person in a section', () => {
    const show = ops.addSection(loose(row(6), 2).show, { ...SECTION_LIBRARY[7]!, id: 'mel' })
    const plan = planOf(show, joins('mel'), 'end')
    complete(plan.show)
    expect(plan.show.performers.at(-1)).toMatchObject({ sectionId: 'mel', number: 1 })
    const empty = ops.addSection(newShow(), { ...SECTION_LIBRARY[7]!, id: 'mel' })
    complete(planOf(empty, joins('mel'), 'end').show)
  })
})

describe('changing instrument and trading', () => {
  const two = (): { show: Show; t: string[]; m: string[] } => {
    const { show: s0, ids: t } = loose(row(8))
    const r = ops.addPerformers(ops.addSection(s0, { ...SECTION_LIBRARY[7]!, id: 'mel' }), 'mel', 6, { x: 30, y: 40 })
    return { show: ops.addSet(r.show, 0, 16), t, m: r.ids }
  }
  it('can keep the dots and only change the label', () => {
    const { show, t } = two()
    const plan = planOf(show, { kind: 'switch', id: t[2]!, sectionId: 'mel', spot: null }, 'stay')
    expect(plan.show.sets).toEqual(show.sets)
    expect(plan.show.performers.find((p) => p.id === t[2])).toMatchObject({ sectionId: 'mel', number: 7 })
    expect(plan.people).toEqual([t[2]])
  })
  it('can move over and close up behind', () => {
    const { show, t } = two()
    const plan = planOf(show, { kind: 'switch', id: t[2]!, sectionId: 'mel', spot: null }, 'close')
    complete(plan.show)
    expect(plan.show.sets[0]!.positions[t[2]!]!.y).toBeCloseTo(40)
    expect(moved(plan)).toHaveLength(3)
    expect(plan.show.performers).toHaveLength(14)
  })
  it('leaves the hole it says it leaves, even in a line both sections share', () => {
    // C3 stands in the middle of one long line with the tenor saxes further along it, on a live form and on loose dots.
    const mixed = (live: boolean): { show: Show; c: string[]; x: string[] } => {
      const section = (code: string) => ({ ...SECTION_LIBRARY.find((s) => s.code === code)!, id: code })
      let show = ops.addSection(ops.addSection(newShow(), section('C')), section('X'))
      const c = ops.addPerformers(show, 'C', 6)
      const x = ops.addPerformers(c.show, 'X', 4)
      const order = [...c.ids, ...x.ids]
      show = x.show
      show = live
        ? ops.addForm(show, 0, form({ kind: 'line', points: [{ x: -9, y: 20 }, { x: 9, y: 20 }], slots: order }))
        : ops.setPositions(show, 0, Object.fromEntries(order.map((id, i) => [id, { x: -9 + i * 2, y: 20 }])))
      show = ops.addSet(show, 0, 16)
      return { show: ops.nudge(show, 1, order, 0, 8), c: c.ids, x: x.ids }
    }
    for (const live of [true, false]) {
      const { show, c } = mixed(live)
      const situation: Situation = { kind: 'switch', id: c[2]!, sectionId: 'X', spot: null }
      const plan = planOf(show, situation, 'hole')
      complete(plan.show)
      plan.show.sets.forEach((set, i) => {
        const old = show.sets[i]!.positions[c[2]!]!
        for (const p of Object.values(set.positions)) expect(dist(p, old)).toBeGreaterThan(1.9)
        expect(moved(plan, i)).toEqual([c[2]])
        expect(plan.sets[i]!.gaps).toEqual([old])
      })
      expect(costInWords(plan, situation)).toBe('One person, 2 sets')
      expect(plan.people).toEqual([c[2]])
    }
  })
  it('counts no gap where somebody stands', () => {
    const { show, t } = two()
    for (const option of ['stay', 'close', 'hole'] as const) {
      const plan = planOf(show, { kind: 'switch', id: t[2]!, sectionId: 'mel', spot: null }, option)
      plan.sets.forEach((set, i) => {
        for (const gap of set.gaps) for (const p of Object.values(plan.show.sets[i]!.positions)) expect(dist(p, gap)).toBeGreaterThan(1)
      })
    }
  })
  it('keeps the others on the drawn path when someone in a follow the leader leaves or moves over', () => {
    const { show: s0, ids } = loose(row(6), 2)
    const line = ids.slice().reverse()
    const bent = ops.setPositions(s0, 0, Object.fromEntries(line.map((id, i) => [id, i < 3 ? { x: 10, y: 24 - i * 2 } : { x: 14 - i * 2, y: 20 }])))
    const show = ops.putMove(bent, 1, { id: 'f', kind: 'follow', performerIds: line, path: [{ x: 10, y: 24 }, { x: 10, y: 36 }], smooth: false })
    const walk = (s: Show, id: string): Pt[] => {
      const c = compileShow(s)
      return [0, 2, 4, 6, 8].map((t) => c.at(id, c.spans[1]!.start + t))
    }
    const strays = (s: Show, ids: string[]): number => Math.max(...ids.flatMap((id) => walk(s, id).map((p, i) => dist(p, walk(show, id)[i]!))))
    // The person on the corner goes. Whoever is behind would cut across it if only their name were crossed out.
    const gone = line[2]!
    const rest = line.filter((id) => id !== gone)
    const plan = planOf(show, { kind: 'switch', id: gone, sectionId: 'tpt', spot: null }, 'hole')
    expect(plan.show.sets[1]!.moves[0]!.performerIds).toEqual(rest)
    expect(strays(plan.show, rest)).toBeLessThan(0.05)
    const crossedOut = ops.mapSet(plan.show, 1, (set) => ({ ...set, moves: [{ ...show.sets[1]!.moves[0]!, performerIds: rest }] }))
    expect(strays(crossedOut, rest)).toBeGreaterThan(0.3)
  })
  it('can take an open spot in the new section', () => {
    const { show, t, m } = two()
    const open = planOf(show, leaves(show, [m[2]!]), 'hole').show
    const plan = planOf(open, { kind: 'switch', id: t[0]!, sectionId: 'mel', spot: m[2]! }, 'spot')
    complete(plan.show)
    expect(plan.show.performers.find((p) => p.id === t[0])).toMatchObject({ sectionId: 'mel', number: 3 })
    expect(plan.show.sets[1]!.positions[t[0]!]).toEqual(show.sets[1]!.positions[m[2]!])
  })
  it('trades for the show, from here on, or once', () => {
    const { show: s0, ids } = loose(row(8), 4)
    const show = ops.setPositions(s0, 2, { [ids[1]!]: { x: 2, y: 40 } })
    const s: Situation = { kind: 'trade', a: ids[1]!, b: ids[6]!, from: 2 }
    expect(planOf(show, s, 'all').sets.map((x) => x.changed)).toEqual([2, 2, 2, 2])
    expect(planOf(show, s, 'onward').sets.map((x) => x.changed)).toEqual([0, 0, 2, 2])
    const here = planOf(show, s, 'here')
    expect(here.sets.map((x) => x.changed)).toEqual([0, 0, 2, 0])
    expect(here.show.sets[0]).toBe(show.sets[0])
    expect(planOf(planOf(show, s, 'all').show, s, 'all').show.sets.map((x) => x.positions)).toEqual(show.sets.map((x) => x.positions))
  })
})

describe('advice', () => {
  const advise = (show: Show, s: Situation) => {
    const r = makeRewriter(show, s)
    return recommend(show, s, r.options.map((o) => r.plan(o)))!
  }
  it('suggests one person over many when the hole shows all season', () => {
    const { show, ids } = loose(row(20), 12)
    const a = advise(show, leaves(show, [ids[9]!]))
    expect(a.option).toBe('fill')
    expect(a.reason).toContain('learns new dots')
  })
  it('suggests closing up when the leaver is nearly always at the end', () => {
    const { show: s0, ids } = loose(row(8), 12)
    let order = row(8)
    order = [order[1]!, order[0]!, ...order.slice(2)]
    const show = ops.setPositions(s0, 5, Object.fromEntries(ids.map((id, i) => [id, order[i]!])))
    const a = advise(show, leaves(show, [ids[0]!]))
    expect(a.option).toBe('close')
    expect(a.reason).toContain('11 of 12 sets')
  })
  it('does nothing when nothing shows', () => {
    const { show, ids } = loose(row(8), 5)
    const s = leaves(show, [ids[7]!])
    expect(advise(show, s).reason).toContain('nobody has to move')
  })
  it('sends a new person to the open spot', () => {
    const { show: s0, ids } = loose(row(8), 5)
    const open = planOf(s0, leaves(s0, [ids[3]!]), 'hole').show
    expect(advise(open, joins('tpt', { spots: [ids[3]!] })).option).toBe('spot')
  })
  it('never spares a soloist first', () => {
    const { show, ids } = loose([...row(7), { x: 40, y: 10 }], 3)
    expect(sparePeople(show, 'tpt')[0]!.id).not.toBe(ids[7])
    expect(sparePeople(show, 'tpt').at(-1)!.id).toBe(ids[7])
  })
  it('counts problems a plan causes', () => {
    // T8 stands far away all show, so covering for T4 in one set only means a sprint nobody had before.
    const { show, ids } = loose([...row(7), { x: 70, y: 70 }], 2)
    const mixed = planOf(show, leaves(show, [ids[3]!], { [ids[3]!]: ids[7]! }), 'fill', { [show.sets[1]!.id]: 'hole' })
    expect(mixed.sets[1]!.introduced.map((p) => [p.kind, p.performerIds])).toContainEqual(['tooFast', [ids[7]]])
    expect(planOf(show, leaves(show, [ids[3]!], { [ids[3]!]: ids[7]! }), 'fill').introduced).toBe(0)
  })
  it('names what happened', () => {
    const { show, ids } = loose(row(8))
    expect(describeSituation(show, leaves(show, [ids[6]!]))).toBe('T7 leaves')
    expect(describeSituation(show, leaves(show, [ids[6]!]), 'past')).toBe('T7 left')
    expect(describeSituation(show, leaves(show, [ids[5]!, ids[6]!]))).toBe('T6 and T7 leave')
    expect(describeSituation(show, joins('tpt'))).toBe('Ava Lopez joins the trumpets')
    expect(describeSituation(show, { kind: 'trade', a: ids[0]!, b: ids[2]!, from: 0 }, 'past')).toBe('T1 and T3 traded spots')
  })
})

describe('every plan', () => {
  it('leaves the old show alone and saves cleanly', () => {
    const { show: s0, ids } = showWith(24)
    let show = ops.addForm(s0, 0, form({ kind: 'block', files: 6, points: [{ x: -5, y: 20 }, { x: 5, y: 20 }], slots: ids }))
    show = ops.addSet(show, 0, 16)
    show = ops.addForm(show, 1, form({ id: 'c', kind: 'circle', points: [{ x: 0, y: 40 }, { x: 0, y: 54 }], slots: ids }))
    show = ops.addSet(show, 1, 16)
    show = ops.putMove(show, 2, { id: 'g', kind: 'gate', performerIds: ids.slice(0, 12), pivot: { x: 0, y: 40 }, degrees: 90 })
    show = freeze(show)
    const situations: Situation[] = [
      leaves(show, [ids[8]!]), leaves(show, [ids[0]!, ids[5]!, ids[23]!]), joins('tpt', { names: ['', 'B'], beside: ids[4]! }), { kind: 'trade', a: ids[1]!, b: ids[20]!, from: 1 },
    ]
    for (const s of situations) {
      const r = makeRewriter(show, s)
      for (const o of r.options) {
        const plan = r.plan(o)
        complete(plan.show)
        const again = unpackShow(packShow(plan.show)).show
        expect(again.sets).toEqual(plan.show.sets)
        expect(plan.sets).toHaveLength(3)
      }
    }
  })
})
