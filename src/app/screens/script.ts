/** The product's name as a band would write it: one long file, playing follow the leader until the word stands on the field. */
import { APP_NAME } from '@core/brand'
import { SECTION_LIBRARY } from '@core/create'
import type { DotSymbol, Pt } from '@core/types'

/** One pen stroke, a letter at a time, each letter a section. Baseline at 0, up is negative. Another name needs another drawing. */
const WRITTEN = 'Coverdown'
const STROKES: [section: string, stroke: string][] = [
  ['F', 'M17-17.5C16.500-21 13.500-23 10.500-23 4-23 0-17.500 0-11 0-4 3.500 0 9 0 14 0 17.500-3.500 20-7'],
  ['C', 'C22-10.500 25-12.500 28.500-12.500 24-12.500 20.800-10 20.800-6 20.800-2.300 23.300 0 27 0 31 0 33.600-2.700 33.600-6.300 33.600-10 31.500-12.500 28.500-12.500 30-9.500 35-9.500 39.500-12.500'],
  ['A', 'C41.500-12.500 42-9 43-5.500 44-2 45 0 47 0 50 0 53.500-6 53.800-12.500 54.500-8 57.500-6 61-6'],
  ['T', 'C66-6 70-7.300 70-9.800 70-11.600 68.300-12.700 66-12.700 62-12.700 59.800-9.800 59.800-6 59.800-2.200 62.200 0 66 0 70 0 72.800-3 75.500-8'],
  ['M', 'C76.500-10 77.300-12 78.200-14 79-11.500 82-11.500 85.500-11.800 84-8 83.300-5.500 83.300-3.500 83.300-1 84.500 0 86.500 0 89.500 0 91.500-2.500 93.500-6'],
  ['B', 'C95.500-10 99-12.500 103-12.500 105-12.500 106.500-12 107.800-10.800 106.500-12 105-12.500 103-12.500 98-12.500 94.300-9.800 94.300-5.800 94.300-2.200 96.500 0 99.500 0 104 0 107-5 109-12 110-16 110.600-20 110.800-24 109.300-17 108.300-10 108.300-5 108.300-1.500 109.500 0 111.800 0 114.500 0 116.500-3 118.500-6.500'],
  ['U', 'C120.500-10.500 123.500-12.500 127-12.500 122.500-12.500 119.300-10 119.300-6 119.300-2.300 121.800 0 125.500 0 129.500 0 132.100-2.700 132.100-6.300 132.100-10 130-12.500 127-12.500 128.500-9.500 133.500-9.500 138-12.500'],
  ['S', 'C137-8 136.500-5.500 136.800-3 137.100-1 138.500 0 140.300 0 143.500 0 146-4 147-12 146.300-7 146-5 146.300-3 146.700-1 148 0 149.800 0 153.500 0 156.300-5.500 156.500-12.500 157-9.500 160-9 163.500-12.500'],
  ['G', 'C163.800-8 163.500-4 162.800 0 163.800-6 167-12.500 171.500-12.500 175-12.500 175-9 174.300-5.500 173.500-2 174 0 176 0 178 0 179.500-1.500 181-4'],
]
export const SCRIPT_WIDTH = 181
export const SCRIPT_HEIGHT = 24

export interface Writer { /** Where they end up along the stroke. */ s: number; symbol: DotSymbol; color: string }
export interface Script { people: Writer[]; length: number; /** The route at any distance; negative distances are still walking on. */ at: (s: number) => Pt }

let made: Script | null = null

/** Null when the name has changed and nobody has drawn the new one. */
export function script(): Script | null {
  if (APP_NAME !== WRITTEN) return null
  if (made) return made
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  let drawn = ''
  const ends = STROKES.map(([, stroke]) => {
    path.setAttribute('d', (drawn += stroke))
    return path.getTotalLength()
  })
  const length = ends.at(-1)!
  // Asking the path for a point is slow, and an animation asks for two hundred of them every frame.
  const FINE = 4
  const table = Array.from({ length: Math.ceil(length * FINE) + 1 }, (_, i): Pt => path.getPointAtLength(i / FINE))
  const start = table[0]!
  const at = (s: number): Pt => {
    // The file comes in from side 1 along the front and turns upfield into the first letter.
    if (s < 0) return s > -20 ? { x: start.x + 1.2 * Math.sin((-s / 20) * Math.PI), y: start.y - s } : { x: start.x + (s + 20), y: start.y + 20 }
    const k = Math.min(table.length - 1.001, s * FINE)
    const i = Math.floor(k)
    const [a, b] = [table[i]!, table[i + 1]!]
    return { x: a.x + (b.x - a.x) * (k - i), y: a.y + (b.y - a.y) * (k - i) }
  }
  const gap = 2.15
  const n = Math.round(length / gap)
  const people: Writer[] = []
  const stood: Pt[] = []
  for (let i = 0; i <= n; i++) {
    const s = (i * length) / n
    const p = at(s)
    // Where the pen goes over its own line, one person is enough.
    if (stood.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < gap * 0.74)) continue
    stood.push(p)
    const [code] = STROKES[ends.findIndex((end) => s <= end + 1e-6)]!
    const section = SECTION_LIBRARY.find((l) => l.code === code)!
    people.push({ s, symbol: section.symbol, color: section.color })
  }
  return (made = { people, length, at })
}
