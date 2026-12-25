/**
 * A page as a list of things to draw, in points (1/72 inch) from the top left. The PDF writer and the on-screen
 * preview both draw from this list, so what is previewed is what prints.
 */
import metrics from './fonts/metrics.json'

export type Face = 'text' | 'bold' | 'heavy'

export type Op =
  | { k: 'text'; x: number; y: number; s: string; size: number; face: Face; color: string; turn?: number }
  | { k: 'rect'; x: number; y: number; w: number; h: number; fill?: string; stroke?: string; width?: number; alpha?: number }
  | { k: 'path'; d: Path; fill?: string; stroke?: string; width?: number; dash?: number[]; alpha?: number }
  /** Everything until the matching 'end' stays inside this box. */
  | { k: 'clip'; x: number; y: number; w: number; h: number }
  | { k: 'end' }

/** Move, line, cubic, close: each a letter followed by its numbers. */
export type Path = (['M', number, number] | ['L', number, number] | ['C', number, number, number, number, number, number] | ['Z'])[]

export interface Page { width: number; height: number; ops: Op[] }

/** Pages are made on request: a preview needs one, a printout needs six hundred. */
export interface Sheets { count: number; page: (index: number) => Page; title: string }

// Print colours. Grey text would vanish in sunlight, so nothing written is lighter than SOFT.
export const INK = '#17211c'
export const SOFT = '#3c4741'
export const RULE = '#7d8982'
export const SHADE = '#edf1ee'

// ───────────────────────── Letters

const indexOf = new Map(metrics.codes.map((c, i) => [c, i]))
export const CAP = metrics.capHeight / 1000

export const canSet = (s: string): boolean => [...s].every((ch) => indexOf.has(ch.codePointAt(0)!))
export const glyphOf = (code: number): number => metrics.glyphs[indexOf.get(code) ?? -1] ?? 0

/** Width at size 1. */
const widths: Record<Face, Map<string, number>> = { text: new Map(), bold: new Map(), heavy: new Map() }
function em(s: string, face: Face): number {
  const seen = widths[face]
  const hit = seen.get(s)
  if (hit !== undefined) return hit
  let w = 0
  for (const ch of s) {
    const i = indexOf.get(ch.codePointAt(0)!)
    // Letters from other scripts are drawn with a system font; most are about this wide.
    w += i === undefined ? (ch.codePointAt(0)! > 0x2e80 ? 1000 : 600) : metrics[face][i]!
  }
  if (seen.size > 60000) seen.clear()
  seen.set(s, w / 1000)
  return w / 1000
}
export const measure = (s: string, size: number, face: Face = 'text'): number => em(s, face) * size

export function fitText(s: string, width: number, size: number, face: Face): string {
  if (measure(s, size, face) <= width) return s
  const chars = [...s]
  while (chars.length && measure(chars.join('').trimEnd() + '…', size, face) > width) chars.pop()
  return chars.join('').trimEnd() + '…'
}

export function wrap(s: string, width: number, size: number, face: Face = 'text'): string[] {
  const out: string[] = []
  for (const para of s.split(/\r?\n/)) {
    let line = ''
    for (let word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word
      if (measure(next, size, face) <= width) {
        line = next
        continue
      }
      if (line) out.push(line)
      // A single word wider than the column has to break somewhere.
      while (measure(word, size, face) > width && word.length > 1) {
        let n = word.length - 1
        while (n > 1 && measure(word.slice(0, n), size, face) > width) n--
        out.push(word.slice(0, n))
        word = word.slice(n)
      }
      line = word
    }
    if (line) out.push(line)
  }
  return out
}

export interface NoteLine { lead: string; text: string }

/** "Trumpet: horns up on 5" over as many lines as it takes, the first one led by who it is for. */
export function noteLines(who: string, note: string, width: number, size: number): NoteLine[] {
  const words = note.trim().split(/\s+/).join(' ')
  const lead = `${who}: `
  const left = width - measure(lead, size, 'bold')
  const plain = (text: string): NoteLine[] => wrap(text, width, size).map((t) => ({ lead: '', text: t }))
  // A long section name in a narrow column gets its own lines, or the first words would break apart beside it.
  if (left < width * 0.35) return [...wrap(`${who}:`, width, size, 'bold').map((l) => ({ lead: l, text: '' })), ...plain(words)]
  const first = wrap(words, left, size)[0]!
  return [{ lead, text: first }, ...plain(words.slice(first.length))]
}

// ───────────────────────── Drawing

export class Pen {
  ops: Op[] = []

  /** y is the baseline. Returns the width drawn. */
  text(s: string, x: number, y: number, size: number, opts: { face?: Face; color?: string; align?: 'left' | 'center' | 'right'; turn?: number } = {}): number {
    if (!s) return 0
    const { face = 'text', color = INK, align = 'left', turn } = opts
    const w = measure(s, size, face)
    const left = align === 'left' ? x : align === 'right' ? x - w : x - w / 2
    this.ops.push({ k: 'text', x: left, y, s, size, face, color, ...(turn ? { turn } : {}) })
    return w
  }
  rect(x: number, y: number, w: number, h: number, look: { fill?: string; stroke?: string; width?: number; alpha?: number }): void {
    this.ops.push({ k: 'rect', x, y, w, h, ...look })
  }
  line(x0: number, y0: number, x1: number, y1: number, width: number, color: string = INK, dash?: number[]): void {
    this.ops.push({ k: 'path', d: [['M', x0, y0], ['L', x1, y1]], stroke: color, width, ...(dash ? { dash } : {}) })
  }
  path(d: Path, look: { fill?: string; stroke?: string; width?: number; dash?: number[]; alpha?: number }): void {
    this.ops.push({ k: 'path', d, ...look })
  }
  clip(x: number, y: number, w: number, h: number, draw: () => void): void {
    this.ops.push({ k: 'clip', x, y, w, h })
    draw()
    this.ops.push({ k: 'end' })
  }
}

const ROUND = 0.5523
export const circle = (x: number, y: number, r: number): Path => ellipse(x, y, r, r)
export function ellipse(x: number, y: number, rx: number, ry: number): Path {
  const a = rx * ROUND
  const b = ry * ROUND
  return [
    ['M', x + rx, y],
    ['C', x + rx, y + b, x + a, y + ry, x, y + ry],
    ['C', x - a, y + ry, x - rx, y + b, x - rx, y],
    ['C', x - rx, y - b, x - a, y - ry, x, y - ry],
    ['C', x + a, y - ry, x + rx, y - b, x + rx, y],
    ['Z'],
  ]
}
export const polyline = (points: readonly { x: number; y: number }[], closed = false): Path => [
  ...points.map((p, i): Path[number] => [i ? 'L' : 'M', p.x, p.y]),
  ...(closed ? ([['Z']] as Path) : []),
]

// ───────────────────────── Paper

export type Paper = 'letter' | 'a4'
export const PAPER: Record<Paper, { width: number; height: number; name: string }> = {
  letter: { width: 612, height: 792, name: 'Letter' },
  a4: { width: 595.28, height: 841.89, name: 'A4' },
}
export const landscape = (paper: Paper): { width: number; height: number } => ({ width: PAPER[paper].height, height: PAPER[paper].width })
