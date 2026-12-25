import { describe, expect, it } from 'vitest'
import { findProblems } from '@core/checks'
import { FIELD_PRESETS } from '@core/field'
import { formSpots } from '@core/forms'
import { dist } from '@core/geometry'
import * as ops from '@core/ops'
import { outsideLines, refield } from '@core/refield'
import { BANDS, headcount, PICTURES, sectionsFrom, startShow, type Instrumentation, type Picture } from '@core/starts'
import type { FieldSpec, Show } from '@core/types'

const start = (counts: Instrumentation, picture: Picture, field: FieldSpec = FIELD_PRESETS.highSchool, sets = 1): Show =>
  startShow({ title: 'Test', ensemble: '', field, bpm: 144, sections: sectionsFrom(counts), picture, sets, countsPerSet: 16 })

function wellPlaced(show: Show, least = 1): void {
  const { width, depth } = show.field
  const pts = Object.values(show.sets[0]!.positions)
  for (const p of pts) {
    expect(Math.abs(p.x)).toBeLessThanOrEqual(width / 2)
    expect(p.y).toBeGreaterThanOrEqual(0)
    expect(p.y).toBeLessThanOrEqual(depth)
  }
  let closest = Infinity
  pts.forEach((p, i) => pts.slice(i + 1).forEach((q) => (closest = Math.min(closest, dist(p, q)))))
  expect(closest).toBeGreaterThanOrEqual(least - 0.011)
}

describe('starting pictures', () => {
  for (const band of BANDS)
    for (const { id } of PICTURES)
      it(`${band.name}, ${id}: everyone on the field with room`, () => {
        const show = start(band.counts, id, FIELD_PRESETS[band.field ?? 'highSchool'])
        expect(show.performers).toHaveLength(headcount(band.counts))
        wellPlaced(show, band.field === 'floor' ? 1.5 : 2)
        expect(findProblems(show)).toEqual([])
      })
  it('has the sizes it promises', () => {
    expect(BANDS.map((b) => headcount(b.counts)).slice(0, 3)).toEqual([28, 72, 150])
  })
  it.each(PICTURES.map((p) => p.id))('copes with odd sizes: %s', (picture) => {
    wellPlaced(start({ T: 1 }, picture))
    wellPlaced(start({ T: 1, S: 1, G: 1, DM: 1 }, picture))
    wellPlaced(start({ T: 2, U: 1, DM: 5 }, picture))
    wellPlaced(start({ F: 40, C: 50, A: 20, X: 10, T: 50, M: 20, B: 30, E: 15, U: 15, S: 10, Q: 5, D: 5, Y: 5, G: 23, DM: 2 }, picture))
    wellPlaced(start(BANDS[1]!.counts, picture, FIELD_PRESETS.floor), 0.9)
    expect(start({}, picture).performers).toEqual([])
  })
  it('stands people on living forms, spaced the way the form says', () => {
    const show = start(BANDS[1]!.counts, 'arcs')
    const set = show.sets[0]!
    const riding = set.forms.flatMap((f) => f.slots.filter(Boolean))
    expect(riding.length).toBeGreaterThan(70)
    expect(new Set(riding).size).toBe(riding.length)
    for (const f of set.forms) formSpots(f).forEach((p, i) => f.slots[i] && expect(dist(p, set.positions[f.slots[i]!]!)).toBeLessThan(1e-6))
  })
  it('puts low brass in the middle and flutes outside', () => {
    const show = start(BANDS[1]!.counts, 'block')
    const spread = (code: string): number => {
      const id = show.sections.find((s) => s.code === code)!.id
      const xs = show.performers.filter((p) => p.sectionId === id).map((p) => Math.abs(show.sets[0]!.positions[p.id]!.x))
      return xs.reduce((a, b) => a + b, 0) / xs.length
    }
    expect(spread('U')).toBeLessThan(spread('T'))
    expect(spread('T')).toBeLessThan(spread('F'))
  })
  it('adds the first sets and keeps names in order', () => {
    const show = startShow({ title: ' Fall show ', ensemble: '', field: FIELD_PRESETS.college, bpm: 132, sections: [{ section: sectionsFrom({ T: 2 })[0]!.section, count: 2, names: ['Ava', 'Sam'] }], picture: 'front', sets: 4, countsPerSet: 8 })
    expect(show.title).toBe('Fall show')
    expect(show.sets.map((s) => [s.name, s.counts])).toEqual([['1', 0], ['2', 8], ['3', 8], ['4', 8]])
    expect(show.music.tempo[0]!.bpm).toBe(132)
    expect(show.performers.map((p) => p.name)).toEqual(['Ava', 'Sam'])
  })
})

describe('changing the field', () => {
  const band = (): Show => ops.addSet(start(BANDS[1]!.counts, 'arcs'), 0, 16)
  it('keeps steps from the 50 and the front sideline', () => {
    const show = band()
    const next = refield(show, FIELD_PRESETS.college, { from: 'front', shrink: true })
    expect(next.sets).toBe(show.sets)
    expect(next.field.preset).toBe('college')
  })
  it('can keep steps from the front hash instead, forms and all', () => {
    const show = band()
    const next = refield(show, FIELD_PRESETS.college, { from: 'hash', shrink: false })
    const id = show.performers[5]!.id
    expect(next.sets[1]!.positions[id]!.y - 32).toBeCloseTo(show.sets[1]!.positions[id]!.y - 28)
    expect(next.sets[0]!.positions[id]!.x).toBe(show.sets[0]!.positions[id]!.x)
    for (const f of next.sets[0]!.forms) formSpots(f).forEach((p, i) => f.slots[i] && expect(dist(p, next.sets[0]!.positions[f.slots[i]!]!)).toBeLessThan(1e-6))
  })
  it('shrinks evenly to fit a smaller floor, and says who is outside when it does not', () => {
    const show = band()
    const small = refield(show, FIELD_PRESETS.floor, { from: 'front', shrink: true })
    expect(outsideLines(small).people).toEqual([])
    for (const f of small.sets[1]!.forms) formSpots(f).forEach((p, i) => f.slots[i] && expect(dist(p, small.sets[1]!.positions[f.slots[i]!]!)).toBeLessThan(1e-6))
    const raw = refield(show, FIELD_PRESETS.floor, { from: 'front', shrink: false })
    expect(outsideLines(raw).sets).toBe(2)
    expect(outsideLines(raw).people.length).toBeGreaterThan(5)
  })
})
