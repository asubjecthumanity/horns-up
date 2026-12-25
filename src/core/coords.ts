import type { FieldSpec, Pt } from './types'
import { yardLines } from './field'

/** One dot, described the way a dot sheet says it. */
export interface Coordinate {
  /** 1, 2, or 0 on the middle line. */
  side: 0 | 1 | 2
  /** e.g. "45". On a floor: the reference line's distance from centre in steps. */
  line: string
  /** Steps from that line, already rounded. */
  xSteps: number
  xDir: 'on' | 'inside' | 'outside'
  /** Reference across the field, e.g. "front hash". */
  ref: string
  refShort: string
  ySteps: number
  yDir: 'on' | 'in front of' | 'behind'
}

export type Rounding = 0.25 | 0.5 | 0.1 | 0.125 | 0.01 | 1

const roundTo = (v: number, r: number): number => Math.round(v / r) * r

/** Everything a front-to-back spot can be measured from, front first. */
export function references(field: FieldSpec): { name: string; short: string; y: number }[] {
  const isFloor = field.kind === 'floor'
  return [
    { name: isFloor ? 'front edge' : 'front side line', short: isFloor ? 'FE' : 'FSL', y: 0 },
    ...field.hashes,
    { name: isFloor ? 'back edge' : 'back side line', short: isFloor ? 'BE' : 'BSL', y: field.depth },
  ]
}

export function coordinateOf(p: Pt, field: FieldSpec, rounding: Rounding = 0.25): Coordinate {
  const lines = yardLines(field)
  let line = lines[0]!
  for (const l of lines) {
    const d = Math.abs(l.x - p.x) - Math.abs(line.x - p.x)
    // On a tie prefer the line nearer the middle, so 4 steps between lines always reads "outside".
    if (d < -1e-6 || (Math.abs(d) <= 1e-6 && Math.abs(l.x) < Math.abs(line.x))) line = l
  }
  const dx = roundTo(p.x - line.x, rounding)
  const x = line.x + dx
  const side: 0 | 1 | 2 = Math.abs(x) < 1e-6 ? 0 : x < 0 ? 1 : 2
  const xDir = Math.abs(dx) < 1e-6 ? 'on' : line.x === 0 ? 'outside' : Math.abs(p.x) < Math.abs(line.x) ? 'inside' : 'outside'

  const isFloor = field.kind === 'floor'
  const refs = references(field)
  let ref = refs[0]!
  for (const r of refs) if (Math.abs(r.y - p.y) < Math.abs(ref.y - p.y) - 1e-6) ref = r
  const dy = roundTo(p.y - ref.y, rounding)
  return {
    side,
    line: isFloor ? String(Math.abs(line.x)) : String(line.yard),
    xSteps: Math.abs(dx),
    xDir,
    ref: ref.name,
    refShort: ref.short,
    ySteps: Math.abs(dy),
    yDir: Math.abs(dy) < 1e-6 ? 'on' : dy < 0 ? 'in front of' : 'behind',
  }
}

/** The spot a dot sheet describes: the way back from coordinateOf. Unknown yard lines and references return null. */
export function pointOf(c: Pick<Coordinate, 'side' | 'line' | 'xSteps' | 'xDir' | 'ref' | 'ySteps' | 'yDir'>, field: FieldSpec): Pt | null {
  const line = yardLines(field).find((l) => l.x >= 0 && (field.kind === 'floor' ? String(l.x) : String(l.yard)) === c.line)
  const ref = references(field).find((r) => r.name === c.ref)
  if (!line || !ref) return null
  const x = line.x + (c.xDir === 'on' ? 0 : c.xDir === 'inside' ? -c.xSteps : c.xSteps)
  const y = ref.y + (c.yDir === 'on' ? 0 : c.yDir === 'behind' ? c.ySteps : -c.ySteps)
  return { x: c.side === 1 ? 0 - x : x, y }
}

/** 2.5 → "2.5", 2.25 → "2.25", 3 → "3". */
export const formatSteps = (v: number): string => String(Math.round(v * 1000) / 1000)

const steps = (v: number): string => `${formatSteps(v)} ${v === 1 ? 'step' : 'steps'}`

/** "Side 1: 2.5 steps outside the 45" */
export function describeX(c: Coordinate, field: FieldSpec): string {
  const line = c.line !== '0' ? (field.kind === 'floor' ? `${c.line}-step line` : c.line) : field.kind === 'floor' ? 'center line' : 'goal line'
  const prefix = c.side ? `Side ${c.side}: ` : ''
  return prefix + (c.xDir === 'on' ? `on the ${line}` : `${steps(c.xSteps)} ${c.xDir} the ${line}`)
}

/** "4 steps behind the front hash" */
export function describeY(c: Coordinate): string {
  return c.yDir === 'on' ? `on the ${c.ref}` : `${steps(c.ySteps)} ${c.yDir} the ${c.ref}`
}

/** Short form for tight spots: "S1 45 +2.5 out", "FH HS 4 bhd" */
export function shortCoordinate(c: Coordinate): string {
  const x = c.xDir === 'on' ? `${c.side ? `S${c.side} ` : ''}${c.line}` : `S${c.side || '-'} ${formatSteps(c.xSteps)} ${c.xDir === 'inside' ? 'in' : 'out'} ${c.line}`
  const y = c.yDir === 'on' ? c.refShort : `${formatSteps(c.ySteps)} ${c.yDir === 'behind' ? 'bhd' : 'ifo'} ${c.refShort}`
  return `${x}, ${y}`
}

/** Yard number a performer passes closest to halfway between two dots: the "midset". */
export function midpoint(a: Pt, b: Pt): Pt {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}

/** Steps-to-5 for covering `distance` steps in `counts`: 8 is standard, 6 is big, 16 is tiny. Infinity when standing. */
export function stepsToFive(distance: number, counts: number): number {
  if (distance < 1e-6) return Infinity
  if (counts <= 0) return 0
  return (8 * counts) / distance
}

/**
 * Steps-to-5 in tenths, the way every step size is written. Rounded down, so a step is never described as easier than
 * it is; the sliver forgives the arithmetic that turns an 8 into 7.9999.
 */
export const strideTenths = (stepsToFive: number): number => Math.floor(stepsToFive * 10 + 0.005)
