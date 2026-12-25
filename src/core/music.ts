/**
 * Counts ↔ seconds, measures and tempo. Drill lives in counts; everything the audience hears lives in seconds.
 *
 * Seconds are always positions in the audio file, so count 0 need not be second 0: a recording may open with
 * silence or a pickup. Three ways a Music sets its clock:
 *   no anchors    the tempo list alone, starting at second 0
 *   one anchor    the tempo list, slid so that this count falls on that second
 *   two or more   straight lines between anchors; the tempo list is ignored until the anchors are cleared
 */
import type { Music } from './types'

type Meter = Music['meters'][number]

/** Playheads arrive through floating point; a hair before the barline is on the barline. */
const EPS = 1e-6

// ───────────────────────── The marching pulse

/**
 * One count is one step, so a count is the beat people march to, not always the bottom of the time signature:
 *   x/4, x/2     the written beat. Cut time (2/2) is 2 counts to the measure, one per half note.
 *   x/8, x/16    in threes when the top divides by 3: 6/8 is 2 counts, 9/8 is 3, 12/8 is 4, 3/8 is 1.
 *                Otherwise in twos, with the odd one added to the last: 5/8 is 2+3 (2 counts), 7/8 is
 *                2+2+3 (3 counts). Every measure then holds whole counts, so sets can land on any barline;
 *                the long count simply lasts longer, which importers write into the tempo.
 * Returns the length of each count in written beats.
 */
export function pulsesOf(beats: number, unit: number): number[] {
  const n = Math.max(1, Math.round(beats))
  if (unit <= 4) return new Array<number>(n).fill(1)
  if (n % 3 === 0) return new Array<number>(n / 3).fill(3)
  const pulses = new Array<number>(Math.max(1, n >> 1)).fill(2)
  pulses[pulses.length - 1]! += n - 2 * pulses.length
  return pulses
}

export const countsPerMeasure = (meter: { beats: number; unit: number }): number => pulsesOf(meter.beats, meter.unit).length

// ───────────────────────── Compiled tables

/** From `count` on, tempo is bpm + slope × (counts since). Seconds follow in closed form. */
interface Stretch { count: number; time: number; bpm: number; slope: number }
interface Run extends Meter { per: number; end: number }
interface Table { stretches: Stretch[]; runs: Run[] }

const tables = new WeakMap<Music, Table>()

function tableOf(music: Music): Table {
  let table = tables.get(music)
  if (!table) tables.set(music, (table = { stretches: compileTime(music), runs: compileMeters(music.meters) }))
  return table
}

const secondsInto = (s: Stretch, counts: number): number =>
  s.slope && counts > 0 ? (60 / s.slope) * Math.log1p((s.slope * counts) / s.bpm) : (60 * counts) / s.bpm

const countsInto = (s: Stretch, seconds: number): number =>
  s.slope && seconds > 0 ? (s.bpm / s.slope) * Math.expm1((s.slope * seconds) / 60) : (s.bpm * seconds) / 60

function compileTime(music: Music): Stretch[] {
  const anchors = increasing(music.anchors)
  if (anchors.length > 1) {
    return anchors.slice(0, -1).map((a, i) => {
      const b = anchors[i + 1]!
      return { count: a.count, time: a.time, bpm: (60 * (b.count - a.count)) / (b.time - a.time), slope: 0 }
    })
  }
  const events = music.tempo
    .filter((e) => e.count >= 0 && Number.isFinite(e.bpm) && e.bpm > 0)
    .sort((a, b) => a.count - b.count)
    .filter((e, i, all) => all[i + 1]?.count !== e.count)
  if (!events.length) events.push({ count: 0, bpm: 120 })
  events[0] = { ...events[0]!, count: 0 }
  const out: Stretch[] = []
  for (const [i, e] of events.entries()) {
    const next = events[i + 1]
    const last = out.at(-1)
    out.push({
      count: e.count,
      time: last ? last.time + secondsInto(last, e.count - last.count) : 0,
      bpm: e.bpm,
      slope: e.ramp && next ? (next.bpm - e.bpm) / (next.count - e.count) : 0,
    })
  }
  const pin = anchors[0]
  if (pin) {
    const s = at(out, 'count', pin.count)
    const slide = pin.time - (s.time + secondsInto(s, pin.count - s.count))
    for (const stretch of out) stretch.time += slide
  }
  return out
}

function compileMeters(meters: Meter[]): Run[] {
  const list = meters.length ? [...meters].sort((a, b) => a.count - b.count) : [{ count: 0, beats: 4, unit: 4, measure: 1 }]
  return list.map((m, i) => ({ ...m, per: countsPerMeasure(m), end: list[i + 1]?.count ?? Infinity }))
}

/** Anchors in order, without any that would make time stand still or run backwards. */
function increasing(anchors: Music['anchors']): Music['anchors'] {
  const out: Music['anchors'] = []
  for (const a of [...anchors].sort((x, y) => x.count - y.count)) {
    const last = out.at(-1)
    if (Number.isFinite(a.count) && Number.isFinite(a.time) && (!last || (a.count > last.count && a.time > last.time))) out.push(a)
  }
  return out
}

/** The last entry at or before `value`; the first one when there is none. */
function at<K extends string, T extends Record<K, number>>(list: T[], key: K, value: number): T {
  let lo = 0
  let hi = list.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (list[mid]![key] <= value) lo = mid
    else hi = mid - 1
  }
  return list[lo]!
}

// ───────────────────────── Asking

/** Where a count falls in the audio file, in seconds. */
export function countToTime(music: Music, count: number): number {
  const s = at(tableOf(music).stretches, 'count', count)
  return s.time + secondsInto(s, count - s.count)
}

export function timeToCount(music: Music, seconds: number): number {
  const s = at(tableOf(music).stretches, 'time', seconds)
  return s.count + countsInto(s, seconds - s.time)
}

/** Counts per minute at this moment. On a change, the new tempo. */
export function bpmAt(music: Music, count: number): number {
  const s = at(tableOf(music).stretches, 'count', count)
  return s.bpm + s.slope * Math.max(0, count - s.count)
}

export interface BeatPosition {
  measure: number
  /** 1 = the first count of the measure. */
  beat: number
  isDownbeat: boolean
  beatsInMeasure: number
}

/** Measure 0 is a pickup: its counts are numbered as the end of a full measure ("4" before "1") and carry no downbeat. */
export function measureAt(music: Music, count: number): BeatPosition {
  const { runs } = tableOf(music)
  const c = count + EPS
  const run = at(runs, 'count', c)
  const bar = Math.floor((c - run.count) / run.per)
  const start = run.count + bar * run.per
  const length = Math.min(run.per, Math.ceil(run.end - start - EPS))
  const missing = run === runs[0] && run.measure === 0 && runs[1] ? Math.max(0, runs[1].per - length) : 0
  const beat = missing + Math.floor(c - start) + 1
  return { measure: run.measure + bar, beat, isDownbeat: beat === 1, beatsInMeasure: missing + length }
}

export interface MeasureLine {
  count: number
  measure: number
  beats: number
  unit: number
  /** The time signature differs from the measure before, so it should be printed. */
  newMeter: boolean
}

/** Every barline from the top up to and including `total`. */
export function measureLines(music: Music, total: number): MeasureLine[] {
  const out: MeasureLine[] = []
  for (const run of tableOf(music).runs) {
    const end = Math.min(run.end - EPS, total + EPS)
    for (let bar = 0, count = run.count; count < end; count = run.count + ++bar * run.per) {
      const last = out.at(-1)
      out.push({ count, measure: run.measure + bar, beats: run.beats, unit: run.unit, newMeter: last?.beats !== run.beats || last.unit !== run.unit })
    }
  }
  return out
}

/** The count a measure starts on. After a written-out repeat the same number comes round again; this is the first time. */
export function countOfMeasure(music: Music, measure: number): number | null {
  for (const run of tableOf(music).runs) {
    const count = run.count + (measure - run.measure) * run.per
    if (measure >= run.measure && count < run.end - EPS) return count
  }
  return null
}

// ───────────────────────── Tempo, metre and marks

const inOrder = <T extends { count: number }>(list: T[]): T[] => list.sort((a, b) => a.count - b.count)
const without = <T extends { count: number }>(list: T[], count: number): T[] => list.filter((e) => Math.abs(e.count - count) > EPS)
const usableBpm = (bpm: number): number => Math.max(20, Math.min(400, bpm))

/** Changes the tempo already in force at `count`, wherever it was set. */
export function setTempo(music: Music, bpm: number, count = 0): Music {
  if (!Number.isFinite(bpm)) return music
  const list = music.tempo.length ? music.tempo : [{ count: 0, bpm }]
  const target = at(inOrder([...list]), 'count', count + EPS)
  return { ...music, tempo: list.map((e) => (e === target ? { ...e, bpm: usableBpm(bpm) } : e)) }
}

/** A new tempo from `count` on. With `ramp` it slides from here to the next change. */
export function addTempoChange(music: Music, count: number, bpm: number, ramp = false): Music {
  if (!Number.isFinite(bpm) || !Number.isFinite(count)) return music
  const c = Math.max(0, count)
  return { ...music, tempo: inOrder([...without(music.tempo, c), { count: c, bpm: usableBpm(bpm), ...(ramp && { ramp }) }]) }
}

/** The opening tempo always stays. */
export function removeTempoChange(music: Music, count: number): Music {
  const tempo = without(music.tempo, count)
  return tempo.length === music.tempo.length || count < EPS ? music : { ...music, tempo }
}

/**
 * Starts a new measure at `count` in this metre. If that is not on a barline, the measure before is cut short.
 * Later measures are renumbered, keeping any jump in the printed numbers (a written-out repeat).
 * Setting the same metre as before removes the change.
 */
export function setMeterAt(music: Music, count: number, beats: number, unit: number): Music {
  const c = Math.max(0, count)
  const { runs } = tableOf(music)
  const barsIn = (from: Meter, to: number): number => Math.ceil((to - from.count) / countsPerMeasure(from) - EPS)
  const jumps = new Map(runs.map((r, i) => [r.count, i ? r.measure - (runs[i - 1]!.measure + barsIn(runs[i - 1]!, r.count)) : 0]))
  const meters: Meter[] = []
  for (const m of inOrder([...without<Meter>(runs, c), { count: c, beats, unit, measure: runs[0]!.measure }])) {
    const last = meters.at(-1)
    const jump = jumps.get(m.count) ?? 0
    const bars = last ? (m.count - last.count) / countsPerMeasure(last) : 0
    if (last && Math.abs(bars - Math.round(bars)) < EPS && !jump && last.beats === m.beats && last.unit === m.unit) continue
    meters.push({ count: m.count, beats: m.beats, unit: m.unit, measure: last ? last.measure + barsIn(last, m.count) + jump : m.measure })
  }
  return { ...music, meters }
}

/** One mark to a count: a second one replaces the first. */
export const addMark = (music: Music, count: number, label: string): Music => ({
  ...music,
  marks: inOrder([...without(music.marks, count), { count, label }]),
})

export const removeMark = (music: Music, count: number): Music => ({ ...music, marks: without(music.marks, count) })

// ───────────────────────── Fitting counts to a recording

/**
 * Beat times tapped or detected in the recording, one per count from `startCount`. They replace whatever was
 * known about those counts; anchors on either side stay. One beat alone pins that count to that second.
 * Beats a straight line already predicts within `tolerance` seconds are left out, so a steady tempo stays two
 * anchors. Tapping by hand is looser than detection: 0.03 suits it.
 */
export function applyBeats(music: Music, beatTimes: readonly number[], startCount: number, tolerance = 0.01): Music {
  const beats = increasing(beatTimes.map((time, i) => ({ count: startCount + i, time })))
  const first = beats[0]
  const last = beats.at(-1)
  if (!first || !last) return music
  const before = music.anchors.filter((a) => a.count < first.count && a.time < first.time)
  const after = music.anchors.filter((a) => a.count > last.count && a.time > last.time)
  return { ...music, anchors: [...before, ...straighten(beats, tolerance), ...after] }
}

/** Ramer–Douglas–Peucker on time alone: every dropped anchor is within `tolerance` of the line that replaces it. */
function straighten(anchors: Music['anchors'], tolerance: number): Music['anchors'] {
  const keep = new Set([0, anchors.length - 1])
  const todo: [number, number][] = [[0, anchors.length - 1]]
  for (let range = todo.pop(); range; range = todo.pop()) {
    const [from, to] = range
    const a = anchors[from]!
    const b = anchors[to]!
    let worst = tolerance
    let split = -1
    for (let i = from + 1; i < to; i++) {
      const p = anchors[i]!
      const off = Math.abs(p.time - (a.time + ((b.time - a.time) * (p.count - a.count)) / (b.count - a.count)))
      if (off > worst) [worst, split] = [off, i]
    }
    if (split > 0) {
      keep.add(split)
      todo.push([from, split], [split, to])
    }
  }
  return anchors.filter((_, i) => keep.has(i))
}

/** Makes every count fall `seconds` later in the recording (negative: earlier). */
export const shiftAudio = (music: Music, seconds: number): Music => ({
  ...music,
  anchors: music.anchors.length
    ? music.anchors.map((a) => ({ count: a.count, time: a.time + seconds }))
    : [{ count: 0, time: seconds }],
})

/** Forgets how counts line up with the recording and goes back to the tempo list. */
export const clearAudioMap = (music: Music): Music => (music.anchors.length ? { ...music, anchors: [] } : music)
