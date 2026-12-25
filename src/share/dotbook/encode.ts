/** Packs a show for phones. Runs in the app; format.ts unpacks it on the phone. */
import { deflateSync, strToU8 } from 'fflate'
import { coordinateOf, strideTenths } from '@core/coords'
import { countToTime, measureLines } from '@core/music'
import type { PerformerId, Pt } from '@core/types'
import { legsOf } from '../simplify'
import type { Changes, Sheet } from '../words'
import { FLAG, legAt, midCount, QUANTUM, TICKS, wordsMatch, type Heading } from './format'

export interface BookOptions {
  people: PerformerId[]
  names: boolean
  notes: boolean
  stamp: string
  changes?: Changes
  music?: boolean
}

/** Curved moves are cut into straight legs. When a show has very many, slightly coarser legs keep the file small enough to email. */
const TOLERANCES = [0.08, 0.15, 0.3]
const COMFORTABLE = 90_000

export function packBook(sheet: Sheet, opts: BookOptions): Uint8Array {
  let packed = new Uint8Array()
  for (const tolerance of TOLERANCES) {
    packed = pack(sheet, opts, tolerance)
    if (packed.length < COMFORTABLE) break
  }
  return packed
}

function pack(sheet: Sheet, opts: BookOptions, tolerance: number): Uint8Array<ArrayBuffer> {
  const { show, compiled, rounding } = sheet
  const chosen = new Set(opts.people)
  // Everyone goes along as background, because a dot only makes sense next to its neighbours. Only those chosen get names and notes.
  const everyone = sheet.people
  const phrases: string[] = []
  const phraseId = new Map<string, number>()
  const phrase = (s: string): number => {
    let id = phraseId.get(s)
    if (id === undefined) {
      phraseId.set(s, (id = phrases.length))
      phrases.push(s)
    }
    return id
  }

  const kinds: number[][] = Array.from({ length: 8 }, () => [])
  const [flagsOut, xsOut, ysOut, stepsOut, facingsOut, linesOut, legsOut, midsOut] = kinds as [number[], number[], number[], number[], number[], number[], number[], number[]]
  const unsigned = (out: number[], v: number): void => {
    while (v >= 128) {
      out.push((v % 128) | 128)
      v = Math.floor(v / 128)
    }
    out.push(v)
  }
  const signed = (out: number[], v: number): void => unsigned(out, v < 0 ? -v * 2 - 1 : v * 2)

  /** The nearest storable spot that is described with exactly the same words. */
  const settle = (p: Pt): { x: number; y: number } => {
    const want = coordinateOf(p, show.field, rounding)
    const qx = Math.round(p.x * QUANTUM)
    const qy = Math.round(p.y * QUANTUM)
    for (const dx of [0, 1, -1, 2, -2])
      for (const dy of [0, 1, -1, 2, -2])
        if (wordsMatch(coordinateOf({ x: (qx + dx) / QUANTUM, y: (qy + dy) / QUANTUM }, show.field, rounding), want)) return { x: qx + dx, y: qy + dy }
    return { x: qx, y: qy }
  }

  for (const person of everyone) {
    const k = compiled.indexOf.get(person.id)!
    const dots = sheet.dots(person.id)
    const changed = opts.changes?.sets.get(person.id)
    const mine = chosen.has(person.id)
    let px = 0
    let py = 0
    show.sets.forEach((set, i) => {
      const dot = dots[i]!
      const travel = compiled.travels(i)[k]!
      const from = { x: px / QUANTUM, y: py / QUANTUM }
      const spot = settle(set.positions[person.id]!)
      signed(xsOut, spot.x - px)
      signed(ysOut, spot.y - py)
      const moves = !!dot.mid || Number.isFinite(dot.step)
      const path = i > 0 && moves && (!travel.straight || travel.leave > 0 || travel.arrive < set.counts)
      const lines = mine ? [...dot.how, ...(opts.notes ? dot.notes : [])] : []
      unsigned(flagsOut, (path ? FLAG.path : 0) | (dot.facing ? FLAG.facing : 0) | (lines.length ? FLAG.lines : 0) | (mine && changed?.has(set.id) ? FLAG.changed : 0) | (moves ? FLAG.moves : 0) | (mine && dot.mid?.told ? FLAG.told : 0))
      // Past 32 to 5 everything reads "Tiny", and 32.04 must not come back as a plain 32.
      if (moves) unsigned(stepsOut, dot.step > 32 ? 330 : Math.max(1, strideTenths(dot.step)))
      if (dot.facing) unsigned(facingsOut, Math.round(set.facings[person.id] ?? 0))
      if (lines.length) {
        unsigned(linesOut, lines.length)
        for (const s of lines) unsigned(linesOut, phrase(s))
      }
      const to = { x: spot.x / QUANTUM, y: spot.y / QUANTUM }
      let legs = [{ t: 0, ...from }, { t: set.counts, ...to }]
      if (path) {
        const leave = Math.round(travel.leave * TICKS)
        const arrive = Math.max(leave, Math.round(travel.arrive * TICKS))
        const inner = legsOf(travel, tolerance).slice(1, -1).filter((l) => l.t * TICKS > leave && l.t * TICKS < arrive)
        unsigned(legsOut, leave)
        unsigned(legsOut, arrive - leave)
        unsigned(legsOut, inner.length)
        legs = [{ t: leave / TICKS, ...from }]
        let t = leave
        let x = Math.round(from.x * 16)
        let y = Math.round(from.y * 16)
        for (const l of inner) {
          const [nt, nx, ny] = [Math.round(l.t * TICKS), Math.round(l.x * 16), Math.round(l.y * 16)]
          unsigned(legsOut, nt - t)
          signed(legsOut, nx - x)
          signed(legsOut, ny - y)
          ;[t, x, y] = [nt, nx, ny]
          legs.push({ t: t / TICKS, x: x / 16, y: y / 16 })
        }
        legs.push({ t: arrive / TICKS, ...to })
      }
      if (moves && set.counts > 1) {
        const real = settle(travel.at(midCount(set.counts)))
        const near = legAt(legs, midCount(set.counts))
        signed(midsOut, real.x - Math.round(near.x * QUANTUM))
        signed(midsOut, real.y - Math.round(near.y * QUANTUM))
      }
      px = spot.x
      py = spot.y
    })
  }

  const usedSections = show.sections.map((s) => ({ name: s.name, color: s.color, symbol: s.symbol }))
  const zero = countToTime(show.music, 0)
  const heading: Heading = {
    version: 1,
    showId: show.id,
    title: show.title,
    ensemble: show.ensemble,
    stamp: opts.stamp,
    since: opts.changes?.since.name ?? '',
    rounding,
    field: show.field,
    sections: usedSections,
    people: everyone.map((p) => {
      const mine = chosen.has(p.id)
      return { id: mine ? p.id : '', label: p.label, name: mine && opts.names ? p.name : '', section: Math.max(0, show.sections.findIndex((s) => s.id === p.section?.id)), vacant: p.vacant }
    }),
    sets: sheet.sets.map((s) => ({ id: s.id, name: s.name, counts: s.counts, hold: s.hold, bars: s.bars, marks: s.marks })),
    clock: clockOf(sheet, zero),
    downbeats: measureLines(show.music, compiled.total).map((m) => m.count),
    phrases,
    musicStart: opts.music ? zero : 0,
    props: show.props.map((p) => ({
      name: p.name, round: p.shape === 'ellipse', width: p.width, depth: p.depth, color: p.color,
      at: show.sets.map((s) => {
        const at = s.props[p.id]
        return at && !at.hidden ? [Math.round(at.x * 100) / 100, Math.round(at.y * 100) / 100, Math.round(at.rotation)] : null
      }),
    })),
  }
  const head = strToU8(JSON.stringify(heading))
  const size = kinds.reduce((n, k) => n + k.length, 3 + head.length)
  const bytes = new Uint8Array(size)
  bytes.set([head.length & 255, (head.length >> 8) & 255, (head.length >> 16) & 255])
  bytes.set(head, 3)
  let at = 3 + head.length
  for (const kind of kinds) {
    bytes.set(kind, at)
    at += kind.length
  }
  return deflateSync(bytes, { level: 9, mem: 12 })
}

/** The show's clock, one second mark per count, without the counts a straight line already explains to 4 ms. */
function clockOf({ show, compiled }: Sheet, zero: number): [number, number][] {
  const time = (c: number): number => countToTime(show.music, c) - zero
  const out: [number, number][] = [[0, 0]]
  let last = 0
  for (let c = 2; c <= compiled.total; c++) {
    const a = time(last)
    const pace = (time(c) - a) / (c - last)
    for (let k = last + 1; k < c; k++) {
      if (Math.abs(a + pace * (k - last) - time(k)) < 0.004) continue
      last = c - 1
      out.push([last, round(time(last))])
      break
    }
  }
  // A show of one set still needs a tempo.
  const end = Math.max(1, compiled.total)
  out.push([end, round(time(end))])
  return out
}
const round = (v: number): number => Math.round(v * 1000) / 1000
