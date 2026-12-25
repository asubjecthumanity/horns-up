/** How a dot is put into words, on paper and on phones. Small on purpose: the phone dot book carries a copy. */
import { formatSteps, type Coordinate } from '@core/coords'
import type { FieldSpec } from '@core/types'

/** How much room there is for a coordinate. */
export type Wording = 'full' | 'medium' | 'short'

export function sideWords(c: Coordinate, field: FieldSpec, wording: Wording): string {
  const floor = field.kind === 'floor'
  const line = floor ? (c.line === '0' ? 'centre line' : `${c.line}-step line`) : c.line
  const side = c.side ? (wording === 'full' ? `Side ${c.side}: ` : `S${c.side}: `) : ''
  if (c.xDir === 'on') return side ? `${side}on ${line}` : `On ${line}`
  const dir = wording === 'short' ? (c.xDir === 'inside' ? 'in' : 'out') : c.xDir
  return `${side}${formatSteps(c.xSteps)} ${dir} ${line}`
}

export function depthWords(c: Coordinate, wording: Wording): string {
  // "FH HS" says which rulebook the hash comes from. On one band's own sheet that is noise.
  const ref = wording === 'full' ? c.ref : c.refShort.split(' ')[0]!
  if (c.yDir === 'on') return `On ${ref}`
  const dir = c.yDir === 'behind' ? 'behind' : wording === 'short' ? 'front of' : 'in front of'
  return `${formatSteps(c.ySteps)} ${dir} ${ref}`
}

/**
 * "8 to 5", "6.4 to 5". Past 32 to 5 a number says nothing useful. Rounded down like the rest of the app, so a step is
 * never described as easier than it is.
 */
export function stepWords(stepsToFive: number, short = false): string {
  if (!Number.isFinite(stepsToFive)) return 'Hold'
  if (stepsToFive > 32) return 'Tiny'
  return `${tenths(stepsToFive) / 10}${short ? ':5' : ' to 5'}`
}

export const tenths = (stepsToFive: number): number => Math.floor(stepsToFive * 10 + 1e-6)

const CORNERS: Record<number, string> = {
  0: 'front', 45: 'the front corner on side 2', 90: 'side 2', 135: 'the back corner on side 2',
  180: 'the back', 225: 'the back corner on side 1', 270: 'side 1', 315: 'the front corner on side 1',
}
export function faceWords(degrees: number): string {
  const d = ((Math.round(degrees) % 360) + 360) % 360
  if (CORNERS[d]) return `Face ${CORNERS[d]}`
  return d < 180 ? `Face ${d}° from front toward side 2` : `Face ${360 - d}° from front toward side 1`
}

export function longDate(date: Date): string {
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

/** 74.6 → "1:15" */
export const clock = (seconds: number): string => {
  const s = Math.max(0, Math.round(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
