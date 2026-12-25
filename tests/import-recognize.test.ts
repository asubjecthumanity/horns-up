import { describe, expect, it } from 'vitest'
import { emptySet } from '@core/create'
import { formSpots } from '@core/forms'
import { dist, rotate } from '@core/geometry'
import { findAllForms, findForms, recognizeForms, roundingOf } from '@core/import/recognize'
import type { Form, Pt } from '@core/types'
import { showWith } from './helpers'
import { dice } from './sheetPdf'

const shape = (form: Partial<Form> & Pick<Form, 'kind' | 'points'>, n: number): Pt[] =>
  formSpots({ id: 'f', spacing: 'fit', interval: 2, slots: Array.from({ length: n }, (_, i) => `x${i}`), ...form })
const line = (n: number, x0: number, y0: number, x1: number, y1: number): Pt[] => shape({ kind: 'line', points: [{ x: x0, y: y0 }, { x: x1, y: y1 }] }, n)
const to = (grid: number, dots: Pt[]): Pt[] => (grid ? dots.map((p) => ({ x: Math.round(p.x / grid) * grid, y: Math.round(p.y / grid) * grid })) : dots)

const recognize = (dots: Pt[], rounding: number): (Form & { ids: string })[] => {
  const people = dots.map((_, i) => `p${i}`)
  return recognizeForms({ positions: Object.fromEntries(dots.map((p, i) => [`p${i}`, p])), people, rounding })
    .map((f) => ({ ...f, ids: f.slots.map((s) => s!.slice(1)).join(' ') }))
}
const range = (a: number, b: number): string => Array.from({ length: b - a }, (_, i) => a + i).join(' ')

describe('recognising shapes', () => {
  it.each([0, 1 / 16, 0.1, 0.125, 0.25, 0.5])('finds a slanted line, an arc, a circle and a block rounded to %s', (grid) => {
    const dots = to(grid, [
      ...line(9, -60, 12, -44, 21),
      ...shape({ kind: 'arc', points: [{ x: -20, y: 20 }, { x: 0, y: 32 }, { x: 20, y: 20 }] }, 13),
      ...shape({ kind: 'circle', points: [{ x: 50, y: 40 }, { x: 58, y: 41 }] }, 16),
      ...shape({ kind: 'block', points: [{ x: -30, y: 52 }, { x: -16, y: 52 }], files: 8, fileGap: 2, rowGap: 3 }, 32),
    ])
    const forms = recognize(dots, grid)
    expect(forms.map((f) => `${f.kind} ${f.slots.length}`).sort()).toEqual(['arc 13', 'block 32', 'circle 16', 'line 9'])
    expect(forms.find((f) => f.kind === 'line')!.ids).toBe(range(0, 9))
    expect(forms.find((f) => f.kind === 'arc')!.ids).toBe(range(9, 22))
    expect(forms.find((f) => f.kind === 'circle')!.ids).toBe(range(22, 38))
    expect(forms.find((f) => f.kind === 'block')!.ids).toBe(range(38, 70))
  })

  it('never moves anyone further than the rounding of the sheet', () => {
    const roll = dice(11)
    for (let round = 0; round < 60; round++) {
      const grid = [0.125, 0.25, 0.5][round % 3]!
      const angle = roll() * 360
      const n = 6 + Math.floor(roll() * 14)
      const dots = to(grid, [...line(n, -20, 0, -20 + n * (1.5 + roll() * 2), 0), ...shape({ kind: 'arc', points: [{ x: -10, y: 12 }, { x: 0, y: 14 + roll() * 9 }, { x: 10, y: 12 }] }, 9)].map((p) => rotate(p, { x: 0, y: 0 }, angle)))
      for (const f of recognize(dots, grid)) {
        const spots = formSpots(f)
        f.slots.forEach((id, i) => {
          const dot = dots[Number(id!.slice(1))]!
          expect(Math.max(Math.abs(dot.x - spots[i]!.x), Math.abs(dot.y - spots[i]!.y))).toBeLessThanOrEqual(grid / 2 + 0.016)
        })
      }
    }
  })

  it('leaves scattered people alone', () => {
    let accidents = 0
    for (let seed = 1; seed <= 40; seed++) {
      const roll = dice(seed)
      accidents += recognize(to(0.25, Array.from({ length: 120 }, () => ({ x: roll() * 130 - 65, y: roll() * 80 }))), 0.25).length
    }
    expect(accidents).toBeLessThanOrEqual(1)
  })

  it('does not call three people a line, or an uneven row even', () => {
    expect(recognize(line(3, 0, 10, 8, 10), 0.25)).toEqual([])
    expect(recognize([0, 2, 5, 6, 10, 11].map((x) => ({ x, y: 10 })), 0.25)).toEqual([])
  })

  it('takes the arcs of a curved block, not the short rows across them', () => {
    const rows = [0, 1, 2, 3].flatMap((r) => shape({ kind: 'arc', points: [{ x: -14, y: 20 + r * 2 }, { x: 0, y: 26 + r * 2 }, { x: 14, y: 20 + r * 2 }] }, 12))
    expect(recognize(to(0.25, rows), 0.25).map((f) => `${f.kind} ${f.slots.length}`)).toEqual(['arc 12', 'arc 12', 'arc 12', 'arc 12'])
  })

  it('finds two lines that cross', () => {
    const forms = recognize([...line(11, -20, 20, 20, 20), ...line(9, 2, 4, 2, 36)], 0.25)
    expect(forms.map((f) => `${f.kind} ${f.slots.length}`)).toEqual(['line 11', 'line 9'])
  })

  it('numbers a line from its lowest label', () => {
    const forms = recognize(line(8, 14, 10, 0, 10), 0.25)
    expect(forms[0]!.ids).toBe(range(0, 8))
    expect(forms[0]!.points[0]).toEqual({ x: 14, y: 10 })
  })
})

describe('guessing how finely dots were rounded', () => {
  it('takes the coarsest step that fits', () => {
    expect(roundingOf([-8, 3, 12, 40])).toBe(1)
    expect(roundingOf([-8.25, 3, 12.5, 40])).toBe(0.25)
    expect(roundingOf([-8.33, 3.67, 12, 40])).toBeCloseTo(1 / 3)
    expect(roundingOf([1.234, 3.177, 12.9912])).toBe(0)
  })
})

describe('shapes in a show', () => {
  const { show: people, ids } = showWith(20)
  const put = (dots: Pt[]): Record<string, Pt> => Object.fromEntries(ids.map((id, i) => [id, dots[i]!]))
  const start = [...line(10, -20, 10, -2, 10), ...line(10, 2, 30, 20, 41)]
  const show = { ...people, sets: [{ ...emptySet('1', 0), positions: put(start) }, { ...emptySet('2', 8), positions: put(start) }] }

  it('works on a few chosen people and leaves the rest', () => {
    const { show: next, found } = findForms(show, 0, ids.slice(0, 10))
    expect(found).toHaveLength(1)
    expect(next.sets[0]!.forms[0]!.slots).toEqual(ids.slice(0, 10))
    expect(findForms(next, 0).found).toHaveLength(1)
    expect(findForms(findForms(next, 0).show, 0).found).toHaveLength(0)
  })

  it('keeps a shape that stands still on exactly the same spots', () => {
    const { show: next, found } = findAllForms(show)
    expect(found).toBe(4)
    for (const id of ids) expect(dist(next.sets[0]!.positions[id]!, next.sets[1]!.positions[id]!)).toBe(0)
  })
})
