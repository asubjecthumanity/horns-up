/**
 * How a show travels inside the phone dot book. A JSON heading holds the words; everything with a number in it is
 * packed as small integers, one kind after another, because runs of similar numbers squeeze well. 150 people through
 * 60 sets come to about 40 KB.
 *
 * Positions are stored in 1/64 of a step. That is finer than anyone prints, but a value can still land on the other
 * side of a rounding edge, so the writer checks the words each dot turns into and nudges it until phone and paper agree.
 */
import { inflateSync } from 'fflate'
import { coordinateOf, type Coordinate, type Rounding } from '@core/coords'
import type { DotSymbol, FieldSpec, Pt } from '@core/types'

export const QUANTUM = 64
/** Moments inside a move, in 1/16 of a count. */
export const TICKS = 16

export interface BookSet {
  id: string
  name: string
  counts: number
  hold: number
  bars: string
  marks: string[]
}

export interface Heading {
  version: 1
  /** Keeps a student's own notes attached to this show when a newer file arrives. */
  showId: string
  title: string
  ensemble: string
  stamp: string
  /** Set when dots that changed since an earlier handout are marked. */
  since: string
  rounding: Rounding
  field: FieldSpec
  sections: { name: string; color: string; symbol: DotSymbol }[]
  people: { id: string; label: string; name: string; section: number; vacant: boolean }[]
  sets: BookSet[]
  /** Known (count, second) pairs; time runs evenly between them. Second 0 is count 0. */
  clock: [number, number][]
  /** Counts that begin a bar. */
  downbeats: number[]
  /** Everything said about more than one dot, once. */
  phrases: string[]
  /** Where count 0 falls in the recording, when one is included. */
  musicStart: number
  props: { name: string; round: boolean; width: number; depth: number; color: string; at: ([number, number, number] | null)[] }[]
}

/** One performer's walk into one set. */
export interface BookDot {
  at: Pt
  /** Tenths: 80 is 8 to 5. 0 when they stand still. */
  step10: number
  /** Whole count on the way, and where they are on it. `told` when one of the lines already says so. */
  mid: { count: number; at: Pt; told: boolean } | null
  /** Interior corners of the walk, with the count each is reached on; first and last are leaving and arriving. */
  legs: { t: number; x: number; y: number }[]
  /** New facing, when it changes here. */
  facing: number | null
  lines: string[]
  changed: boolean
}

export interface Book extends Heading {
  /** dots[person][set] */
  dots: BookDot[][]
}

export const FLAG = { path: 1, facing: 2, lines: 4, changed: 8, moves: 16, told: 32 } as const

export const midCount = (counts: number): number => Math.round(counts / 2)

export function legAt(legs: BookDot['legs'], t: number): Pt {
  const first = legs[0]!
  if (t <= first.t) return first
  for (let i = 1; i < legs.length; i++) {
    const b = legs[i]!
    if (t <= b.t) {
      const a = legs[i - 1]!
      const u = b.t > a.t ? (t - a.t) / (b.t - a.t) : 1
      return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u }
    }
  }
  return legs[legs.length - 1]!
}

export const wordsMatch = (a: Coordinate, b: Coordinate): boolean =>
  a.side === b.side && a.line === b.line && a.xDir === b.xDir && Math.abs(a.xSteps - b.xSteps) < 1e-6 && a.ref === b.ref && a.yDir === b.yDir && Math.abs(a.ySteps - b.ySteps) < 1e-6

export const spotOf = (book: Pick<Heading, 'field' | 'rounding'>, p: Pt): Coordinate => coordinateOf(p, book.field, book.rounding)

export function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const raw = atob(text)
  const out = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

export function openBook(packed: Uint8Array): Book {
  const bytes = inflateSync(packed)
  const length = bytes[0]! | (bytes[1]! << 8) | (bytes[2]! << 16)
  const heading = JSON.parse(new TextDecoder().decode(bytes.subarray(3, 3 + length))) as Heading
  let at = 3 + length
  const unsigned = (): number => {
    let v = 0
    let scale = 1
    for (;;) {
      const b = bytes[at++]!
      v += (b & 127) * scale
      if (b < 128) return v
      scale *= 128
    }
  }
  const signed = (): number => {
    const v = unsigned()
    return v & 1 ? -(v + 1) / 2 : v / 2
  }
  const { people, sets, phrases } = heading
  const each = <T>(read: (person: number, set: number) => T): T[][] => people.map((_, p) => sets.map((_, s) => read(p, s)))

  const flags = each(() => unsigned())
  const running = (): number[][] =>
    people.map(() => {
      let v = 0
      return sets.map(() => (v += signed()))
    })
  const xs = running()
  const ys = running()
  const steps = each((p, s) => (flags[p]![s]! & FLAG.moves ? unsigned() : 0))
  const facings = each((p, s) => (flags[p]![s]! & FLAG.facing ? unsigned() : null))
  const lines = each((p, s) => (flags[p]![s]! & FLAG.lines ? Array.from({ length: unsigned() }, () => phrases[unsigned()]!) : []))
  const spot = (p: number, s: number): Pt => ({ x: xs[p]![s]! / QUANTUM, y: ys[p]![s]! / QUANTUM })

  const legs = each((p, s) => {
    const to = spot(p, s)
    const from = s ? spot(p, s - 1) : to
    const { counts } = sets[s]!
    if (!(flags[p]![s]! & FLAG.path)) return [{ t: 0, x: from.x, y: from.y }, { t: counts, x: to.x, y: to.y }]
    const leave = unsigned()
    const arrive = leave + unsigned()
    const out = [{ t: leave / TICKS, x: from.x, y: from.y }]
    let t = leave
    let x = Math.round(from.x * 16)
    let y = Math.round(from.y * 16)
    for (let n = unsigned(); n > 0; n--) {
      t += unsigned()
      x += signed()
      y += signed()
      out.push({ t: t / TICKS, x: x / 16, y: y / 16 })
    }
    out.push({ t: arrive / TICKS, x: to.x, y: to.y })
    return out
  })
  const dots = each((p, s): BookDot => {
    const flag = flags[p]![s]!
    const { counts } = sets[s]!
    const list = legs[p]![s]!
    let mid: BookDot['mid'] = null
    if (flag & FLAG.moves && counts > 1) {
      const near = legAt(list, midCount(counts))
      mid = { count: midCount(counts), at: { x: (Math.round(near.x * QUANTUM) + signed()) / QUANTUM, y: (Math.round(near.y * QUANTUM) + signed()) / QUANTUM }, told: !!(flag & FLAG.told) }
    }
    return { at: spot(p, s), step10: steps[p]![s]!, mid, legs: list, facing: facings[p]![s]!, lines: lines[p]![s]!, changed: !!(flag & FLAG.changed) }
  })
  return { ...heading, dots }
}
