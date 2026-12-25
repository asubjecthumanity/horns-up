import type { FieldPresetId, FieldSpec, Pt } from './types'

/** Converts feet to 8-to-5 steps (22.5 in). */
const ft = (feet: number): number => (feet * 12) / 22.5

const football = (
  preset: FieldPresetId,
  name: string,
  depthFt: number,
  hashFt: number,
  hashShort: string,
  opts: Partial<FieldSpec> = {},
): FieldSpec => ({
  preset,
  name,
  kind: 'football',
  width: 160,
  depth: ft(depthFt),
  endZone: 16,
  hashes: [
    { name: 'front hash', short: `FH ${hashShort}`.trim(), y: ft(hashFt) },
    { name: 'back hash', short: `BH ${hashShort}`.trim(), y: ft(depthFt - hashFt) },
  ],
  grid: 1,
  numbers: true,
  ...opts,
})

/**
 * Rulebook measurements, with one deliberate exception. High school hashes sit 53'4" in, which is 28.44 steps, but
 * bands count it as 28 and stretch each step by a third of an inch. The high school field follows the bands; the
 * exact one is there for anyone laying out dots with a tape measure.
 */
export const FIELD_PRESETS: Record<Exclude<FieldPresetId, 'custom'>, FieldSpec> = {
  highSchool: {
    ...football('highSchool', 'High school', 160, 160 / 3, 'HS'),
    depth: 84,
    hashes: [
      { name: 'front hash', short: 'FH HS', y: 28 },
      { name: 'back hash', short: 'BH HS', y: 56 },
    ],
  },
  highSchoolExact: football('highSchoolExact', 'High school, exact inches', 160, 160 / 3, 'HS'),
  college: football('college', 'College (NCAA)', 160, 60, 'NCAA'),
  nfl: football('nfl', 'Pro (NFL)', 160, 70.75, 'NFL'),
  canadian: football('canadian', 'Canadian', 195, 72, 'CFL', { width: 176, endZone: 32 }),
  floor: {
    preset: 'floor',
    name: 'Indoor floor, 60 by 90 ft',
    kind: 'floor',
    width: ft(90),
    depth: ft(60),
    endZone: 0,
    hashes: [],
    grid: 1,
    numbers: false,
  },
}

export function fieldBounds(field: FieldSpec): { minX: number; maxX: number; minY: number; maxY: number } {
  return { minX: -field.width / 2, maxX: field.width / 2, minY: 0, maxY: field.depth }
}

/** Yard lines (or floor reference lines) every 8 steps, as x and printed yard number. */
export function yardLines(field: FieldSpec): { x: number; yard: number }[] {
  const out: { x: number; yard: number }[] = []
  const half = field.width / 2
  // Yards count down from the middle line to 0 at the goal line: 50 on a US field, 55 on a Canadian one.
  const middle = Math.round((half / 8) * 5)
  for (let i = -Math.floor(half / 8 + 1e-6); i <= Math.floor(half / 8 + 1e-6); i++) {
    out.push({ x: i * 8, yard: middle - Math.abs(i) * 5 })
  }
  return out
}

/**
 * The nearest spot people can find by counting: whole steps of the grid, or a hash or side line, which on college,
 * pro and Canadian fields falls between two steps.
 */
export function snapTo(p: Pt, grid: number, field: FieldSpec): Pt {
  if (grid <= 0) return p
  const x = Math.round(p.x / grid) * grid
  let y = Math.round(p.y / grid) * grid
  for (const line of [0, field.depth, ...field.hashes.map((h) => h.y)]) if (Math.abs(line - p.y) < Math.abs(y - p.y) - 1e-9) y = line
  return { x, y }
}
