import { describe, expect, it } from 'vitest'
import { coordinateOf, describeX, describeY, shortCoordinate, type Rounding } from '@core/coords'
import { FIELD_PRESETS, yardLines } from '@core/field'
import { readDot, readFrontToBack, readSideToSide } from '@core/import/coordinates'
import type { FieldSpec } from '@core/types'

const hs = FIELD_PRESETS.highSchool
const college = FIELD_PRESETS.college
const floor = FIELD_PRESETS.floor

const x = (text: string, field: FieldSpec = hs): number | string => {
  const r = readSideToSide(text, field)
  return r.ok ? r.value : r.why
}
const y = (text: string, field: FieldSpec = hs): number | string => {
  const r = readFrontToBack(text, field)
  return r.ok ? r.value : r.why
}

describe('side to side', () => {
  it.each<[string, number]>([
    ['Side 1: On 50 yd ln', 0],
    ['On 50 yd ln', 0],
    ['Side 1: 2.5 steps outside 45 yd ln', -10.5],
    ['Side 2: 4.0 steps Inside 25 yd ln', 36],
    ['Side 1: On 45 yd ln', -8],
    ['S1 45 +2.5 out', -10.5],
    ['S1 2.5 out 45', -10.5],
    ['s2 2.5 stps in 40', 13.5],
    ['Side 1 2 1/2 steps Inside 40 yard line', -13.5],
    ['Side 1: 2-1/2 steps inside the 40', -13.5],
    ['Side 2: 2½ steps outside of the 40 yard line', 18.5],
    ['Side 2: ¾ steps outside the 40', 16.75],
    ['Side 2: 45 1/2 out', 8.5],
    ['Side A: 1.25 steps outside 30 yd ln', -33.25],
    ['Side B: 1.25 steps outside 30 yd ln', 33.25],
    ['Side one, 3 inside 35', -21],
    ['Left: 3.0 steps inside 35 yd ln', -21],
    ['Right: 3.0 steps inside 35 yd ln', 21],
    ['3.00 Inside 25 Stage Right', -37],
    ['0.75 Outside 20 Stage Left', 48.75],
    ['0.00 Outside 20 Stage Right', -48],
    ['1.5 steps outside 35 (Side 2)', 25.5],
    ['Side 1: Split 40/45', -12],
    ['Side 2: Splitting the 30 and 35 yard lines', 28],
    ['Side 1: between 45 & 50', -4],
    ['Side 2: On Goal Line', 80],
    ['Side 2: 3 steps outside goal line', 83],
    ['Side 1: 3 steps outside center', -3],
    ['Side 2: 5 steps inside 5 yd ln', 67],
    // Two numbers that could both be yard lines: the order decides.
    ['Side 1: 45 yd ln 5 steps outside', -13],
    ['Side 1: 5 out 45', -13],
    ['Side 2: 2.33 steps inside 40 yd ln', 13.67],
  ])('%s', (text, want) => expect(x(text)).toBeCloseTo(want, 6))

  it.each<[string, number]>([
    ['Side 1: 2.5 steps outside 45 yd In', -10.5],
    ['Side 1: 2.5 steps outside 45 yd 1n', -10.5],
    ['Side l: 2.5 steps outside 45 yd ln', -10.5],
    ['Side 1: 0n 5O yd ln', 0],
    ['Side 2: l.5 steps 0utside 4O yard Iine', 17.5],
    ['Side1:2.5stepsoutside45ydln'.replace('stepsoutside', 'steps outside '), -10.5],
    ['Side 2: 2,5 steps outside 40 yd ln', 18.5],
  ])('forgives a slip: %s', (text, want) => expect(x(text)).toBeCloseTo(want, 6))

  it('takes the side from its own column', () => {
    expect(readSideToSide('2.5 outside 45', hs, 2)).toMatchObject({ value: 10.5 })
    expect(readSideToSide('Side 1: 2.5 outside 45', hs, 2)).toMatchObject({ value: -10.5 })
  })
  it('knows a Canadian field runs to the 55', () => {
    expect(x('Side 1: 2 steps outside 50 yd ln', FIELD_PRESETS.canadian)).toBeCloseTo(-10)
    expect(x('On 55 yd ln', FIELD_PRESETS.canadian)).toBe(0)
  })
  it.each<[string, RegExp]>([
    ['', /no yard line/],
    ['2.5 steps outside 45 yd ln', /which side/],
    ['Side 1: 2.5 steps 45 yd ln', /inside or outside/],
    ['S1 45 -2.5', /inside or outside/],
    ['Side 1: steps outside 45 yd ln', /how many/],
    ['Side 1: 2.5 steps outside 43', /43/],
    ['Side 1: 2 steps outside 55 yd ln', /55/],
    ['Side 1: 2 steps inside 50 yd ln', /inside the middle/],
    ['Side 1: 2.5 steps outside 45 yd ln Tuba', /tuba/],
    ['Side 1 Side 2 45', /both sides/],
    ['4 steps behind Front Hash', /not part of/],
    ['Side 1: 99 steps outside 45', /99 steps/],
    ['16', /not a line/],
  ])('refuses rather than guesses: %s', (text, why) => expect(x(text)).toMatch(why))
})

describe('front to back', () => {
  it.each<[string, number]>([
    ['On Front Hash (HS)', 28],
    ['12.75 steps In Front Of Front Hash (HS)', 15.25],
    ['4.0 steps behind Front Hash (HS)', 32],
    ['4.0 steps Behind Front Side Line', 4],
    ['On Back Side Line', 84],
    ['2 steps in front of back sideline', 82],
    ['3 steps in front of Front Side Line', -3],
    ['FH', 28],
    ['4 bhd FH HS', 32],
    ['4 ifo BH', 52],
    ['FH 4 behind', 32],
    ['FH 4 front', 24],
    ['BH +4 back', 60],
    ['FSL', 0],
    ['12 steps off FSL', 12],
    ['8 BSL', 76],
    ['front of front hash 6', 22],
    ['6 steps front of Front Hash', 22],
    ['6 steps in back of the front hash', 34],
    ['2 1/2 steps behind the Back Hash', 58.5],
    ['Between hashes', 42],
    // The other common wording counts toward and away from the middle of the field.
    ['12.25 Outside Front Hash', 15.75],
    ['5.25 Inside Front Hash', 33.25],
    ['11.00 Inside Front Sideline', 11],
    ['5.25 Inside Back Hash', 50.75],
    ['5.25 Outside Back Hash', 61.25],
    ['4.00 Inside Back Sideline', 80],
    ['0.00 Outside Front Hash', 28],
    ['6 steps behind Home Hash', 34],
    ['6 steps behind HSFH', 34],
  ])('%s', (text, want) => expect(y(text)).toBeCloseTo(want, 6))

  it('honours the hash a sheet names, whatever field is chosen', () => {
    expect(y('4 steps behind Front Hash (CH)')).toBeCloseTo(36)
    expect(y('On Front Hash (NCAA)', college)).toBeCloseTo(32)
    expect(y('On Front Hash (HS)', college)).toBeCloseTo(28)
    expect(y('On Front Hash (NFL)', college)).toBeCloseTo(FIELD_PRESETS.nfl.hashes[0]!.y)
    expect(y('On Front Hash (HS)', FIELD_PRESETS.highSchoolExact)).toBeCloseTo(28.444, 3)
    expect(readFrontToBack('On Front Hash (HS)', college)).toMatchObject({ hash: 'highSchool' })
  })
  it.each<[string, RegExp]>([
    ['4 steps Front Hash', /in front of or behind/],
    ['4 steps behind', /hash or side line/],
    ['behind Front Hash', /how many/],
    ['4 steps behind Front Hash Back Hash', /two marks/],
    ['4 steps behind 12 Front Hash', /more numbers/],
    ['4 steps behind the tuba', /tuba/],
  ])('refuses rather than guesses: %s', (text, why) => expect(y(text)).toMatch(why))
  it('knows an indoor floor has edges and no hashes', () => {
    expect(y('4 steps behind the front edge', floor)).toBeCloseTo(4)
    expect(y('2 ifo BE', floor)).toBeCloseTo(30)
    expect(y('On Front Hash', floor)).toMatch(/no|none/)
  })
})

describe('a whole dot in one cell', () => {
  it.each<[string, number, number]>([
    ['Side 1: 2.5 steps outside 45 yd ln, 4 steps behind Front Hash (HS)', -10.5, 32],
    ['Side 1: 2.5 steps outside 45 yd ln 4 steps behind Front Hash (HS)', -10.5, 32],
    ['S1 45 +2.5 out; 4 bhd FH', -10.5, 32],
    ['2 inside Side 2 35, 8 behind front hash', 22, 36],
    ['On 50 / On FH', 0, 28],
    ['Side 2: Split 40/45 On Back Hash', 12, 56],
  ])('%s', (text, px, py) => {
    const r = readDot(text, hs)
    expect(r).toHaveProperty('at')
    if ('at' in r) expect([r.at.x, r.at.y]).toEqual([expect.closeTo(px, 6), expect.closeTo(py, 6)])
  })
  it('says what is wrong', () => expect(readDot('see section leader', hs)).toMatchObject({ ok: false }))
})

describe('what this app prints', () => {
  const roundings: Rounding[] = [0.25, 0.5, 0.1, 0.125, 1]
  it.each(Object.values(FIELD_PRESETS))('comes back exactly on: $name', (field) => {
    const marks = new Map([['front side line', 0], ['front edge', 0], ['back side line', field.depth], ['back edge', field.depth], ...field.hashes.map((h) => [h.name, h.y] as const)])
    const wrong: string[] = []
    for (const rounding of roundings) {
      // Across and back are read apart from each other, so one walk over the field that covers both is enough.
      for (let k = 0; k < 600; k++) {
        const px = ((k * 1.37) % (field.width + 12)) - field.width / 2 - 6
        const py = ((k * 2.31) % (field.depth + 10)) - 5
        const c = coordinateOf({ x: px, y: py }, field, rounding)
        // The spot the printed words stand for, worked out from the marks themselves.
        const line = field.kind === 'floor' ? Number(c.line) : Math.abs(yardLines(field).find((l) => String(l.yard) === c.line)!.x)
        const wantX = (c.side === 1 ? -1 : 1) * (line + (c.xDir === 'inside' ? -c.xSteps : c.xSteps))
        const wantY = marks.get(c.ref)! + (c.yDir === 'in front of' ? -c.ySteps : c.ySteps)
        const [rx, ry] = [readSideToSide(describeX(c, field), field), readFrontToBack(describeY(c), field)]
        const short = readDot(shortCoordinate(c), field)
        const same = rx.ok && ry.ok && 'at' in short && [rx.value - wantX, ry.value - wantY, short.at.x - wantX, short.at.y - wantY].every((d) => Math.abs(d) < 1e-9)
        if (!same || Math.abs(wantX - px) > rounding / 2 + 1e-6) wrong.push(`${describeX(c, field)} | ${describeY(c)} | ${shortCoordinate(c)}`)
      }
    }
    expect(wrong).toEqual([])
  })
})
