/** The product's name as a band would write it: one long file, playing follow the leader until the word stands on the field. */
import { APP_NAME } from '@core/brand'
import { SECTION_LIBRARY } from '@core/create'
import type { DotSymbol, Pt } from '@core/types'

/**
 * One path, a letter at a time, each letter a section. Baseline at 0, up is negative. Where the pen lifts there is no
 * section: the file walks that stretch and nobody stops on it. Another name needs another drawing.
 */
const WRITTEN: string = 'Horns Up'
const STROKES: [section: string | null, stroke: string][] = [
  ['F', 'M0-17C1-21 4-23.500 6.500-23 9-22.500 8-14 5 0'],
  [null, 'C10 4 14-14 20-23'],
  ['F', 'C18.500-15 17.500-8 17 0'],
  [null, 'C12 5 4-4 1.750-11'],
  ['F', 'C8-12 16-11 24-11.700'],
  ['C', 'C27-12.200 30-12.500 32.500-12.500 28-12.500 24.800-10 24.800-6 24.800-2.300 27.300 0 31 0 35 0 37.600-2.700 37.600-6.300 37.600-10 35.500-12.500 32.500-12.500 34-9.500 39-9.500 43.500-12.500'],
  ['A', 'C44.200-13 44.700-13.700 45-14.500 45.800-12 48.800-12 52.300-12.300 50.800-8.500 50.100-5.500 50.100-3.500 50.100-1 51.300 0 53.300 0 56.300 0 58.300-2.500 60.300-6'],
  ['T', 'C62-9.500 63.500-12.500 65-12.500 65.300-8 65-4 64.300 0 65.300-6 68.500-12.500 73-12.500 76.500-12.500 76.500-9 75.800-5.500 75-2 75.500 0 77.500 0 79.500 0 81.500-2.500 83-5'],
  ['M', 'C86-9 88-12 89-14.500 89.500-10.500 94.500-7.500 94.500-4 94.500-1.300 92 0 89.500 0 87.500 0 85.800-.800 84.800-2.200'],
  [null, 'C92 6 100-8 105-18'],
  ['U', 'C106-22 109-23.500 110.500-22.500 112-21 109-12 109-6.500 109-2 111.500 0 115 0 120 0 124-6 126-22.500 124.500-14 124-8 124-4.500 124-1.500 125 0 127 0 129.500 0 132-3 134.500-7'],
  ['G', 'C136-10 137-12 138-14 137.500-8 136.500-2 135.500 8 136.500 0 138.500-12.500 144.500-12.500 149-12.500 151-10 151-6.500 151-2.800 148.500 0 144.500 0 141.500 0 139.500-1.200 138.500-3'],
]
export const SCRIPT_WIDTH = 151
export const SCRIPT_HEIGHT = 24
/** How far the p hangs below the baseline. */
export const SCRIPT_TAIL = 8

export interface Writer { /** Where they end up along the stroke. */ s: number; symbol: DotSymbol; color: string }
export interface Script { people: Writer[]; length: number; /** The route at any distance; negative distances are still walking on. */ at: (s: number) => Pt }

/** Points along the stroke for every step of it. */
const FINE = 4

/** The stroke as evenly spaced points, and how far along it each letter ends. A browser can say where a point on a path is, but it measures the whole path for every answer. */
function walkTheStroke(): { table: Pt[]; ends: number[] } {
  const table: Pt[] = []
  const ends: number[] = []
  let from: Pt = { x: 0, y: 0 }
  let last = from
  let walked = 0
  for (const [, stroke] of STROKES) {
    const numbers = stroke.match(/-?\d*\.?\d+/g)!.map(Number)
    const points = Array.from({ length: numbers.length / 2 }, (_, i): Pt => ({ x: numbers[i * 2]!, y: numbers[i * 2 + 1]! }))
    if (stroke.startsWith('M')) table.push((from = last = points.shift()!))
    for (let i = 0; i < points.length; i += 3) {
      const [a, b, to] = [points[i]!, points[i + 1]!, points[i + 2]!]
      const bend = (t: number, k: 'x' | 'y'): number => (1 - t) ** 3 * from[k] + 3 * (1 - t) ** 2 * t * a[k] + 3 * (1 - t) * t * t * b[k] + t ** 3 * to[k]
      for (let j = 1; j <= 50; j++) {
        const p = { x: bend(j / 50, 'x'), y: bend(j / 50, 'y') }
        const far = Math.hypot(p.x - last.x, p.y - last.y)
        while (table.length / FINE <= walked + far) {
          const k = (table.length / FINE - walked) / far
          table.push({ x: last.x + (p.x - last.x) * k, y: last.y + (p.y - last.y) * k })
        }
        walked += far
        last = p
      }
      from = to
    }
    ends.push(walked)
  }
  table.push(last)
  return { table, ends }
}

let made: Script | null = null

/** Null when the name has changed and nobody has drawn the new one. */
export function script(): Script | null {
  if (APP_NAME !== WRITTEN) return null
  if (made) return made
  const { table, ends } = walkTheStroke()
  const length = ends.at(-1)!
  const start = table[0]!
  const at = (s: number): Pt => {
    // The file comes in from side 1 along the front and turns upfield into the first letter.
    if (s < 0) return s > -20 ? { x: start.x + 1.2 * Math.sin((-s / 20) * Math.PI), y: start.y - s } : { x: start.x + (s + 20), y: start.y + 20 }
    const k = Math.min(table.length - 1.001, s * FINE)
    const i = Math.floor(k)
    const [a, b] = [table[i]!, table[i + 1]!]
    return { x: a.x + (b.x - a.x) * (k - i), y: a.y + (b.y - a.y) * (k - i) }
  }
  const gap = 1.8
  const n = Math.round(length / gap)
  const people: Writer[] = []
  const stood: Pt[] = []
  for (let i = 0; i <= n; i++) {
    const s = (i * length) / n
    const [code] = STROKES[ends.findIndex((end) => s <= end + 1e-6)]!
    if (!code) continue
    const p = at(s)
    // Where the pen goes over its own line, one person is enough.
    if (stood.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < gap * 0.74)) continue
    stood.push(p)
    const section = SECTION_LIBRARY.find((l) => l.code === code)!
    people.push({ s, symbol: section.symbol, color: section.color })
  }
  return (made = { people, length, at })
}
