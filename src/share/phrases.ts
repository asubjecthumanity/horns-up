/** How a dot is put into words, on paper and on phones. Small on purpose: the phone dot book carries a copy. */
import { formatSteps, strideTenths, type Coordinate } from '@core/coords'
import type { FieldSpec } from '@core/types'

/** How much room there is for a coordinate. */
export type Wording = 'full' | 'medium' | 'short'

export function sideWords(c: Coordinate, field: FieldSpec, wording: Wording): string {
  const floor = field.kind === 'floor'
  const line = c.line !== '0' ? (floor ? `${c.line}-step line` : c.line) : floor ? 'center line' : wording === 'short' ? 'goal' : 'goal line'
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

/** "8 to 5", "6.4:5". Past 32 to 5 a number says nothing useful. */
export function strideLabel(stepsToFive: number, short = false): string {
  // Never "Hold": on a sheet that word is the counts everyone stands after arriving.
  if (!Number.isFinite(stepsToFive)) return short ? 'Still' : 'Stand still'
  if (stepsToFive > 32) return short ? 'Tiny' : 'Tiny steps'
  return `${strideTenths(stepsToFive) / 10}${short ? ':5' : ' to 5'}`
}

/** Sixteen directions, front to back. Finer than that nobody can turn on a field, and degrees mean nothing out there. */
export function faceWords(degrees: number): string {
  const n = Math.round((((degrees % 360) + 360) % 360) / 22.5) % 16
  const side = n <= 8 ? 'side 2' : 'side 1'
  const way = [
    'front', `front, turned a little to ${side}`, `halfway between front and ${side}`, `${side}, turned a little to the front`, side,
    `${side}, turned a little to the back`, `halfway between the back and ${side}`, `the back, turned a little to ${side}`, 'the back',
  ]
  return `Face ${way[n <= 8 ? n : 16 - n]}`
}

export function longDate(date: Date): string {
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

/** 74.6 → "1:15" */
export const clock = (seconds: number): string => {
  const s = Math.max(0, Math.round(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
