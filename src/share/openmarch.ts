/**
 * The OpenMarch Universal Standard (.om), written from its published Apache-2.0 schema, version 0.4.0
 * (npm: @openmarch/schema). Positions, curved paths, facings, tempo, bars, letters and props all have a place in it.
 *
 * It has no holds: a page is nothing but the walk into it. So a hold becomes a page of its own where nobody moves.
 */
import { yardLines } from '@core/field'
import { STEP_INCHES, turnBetween } from '@core/geometry'
import { countToTime, measureLines } from '@core/music'
import type { DrillSet, DotSymbol } from '@core/types'
import { legsOf } from './simplify'
import type { Sheet } from './words'

const VERSION = '0.4.0'
const TICKS = 480
/** Beat 0 is the starting picture and takes no time, so the first count of the show is beat 1. */
const tick = (count: number): number => Math.round((count + 1) * TICKS)
const round = (v: number): number => Math.round(v * 1e4) / 1e4
const feet = (steps: number): number => round((steps * STEP_INCHES) / 12)

const SHAPES: Record<DotSymbol, 'circle' | 'square' | 'triangle' | 'cross'> = {
  circle: 'circle', ring: 'circle', hex: 'circle', pentagon: 'circle', square: 'square', diamond: 'square',
  triangle: 'triangle', triangleDown: 'triangle', flag: 'triangle', star: 'triangle', cross: 'cross', plus: 'cross',
}
const rgba = (hex: string, alpha: number): string => {
  const n = parseInt(hex.slice(1), 16)
  // The standard allows no spaces here.
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`
}

interface Leg { set: DrillSet; index: number; id: string; name: string; start: number; counts: number; hold: boolean }

export function makeOpenMarch(sheet: Sheet, createdAt = new Date()): string {
  const { show, compiled } = sheet
  const { field, music } = show
  const seconds = (from: number, to: number): number => round(countToTime(music, to) - countToTime(music, from))

  const pages: Leg[] = []
  show.sets.forEach((set, index) => {
    const span = compiled.spans[index]!
    const add = (name: string, start: number, counts: number, hold: boolean): number => pages.push({ set, index, id: String(pages.length + 1), name, start, counts, hold })
    add(set.name, span.start, set.counts, false)
    if (set.hold) add(`${set.name} hold`, span.arrive, set.hold, true)
  })

  const marcher = new Map(sheet.people.map((p, i) => [p.id, i + 1]))
  const exactPaths: unknown[] = []
  sheet.people.forEach((p, k) => {
    for (let i = 1; i < show.sets.length; i++) {
      const t = compiled.travels(i)[k]!
      const start = compiled.spans[i]!.start
      if (t.length < 1e-3 || (t.straight && t.leave === 0 && t.arrive === show.sets[i]!.counts)) continue
      const legs = legsOf(t, 0.03)
      const startTick = tick(start + t.leave)
      const keys = [{ tick: 0, u: 0 }]
      const points: [number, number][] = []
      for (const leg of legs.slice(1)) {
        const at = tick(start + leg.t) - startTick
        if (at <= keys.at(-1)!.tick) continue
        points.push([round(leg.x), round(leg.y)])
        keys.push({ tick: at, u: points.length })
      }
      if (!points.length) continue
      exactPaths.push({
        marcherId: String(marcher.get(p.id)),
        startTick,
        endTick: startTick + keys.at(-1)!.tick,
        path: { v: 1, from: [round(legs[0]!.x), round(legs[0]!.y)], shapes: [{ kind: 'points', points }], keys },
      })
    }
  })

  const facing: unknown[] = []
  for (const p of sheet.people) {
    let last = 0
    const keys: { tick: number; easeTicks: number; degrees: number }[] = []
    show.sets.forEach((set, i) => {
      const turn = turnBetween(((last % 360) + 360) % 360, set.facings[p.id] ?? 0)
      if (!turn) return
      last += turn
      // People turn on the last count of the move.
      keys.push(i ? { tick: tick(compiled.spans[i]!.arrive), easeTicks: TICKS, degrees: last } : { tick: 0, easeTicks: 0, degrees: last })
    })
    if (keys.length) facing.push({ marcherId: String(marcher.get(p.id)), keys })
  }

  const marks = new Map(music.marks.map((m) => [Math.round(m.count), m.label]))
  const props = show.props.filter((p) => pages.every((page) => page.set.props[p.id]))
  const edges = [
    { name: 'front sideline', terseName: 'FSL', y: 0, visible: false },
    ...field.hashes.map((h) => ({ name: h.name, terseName: h.short, y: h.y, visible: true })),
    { name: 'back sideline', terseName: 'BSL', y: field.depth, visible: false },
  ]

  return JSON.stringify({
    omSchemaVersion: VERSION,
    metadata: {
      createdAtUtc: createdAt.toISOString(),
      info: { title: show.title, ...(show.designer && { author: show.designer }), ...(show.ensemble && { school: show.ensemble }), ...(show.season && { year: show.season }) },
      performanceArea: {
        yOrigin: 'front',
        inchesPerStep: STEP_INCHES,
        xCheckpoints: yardLines(field).map(({ x, yard }) => {
          const name = field.kind === 'floor' ? String(Math.abs(x)) : String(yard)
          return {
            name: field.kind === 'floor' ? `${name}-step line` : `${name} yard line`, terseName: name, useAsReference: true, visible: true, stepsFromCenter: x,
            ...(field.numbers && yard > 0 && yard % 10 === 0 ? { fieldLabel: name } : {}),
          }
        }),
        yCheckpoints: edges.map((e) => ({ name: e.name, terseName: e.terseName, useAsReference: true, visible: e.visible, stepsFromYOrigin: round(e.y) })),
        widthFeet: feet(field.width),
        heightFeet: feet(field.depth),
        useHashes: field.hashes.length > 0,
      },
    },
    performers: sheet.people.map((p) => ({
      id: marcher.get(p.id)!, label: p.label, section: p.sectionName || 'Other', ...(p.name && { name: p.name }), ...(p.notes && { notes: p.notes }),
    })),
    performerAppearance: {
      performers: [],
      sections: show.sections.map((s) => ({ section: s.name, fillRgba: rgba(s.color, 1), strokeRgba: 'rgba(0,0,0,0)', strokeWidth: 1, visible: true, textVisible: true, shape: SHAPES[s.symbol] })),
    },
    pages: pages.map((p, i) => ({
      id: p.id,
      name: p.name,
      startBeatIndex: i ? p.start + 1 : 0,
      counts: p.counts,
      duration: seconds(p.start, p.start + p.counts),
      isSubset: p.hold || !!p.set.subset,
    })),
    tempoSections: tempoSections(sheet),
    measures: measureLines(music, compiled.total - 1).map((m) => ({
      startBeatIndex: m.count + 1, name: String(m.measure), ...(marks.has(m.count) && { rehearsalMark: marks.get(m.count) }),
    })),
    coordinates: pages.flatMap((page) =>
      sheet.people.map((p) => {
        const at = page.set.positions[p.id]!
        return { marcherId: String(marcher.get(p.id)), pageId: page.id, xSteps: round(at.x), ySteps: round(at.y) }
      })),
    ...(exactPaths.length && { exactPaths }),
    ...(facing.length && { facing }),
    ...(props.length && {
      props: {
        items: props.map((p) => ({
          id: p.id,
          label: p.name,
          fillRgba: rgba(p.color, 0.6),
          rings: [{ points: p.shape === 'ellipse' ? ring(24) : [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]] }],
          size: [{ tick: 0, widthSteps: p.width, depthSteps: p.depth }],
          ...propTracks(sheet, p.id),
        })),
        coordinates: props.flatMap((p) => pages.map((page) => ({ propId: p.id, pageId: page.id, xSteps: round(page.set.props[p.id]!.x), ySteps: round(page.set.props[p.id]!.y) }))),
      },
    }),
  })
}

const ring = (n: number): [number, number][] =>
  Array.from({ length: n }, (_, i) => [round(Math.cos((i * 2 * Math.PI) / n) / 2), round(Math.sin((i * 2 * Math.PI) / n) / 2)])

function propTracks({ show, compiled }: Sheet, id: string): { facing?: unknown[]; visible?: unknown[] } {
  const facing: unknown[] = []
  const visible: unknown[] = []
  let turned = 0
  let shown = true
  show.sets.forEach((set, i) => {
    const at = set.props[id]!
    const span = compiled.spans[i]!
    // Our turns run clockwise as drawn; the standard's run the other way.
    if (-at.rotation !== turned) facing.push(i ? { tick: tick(span.arrive), easeTicks: set.counts * TICKS, degrees: -at.rotation } : { tick: 0, degrees: -at.rotation })
    turned = -at.rotation
    if (!at.hidden !== shown) visible.push({ tick: i ? tick(span.start) : 0, visible: !at.hidden })
    shown = !at.hidden
  })
  return { ...(facing.length && { facing }), ...(visible.length && { visible }) }
}

/** One entry per stretch of steady tempo; a ritard or a hand-mapped recording is written count by count. */
function tempoSections({ show, compiled }: Sheet): { tempo: number; numberOfBeats: number }[] {
  const out: { tempo: number; numberOfBeats: number }[] = []
  for (let c = 0; c < compiled.total; c++) {
    const tempo = Math.round((60 / (countToTime(show.music, c + 1) - countToTime(show.music, c))) * 1000) / 1000
    const last = out.at(-1)
    if (last && Math.abs(last.tempo - tempo) < 0.002) last.numberOfBeats++
    else out.push({ tempo, numberOfBeats: 1 })
  }
  return out
}
