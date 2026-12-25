/**
 * The drill on the landing page, written with the app's own engine: the band spells the name, moves onto shapes, trades
 * spots for the easiest walk, and loses somebody. `site/tools/build.mjs` runs this once in a browser and keeps the answer
 * in sets.json, because matching 200 people takes longer than a page should.
 */
import { script, SCRIPT_WIDTH } from '@app/screens/script'
import { assign } from '@core/assign'
import { formSpots } from '@core/forms'
import type { Form, FormKind, Pt } from '@core/types'
import { NAME_LINE, type Sets } from './name'

const form = (kind: FormKind, points: Pt[], people: number, more: Partial<Form> = {}): Pt[] =>
  formSpots({ id: kind, kind, points, slots: Array<string>(people).fill('x'), spacing: 'fit', interval: 2, ...more })

/** Shares people out over lines in proportion to their lengths. */
function share(total: number, lengths: number[]): number[] {
  const sum = lengths.reduce((a, b) => a + b, 0)
  const out = lengths.map((l) => Math.floor((total * l) / sum))
  for (let i = 0, left = total - out.reduce((a, b) => a + b, 0); left > 0; i++, left--) out[i % out.length]!++
  return out
}

const FRONT = 8
const HALF = 54
const ARCS = 5
const arc = (row: number, rise: number): Pt[] => {
  const y = FRONT + row * 6.5
  return [{ x: -HALF, y: y + rise }, { x: 0, y }, { x: HALF, y: y + rise }]
}
const ROWS = 8

export function makeSets(): Sets {
  const word = script()!
  const k = 128 / SCRIPT_WIDTH
  const name = word.people.map((p) => {
    const at = word.at(p.s)
    return { x: (at.x - SCRIPT_WIDTH / 2) * k, y: NAME_LINE - at.y * k }
  })
  const n = name.length

  const perArc = share(n, Array<number>(ARCS).fill(1))
  const arcs = (rise: number): Pt[] => perArc.flatMap((people, row) => form('arc', arc(row, rise), people))
  const flat = arcs(3)
  const inArcs = assign(name, flat, 'easy')
  const deep = arcs(22)

  const diamonds = [26, 19, 12, 5]
  const spots = share(n, diamonds).flatMap((people, i) => form('polygon', [{ x: 0, y: 31 }, { x: 0, y: 31 - diamonds[i]! }], people, { sides: 4, closed: true }).map((p) => ({ x: p.x * 1.9, y: p.y })))
  const second = inArcs.map((j) => deep[j]!)
  const inDiamonds = assign(second, spots, 'easy')
  const third = inDiamonds.map((j) => spots[j]!)

  const perRow = share(n, Array<number>(ROWS).fill(1))
  const row = (r: number, people: number): Pt[] => form('line', [{ x: -HALF, y: FRONT + r * 6.5 }, { x: HALF, y: FRONT + r * 6.5 }], people)
  const ranks = perRow.flatMap((people, r) => row(r, people))
  const inRanks = assign(third, ranks, 'easy')
  const fourth = inRanks.map((j) => ranks[j]!)

  // Somebody in the second row, a little right of the 50, where the eye already is.
  const gone = perRow[0]! + Math.round(perRow[1]! * 0.62)
  const leaver = inRanks.indexOf(gone)
  const closer = row(1, perRow[1]! - 1)
  const closed = inRanks.map((j, i) => {
    const place = j - perRow[0]!
    if (i === leaver || place < 0 || place >= perRow[1]!) return ranks[j]!
    return closer[j < gone ? place : place - 1]!
  })

  const flatten = (list: Pt[]): number[] => list.flatMap((p) => [Math.round(p.x * 10), Math.round(p.y * 10)])
  return {
    stroke: word.people.map((p) => Math.round(p.s * 100) / 100),
    symbol: word.people.map((p) => p.symbol),
    color: word.people.map((p) => p.color),
    spots: [name, inArcs.map((j) => flat[j]!), second, third, fourth, closed].map(flatten),
    leaver,
    handles: [arc(0, 3), arc(0, 22)],
  }
}

declare global {
  interface Window { makeSets: typeof makeSets }
}
window.makeSets = makeSets
