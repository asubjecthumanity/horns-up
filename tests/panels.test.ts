import { describe, expect, it } from 'vitest'
import * as arrange from '@core/arrange'
import { reassignSet } from '@core/assign'
import { findProblems, problemsInto } from '@core/checks'
import { coordinateOf, pointOf } from '@core/coords'
import { SECTION_LIBRARY } from '@core/create'
import { FIELD_PRESETS } from '@core/field'
import { findPeople } from '@core/find'
import { countsNeeded, fixesFor } from '@core/fixes'
import { dist } from '@core/geometry'
import { compileShow } from '@core/motion'
import * as ops from '@core/ops'
import { gapsBetween, readingOrder, readRow } from '@core/rows'
import { coachNotes, quietKind } from '@core/spacing'
import type { Form, Pt, Show } from '@core/types'
import * as words from '@core/words'
import { showWith } from './helpers'

const at = (...p: [number, number][]): Pt[] => p.map(([x, y]) => ({ x, y }))
const spots = (show: Show, i: number, ids: string[]): Pt[] => ids.map((id) => show.sets[i]!.positions[id]!)
const place = (show: Show, i: number, ids: string[], p: Pt[]): Show => ops.setPositions(show, i, Object.fromEntries(ids.map((id, k) => [id, p[k]!])))
const line = (ids: (string | null)[], a: Pt, b: Pt): Form => ({ id: 'f', kind: 'line', points: [a, b], slots: ids, spacing: 'fit', interval: 2 })

describe('rows', () => {
  it('reads a line in order whatever order people are listed in', () => {
    expect(readRow(at([4, 0], [0, 0], [6, 0], [2, 0]))).toEqual({ order: [1, 3, 0, 2], closed: false })
  })
  it('knows a loop from a line and a block from both', () => {
    const ring = Array.from({ length: 12 }, (_, i) => ({ x: Math.cos((i * Math.PI) / 6) * 8, y: Math.sin((i * Math.PI) / 6) * 8 }))
    expect(readRow(ring)?.closed).toBe(true)
    const block = Array.from({ length: 12 }, (_, i) => ({ x: (i % 4) * 2, y: Math.floor(i / 4) * 2 }))
    expect(readRow(block)).toBeNull()
    expect(new Set(readingOrder(block)).size).toBe(12)
  })
  it('finds the hole in a line that nearest neighbours would hide', () => {
    expect(gapsBetween(at([0, 0], [2, 0], [8, 0], [10, 0], [12, 0]))).toMatchObject({ min: 2, typical: 2, max: 6, widest: [1, 2] })
  })
})

describe('spacing people', () => {
  it('evens out a line at the interval asked for, about its middle', () => {
    const { ids, show } = showWith(5)
    const next = arrange.spaceApart(place(show, 0, ids, at([0, 20], [1, 20], [5, 20], [6, 20], [8, 20])), 0, ids, 3)
    expect(spots(next, 0, ids).map((p) => p.x)).toEqual([-2, 1, 4, 7, 10])
  })
  it('grows a block without changing its shape', () => {
    const { ids, show } = showWith(6)
    const block = Array.from({ length: 6 }, (_, i) => ({ x: (i % 3) * 2, y: Math.floor(i / 3) * 2 }))
    const next = spots(arrange.spaceApart(place(show, 0, ids, block), 0, ids, 4), 0, ids)
    expect(dist(next[0]!, next[1]!)).toBeCloseTo(4)
    expect(dist(next[0]!, next[3]!)).toBeCloseTo(4)
  })
  it('keeps a live form live', () => {
    const { ids, show } = showWith(4)
    const next = arrange.spaceApart(ops.addForm(show, 0, line(ids, { x: 0, y: 0 }, { x: 6, y: 0 })), 0, ids, 3)
    expect(next.sets[0]!.forms).toHaveLength(1)
    expect(gapsBetween(spots(next, 0, ids))).toMatchObject({ min: 3, max: 3 })
  })
  it('separates people who share a dot, away from the crowd', () => {
    const { ids, show } = showWith(4)
    const next = arrange.spreadOut(place(show, 0, ids, at([0, 20], [0, 20], [2, 20], [-2, 20])), 0, ids.slice(0, 2))
    const [a, b] = spots(next, 0, ids)
    expect(dist(a!, b!)).toBeCloseTo(2)
    for (const p of spots(next, 0, ids.slice(2))) expect(Math.min(dist(a!, p), dist(b!, p))).toBeGreaterThan(1.9)
  })
})

describe('typed coordinates', () => {
  it('goes from a spot to words and back on every field', () => {
    for (const field of Object.values(FIELD_PRESETS))
      for (const p of at([-18.5, 32], [14, 12], [0, 0], [1, 5], [-20, field.depth - 1], [4, 28]))
        expect(dist(pointOf(coordinateOf(p, field, 0.01), field)!, p)).toBeLessThan(0.01)
  })
})

describe('moves', () => {
  const twoSets = (n: number, counts = 8): { ids: string[]; show: Show } => {
    const { ids, show } = showWith(n)
    return { ids, show: ops.nudge(ops.addSet(show, 0, counts), 1, ids, 0, 8) }
  }
  it('makes some of a group wait and gives the rest their old move', () => {
    const { ids, show } = twoSets(4)
    const curved = ops.putMove(show, 1, { id: 'c', kind: 'curve', performerIds: ids, bend: 3 })
    const next = arrange.setTiming(curved, 1, ids.slice(0, 2), { delay: 2 })
    expect(next.sets[1]!.moves.map((m) => [m.kind, m.performerIds.length, m.delay])).toEqual([['curve', 2, undefined], ['curve', 2, 2]])
    expect(arrange.setTiming(next, 1, ids.slice(0, 2), { delay: 0 }).sets[1]!.positions).toEqual(show.sets[1]!.positions)
  })
  it('forgets a straight move once nobody waits', () => {
    const { ids, show } = twoSets(2)
    const waiting = arrange.setTiming(show, 1, ids, { delay: 2 })
    expect(waiting.sets[1]!.moves).toHaveLength(1)
    expect(arrange.setTiming(waiting, 1, ids, { delay: 0 }).sets[1]!.moves).toHaveLength(0)
  })
  it('ends a follow the leader at 8 to 5, longer or shorter', () => {
    const { ids, show } = twoSets(4)
    const order = ids.slice().reverse()
    for (const path of [at([6, 20], [6, 24]), at([6, 20], [6, 40], [30, 40]), at([6, 20], [16, 20], [16, 40])]) {
      const put = ops.putMove(show, 1, { id: 'm', kind: 'follow', performerIds: order, path, smooth: true })
      const next = arrange.fitFollow(put, 1, 'm')
      const move = next.sets[1]!.moves[0]!
      expect(move.kind === 'follow' && arrange.followLoad(next, 1, move).steps).toBeCloseTo(8, 2)
      expect(8 / compileShow(next).travels(1)[0]!.pace).toBeGreaterThan(7.9)
    }
  })
  it('lets the other end lead', () => {
    const { ids, show } = twoSets(3)
    const put = ops.putMove(show, 1, { id: 'm', kind: 'follow', performerIds: ids.slice().reverse(), path: at([4, 20], [4, 28]), smooth: false })
    const next = arrange.reverseFollow(put, 1, 'm')
    expect(next.sets[1]!.positions[ids[0]!]).toEqual({ x: 4, y: 28 })
  })
  it('trades spots onward without changing later moves', () => {
    const { ids, show: s0 } = showWith(4)
    let show = ops.addSet(ops.addSet(s0, 0, 8), 1, 8)
    show = place(show, 1, ids, at([6, 28], [4, 28], [2, 28], [0, 28]))
    show = place(show, 2, ids, at([6, 36], [4, 36], [2, 36], [0, 36]))
    const next = reassignSet(show, 1, ids, { mode: 'fair', withinSections: true, onward: true })
    expect(findProblems(next)).toEqual([])
    expect(findProblems(show).length).toBeGreaterThan(0)
    expect(spots(next, 2, ids).map((p) => p.x)).toEqual([0, 2, 4, 6])
  })
  it('keeps neighbours together', () => {
    const { ids, show: s0 } = showWith(5)
    const show = place(ops.addSet(s0, 0, 16), 1, ids, at([4, 30], [4, 36], [4, 32], [4, 38], [4, 34]))
    const next = reassignSet(show, 1, ids, { mode: 'order', withinSections: true })
    const ys = spots(next, 1, ids).map((p) => p.y)
    expect([ys, ys.slice().reverse()]).toContainEqual([30, 32, 34, 36, 38])
  })
})

describe('forms', () => {
  it('turns one shape into another in the same place', () => {
    const { ids } = showWith(6)
    const f = line(ids, { x: 0, y: 0 }, { x: 10, y: 0 })
    const circle = arrange.formAs(f, 'circle')
    expect(circle.points).toEqual(at([5, 0], [10, 0]))
    expect(arrange.formAs(circle, 'line').points).toEqual(at([0, 0], [10, 0]))
    for (const kind of ['arc', 'curve', 'ellipse', 'block', 'polygon', 'star', 'spiral', 'freehand'] as const) expect(arrange.formLength(arrange.formAs(f, kind))).toBeGreaterThan(0)
  })
  it('seats people by label', () => {
    const { ids, show } = showWith(4)
    const mixed = ops.addForm(show, 0, line([ids[2]!, ids[0]!, null, ids[3]!, ids[1]!], { x: 0, y: 0 }, { x: 6, y: 0 }))
    expect(arrange.seatForm(mixed, 0, 'f', 'label').sets[0]!.forms[0]!.slots).toEqual([ids[0], ids[1], null, ids[2], ids[3]])
  })
})

describe('versions', () => {
  it('brings a version back, people and all', () => {
    const { ids, show } = showWith(3)
    const saved = ops.takeRevision(show, 'Camp')
    const later = ops.nudge(ops.removePerformers(saved, [ids[0]!], 'gap'), 0, [ids[1]!], 5, 0)
    const back = arrange.restoreRevision(later, later.revisions[0]!)
    expect(ops.changesSince(back, back.revisions[0]!)).toEqual([])
    expect(back.performers).toHaveLength(3)
    expect(back.revisions).toHaveLength(1)
  })
})

describe('words', () => {
  it('counts people by section', () => {
    const { ids, show } = showWith(12)
    expect(words.peopleWords(show, ids)).toBe('12 trumpets')
    expect(words.peopleWords(show, ids.slice(0, 1))).toBe('1 trumpet')
    expect(words.labelWords(show, ids)).toBe('T1, T2, T3 and 9 others')
    expect(words.labelWords(show, ids.slice(0, 2))).toBe('T1 and T2')
    expect(['Alto sax', 'Cymbals', 'Color guard', 'Bass', 'F horn'].map((n) => words.sectionNoun(n, 2))).toEqual(['alto saxes', 'cymbals', 'color guard', 'basses', 'F horns'])
    expect(words.sectionNoun('Tenors', 1)).toBe('tenor')
  })
  it('says problems the way a director would', () => {
    const { ids, show: s0 } = showWith(2)
    const far = ops.nudge(ops.addSet(s0, 0, 8), 1, [ids[0]!], 0, -13.2)
    expect(words.describeProblem(far, problemsInto(far, 1)[0]!)).toBe('T1 needs 4.8\u00a0to\u00a05 for 8 counts')
    const crossed = place(ops.addSet(s0, 0, 8), 1, ids, at([2, 20], [0, 20]))
    expect(words.describeProblem(crossed, problemsInto(crossed, 1)[0]!)).toBe('T1 and T2 run into each other on count 4')
    const back = ops.nudge(ops.addSet(s0, 0, 8), 1, [ids[0]!], 0, 9)
    expect(words.describeProblem(back, problemsInto(back, 1)[0]!)).toBe('T1 backs up at 7.1\u00a0to\u00a05 for 8 counts')
  })
})

describe('naming sets', () => {
  it('uses ranges and short lists', () => {
    let { show } = showWith(1)
    for (let i = 0; i < 6; i++) show = ops.addSet(show, i, 8)
    expect(words.setsWords(show, [2])).toBe('Set 3')
    expect(words.setsWords(show, [0, 1, 2, 3])).toBe('Sets 1 to 4')
    expect(words.setsWords(show, [0, 2])).toBe('Sets 1 and 3')
    expect(words.setsWords(show, [0, 1, 3, 4, 6])).toBe('5 sets')
  })
})

describe('fixes', () => {
  it('offers easier paths, a wait, or more counts, and only when they work', () => {
    const { ids, show: s0 } = showWith(2)
    const crossed = place(ops.addSet(s0, 0, 8), 1, ids, at([2, 20], [0, 20]))
    const fix = fixesFor(crossed, problemsInto(crossed, 1)[0]!)
    expect(fix[0]!.label).toBe('Find easier paths')
    expect(problemsInto(fix[0]!.result, 1)).toEqual([])
    const far = ops.nudge(ops.addSet(s0, 0, 8), 1, ids, 0, -15)
    expect(countsNeeded(far, 1)).toBe(12)
    const more = fixesFor(far, problemsInto(far, 1)[0]!).find((f) => f.label === 'Give it 12 counts')!
    expect(problemsInto(more.result, 1)).toEqual([])
  })
  it('lets two people cross by having one wait', () => {
    const { ids, show: s0 } = showWith(2)
    let show = place(ops.addSet(s0, 0, 16), 0, ids, at([-6, 20], [0, 14]))
    show = place(show, 1, ids, at([6, 20], [0, 26]))
    const problem = problemsInto(show, 1).find((p) => p.kind === 'collision')!
    const wait = fixesFor(show, problem).find((f) => /waits/.test(f.label))!
    expect(problemsInto(wait.result, 1).some((p) => p.kind === 'collision')).toBe(false)
  })
  it('stops flagging what the writer meant', () => {
    const { ids, show: s0 } = showWith(2)
    const show = place(ops.addSet(s0, 0, 8), 1, ids, at([2, 20], [0, 20]))
    const key = problemsInto(show, 1)[0]!.key
    expect(problemsInto({ ...show, limits: { ...show.limits, quiet: [key] } }, 1)).toEqual([])
  })
})

describe('coaching', () => {
  it('points at the odd gap and can even it out', () => {
    const { ids, show } = showWith(6)
    const uneven = place(show, 0, ids, at([0, 20], [2, 20], [4, 20], [7, 20], [9, 20], [11, 20]))
    const [note] = coachNotes(uneven)
    expect(note).toMatchObject({ kind: 'uneven', setIndex: 0, performerIds: [ids[2], ids[3]] })
    expect(note!.text).toBe('T3 and T4 are 3 steps apart. The rest of that line is about 2.')
    expect(coachNotes(note!.fix!.apply(uneven))).toEqual([])
  })
  it('leaves even lines, blocks and chosen breaks alone', () => {
    const { ids, show } = showWith(8)
    expect(coachNotes(show)).toEqual([])
    expect(coachNotes(place(show, 0, ids, at([0, 20], [2, 20], [4, 20], [6, 20], [20, 20], [22, 20], [24, 20], [26, 20])))).toEqual([])
    expect(coachNotes(place(show, 0, ids, Array.from({ length: 8 }, (_, i) => ({ x: (i % 4) * 2, y: Math.floor(i / 4) * 2 }))))).toEqual([])
  })
  it('sees a hole in a live form and closes it', () => {
    const { ids, show } = showWith(5)
    const hole = ops.removePerformers(ops.addForm(show, 0, line(ids, { x: 0, y: 0 }, { x: 12, y: 0 })), [ids[2]!], 'gap')
    const [note] = coachNotes(hole)
    expect(note!.text).toBe('The line has a hole beside T2.')
    expect(coachNotes(note!.fix!.apply(hole))).toEqual([])
  })
  it('listens to the drumline', () => {
    let { show } = showWith(8)
    show = ops.addSection(show, { ...SECTION_LIBRARY[11]!, id: 'sn' })
    const snares = ops.addPerformers(show, 'sn', 4, { x: 0, y: 14 })
    const wide = place(snares.show, 0, snares.ids, at([0, 14], [2, 14], [7, 14], [9, 14]))
    expect(coachNotes(wide).find((n) => n.kind === 'drumGap')!.text).toBe('S2 and S3 are 5 steps apart in the drumline.')
    const away = place(snares.show, 0, snares.ids, at([60, 14], [62, 14], [64, 14], [66, 14]))
    expect(coachNotes(away).map((n) => n.kind)).toContain('batteryFar')
    const off = { ...away, limits: { ...away.limits, quiet: [quietKind('batteryFar'), quietKind('wide')] } }
    expect(coachNotes(off).map((n) => n.kind)).not.toContain('batteryFar')
  })
  it('asks for a rest in a long show', () => {
    const { ids, show: s0 } = showWith(4)
    let show = s0
    for (let i = 0; i < 12; i++) show = ops.nudge(ops.addSet(show, i, 16), i + 1, ids, 0, i % 2 ? -4 : 4)
    expect(coachNotes(show).find((n) => n.kind === 'noHold')!.text).toBe('The band keeps moving from set 1 to set 13: 192 counts with no hold.')
    expect(coachNotes(ops.updateSet(show, 6, { hold: 8 })).filter((n) => n.kind === 'noHold')).toEqual([])
  })
})

describe('finding people', () => {
  const { show } = showWith(12)
  const named = ops.updatePerformer(show, show.performers[3]!.id, { name: 'Sam Okafor' })
  const labels = (q: string): string[] => (findPeople(named, q)[0]?.ids ?? []).map((id) => ops.labelOf(named, named.performers.find((p) => p.id === id)!))
  it('understands labels, ranges, sections and names', () => {
    expect(labels('T4')).toEqual(['T4'])
    expect(labels('t1-t8')).toHaveLength(8)
    expect(labels('T3 to 5')).toEqual(['T3', 'T4', 'T5'])
    expect(labels('trumpets')).toHaveLength(12)
    expect(labels('T1, T4')).toEqual(['T1', 'T4'])
    expect(labels('t1 t4')).toEqual(['T1', 'T4'])
    expect(labels('oka')).toEqual(['T4'])
    expect(labels('sam okafor')).toEqual(['T4'])
    expect(labels('brass')).toHaveLength(12)
    expect(labels('zzz')).toEqual([])
  })
  it('narrows as someone types a label', () => {
    expect(labels('t1')).toEqual(['T1'])
  })
})
