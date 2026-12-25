/** What a table of bare numbers is measured in, and from where. Named in the headings or, failing that, worked out. */
import { STEP_INCHES } from '../geometry'

export interface Units {
  unit: 'steps' | 'yards' | 'feet' | 'meters' | 'inches'
  /** Where 0 is across the field. Numbers grow toward side 2. */
  xFrom: 'middle' | 'left'
  /** Where 0 is front to back, and which way numbers grow. */
  yFrom: 'front' | 'back' | 'middleBack' | 'middleFront'
}

export const STEPS_PER: Record<Units['unit'], number> = { steps: 1, yards: 36 / STEP_INCHES, feet: 12 / STEP_INCHES, meters: 39.3700787 / STEP_INCHES, inches: 1 / STEP_INCHES }

const NAMED: [Units['unit'], RegExp][] = [['steps', /steps?/i], ['yards', /\b(yds?|yards?)\b/i], ['feet', /\b(ft|feet|foot)\b/i], ['meters', /\b(m|met(er|re)s?)\b/i], ['inches', /\b(in|inch(es)?)\b/i]]
/** Drill in steps is by far the most common, so another unit has to earn it. */
const LIKELY: Record<Units['unit'], number> = { steps: 0.3, yards: 0.15, feet: 0.05, meters: 0.05, inches: 0 }

export interface UnitGuess {
  units: Units
  /** Why this unit was picked, when nothing in the file names it. */
  why: string | null
}

const middleOf = (v: number[], share = 0.5): number => v.slice().sort((a, b) => a - b)[Math.floor((v.length - 1) * share)] ?? 0

/**
 * How many numbers fall on a quarter of a step when read in this unit, beyond what luck would give. Dots are written on
 * that grid, and 2.25 steps come out as 1.41 yards, so the right unit shows.
 */
function onGrid(values: { value: number; digits: number }[], k: number): number {
  const digits = Math.min(4, values.reduce((most, v) => Math.max(most, v.digits), 0))
  // Whole numbers say nothing: they are whole steps, or anything at all rounded off.
  if (!digits) return 0
  const slack = Math.max(0.002, 0.5 * 10 ** -digits * k)
  const luck = Math.min(1, (2 * slack) / 0.25)
  if (luck > 0.7 || !values.length) return 0
  const hits = values.filter(({ value }) => Math.abs(value * k - Math.round(value * k * 4) / 4) <= slack + 1e-9).length / values.length
  return (hits - luck) / (1 - luck)
}

export function guessUnits(x: string[], y: string[], headings: string, numberOf: (cell: string) => number | null): UnitGuess {
  const read = (cells: string[]): { value: number; digits: number }[] =>
    cells.slice(0, 20000).flatMap((c) => {
      const value = numberOf(c)
      return value === null ? [] : [{ value, digits: c.match(/[.,](\d+)\s*$/)?.[1]!.replace(/0+$/, '').length ?? 0 }]
    })
  const [xs, ys] = [read(x), read(y)]
  const [xv, yv] = [xs.map((v) => v.value), ys.map((v) => v.value)]
  const least = (v: number[]): number => v.reduce((a, b) => Math.min(a, b), Infinity)
  const most = (v: number[]): number => v.reduce((a, b) => Math.max(a, b), -Infinity)
  const named = NAMED.find(([, re]) => re.test(headings))?.[0]
  // A whole band is never on one side of the 50 all show, so numbers without a minus are counted from the left.
  const xFrom: Units['xFrom'] = least(xv) >= 0 && (most(xv) > 60 || (xv.length >= 16 && middleOf(xv) > 15)) ? 'left' : 'middle'
  const yFrom = (unit: Units['unit']): Units['yFrom'] => (least(yv) < -10 / STEPS_PER[unit] ? 'middleBack' : 'front')
  if (named) return { units: { unit: named, xFrom, yFrom: yFrom(named) }, why: null }

  const scores = (Object.keys(STEPS_PER) as Units['unit'][]).map((unit) => {
    const k = STEPS_PER[unit]
    const from = xFrom === 'left' ? 80 : 0
    const back = yFrom(unit) === 'front' ? 0 : 42
    const reach = middleOf(xv.map((v) => Math.abs(v * k - from)), 0.98)
    const deep = middleOf(yv.map((v) => v * k + back), 0.98)
    // The biggest field there is, with its end zones, and a little to spare.
    const fits = reach <= 122 && deep <= 106
    const grid = onGrid(back ? xs : [...xs, ...ys], k)
    const off = xFrom === 'left' ? Math.max(0, Math.abs(middleOf(xv) * k - 80) - 20) / 20 : 0
    // A few dots close together say nothing. A whole band that never leaves the middle does.
    const enough = Math.min(1, xv.length / 100)
    const strain = Math.max(0, reach - 76) / 20 + Math.max(0, deep - 84) / 8 + enough * (Math.max(0, 20 - reach) / 20 + Math.max(0, 35 - deep) / 70)
    // Over a whole show a band comes near both ends and the back side line, and by accident that seldom fits so well.
    const fills = reach > 64 && reach < 82 && deep > 68 && deep < 87 ? 0.25 : 0
    return { unit, grid, score: fits ? LIKELY[unit] + fills + 2 * grid - Math.min(2, off) - Math.min(1.5, strain) : -Infinity }
  })
  const best = scores.reduce((a, b) => (b.score > a.score ? b : a))
  const others = Math.max(...scores.filter((s) => s.unit !== best.unit && s.score > -Infinity).map((s) => s.grid), 0)
  const why = best.grid > others + 0.2 ? `Read as ${best.unit}, the dots land on whole and quarter steps.` : `Read as ${best.unit}, the band fits the field.`
  return { units: { unit: best.unit, xFrom, yFrom: yFrom(best.unit) }, why }
}
