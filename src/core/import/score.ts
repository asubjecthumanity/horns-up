/** What a score file knows about time, laid out in marching counts. Shared by the MusicXML and MIDI readers. */
import { countsPerMeasure, pulsesOf } from '../music'
import type { Music } from '../types'

export interface ScoreImport {
  title: string
  composer: string
  meters: Music['meters']
  tempo: Music['tempo']
  marks: Music['marks']
  totalCounts: number
  /** Anything the reader skipped or guessed, in words for the person importing. */
  warnings: string[]
}

/** The message is shown as it is. */
export class MusicFileError extends Error {}

/** Takes the score's title, measures, tempo and marks. The recording and its anchors stay. */
export const withScore = (music: Music, score: ScoreImport): Music => ({
  ...music,
  title: score.title || music.title,
  composer: score.composer || music.composer,
  meters: score.meters,
  tempo: score.tempo,
  marks: score.marks,
})

export type BarEvent =
  /** Quarter notes per minute from here on. */
  | { at: number; kind: 'tempo'; bpm: number }
  /** An accel. or rit. with no numbers of its own. */
  | { at: number; kind: 'slide'; faster: boolean; text: string }
  | { at: number; kind: 'mark'; label: string }

/** One measure, in the order it is played. Lengths and places are in quarter notes. */
export interface Bar {
  number: number
  beats: number
  unit: number
  /** Length of each count in a full measure of this metre. */
  pulses: number[]
  /** Differs from the sum of `pulses` in pickups and split measures. */
  length: number
  /** Quarter notes per minute as the measure begins. */
  tempo: number
  events: BarEvent[]
}

const EPS = 1e-4
/** An accel. further than this from the next tempo mark is not taken to lead there. */
const LONGEST_SLIDE = 64

export const sum = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0)
export const pulsesInQuarters = (beats: number, unit: number): number[] => pulsesOf(beats, unit).map((p) => (p * 4) / unit)

/** Turns bars into metres, tempo and marks on the running count. Every barline lands on a whole count. Adds to `warnings`. */
export function layOut(played: Bar[], warnings: string[]): Pick<ScoreImport, 'meters' | 'tempo' | 'marks' | 'totalCounts'> {
  const meters: Music['meters'] = []
  const marks: Music['marks'] = []
  const tempo: { count: number; quarters: number; pulse: number; slide?: Extract<BarEvent, { kind: 'slide' }>; measure: number }[] = []
  let count = 0
  let previous: Bar | null = null

  for (const [i, bar] of joinSplitBars(played).entries()) {
    const full = sum(bar.pulses)
    const pickup = i === 0 && bar.length < full - EPS
    const pulses = pickup ? pickupPulses(bar) : Math.abs(bar.length - full) < EPS ? bar.pulses : oddPulses(bar)
    // A pickup shorter than its counts sounds at the end of them, so the first full measure starts on a whole count.
    const lead = pickup ? sum(pulses) - bar.length : 0
    const number = pickup ? 0 : bar.number
    const meter = meterFor(pulses, bar)
    const last = meters.at(-1)
    if (!last || !previous || last.beats !== meter.beats || last.unit !== meter.unit || number !== previous.number + 1) {
      meters.push({ count, ...meter, measure: number })
    }
    previous = { ...bar, number }

    const starts = pulses.map((_, k) => sum(pulses.slice(0, k)))
    const place = (at: number): { count: number; pulse: number } => {
      const k = Math.max(0, starts.findLastIndex((s) => s <= at + EPS))
      return { count: count + k + Math.max(0, at - starts[k]!) / pulses[k]!, pulse: pulses[k]! }
    }
    const events = bar.events.map((e) => ({ ...e, at: e.at < EPS ? 0 : e.at + lead })).sort((a, b) => a.at - b.at)
    for (const e of events) if (e.kind === 'mark') marks.push({ count: place(e.at).count, label: e.label })

    let quarters = bar.tempo
    const times = [...new Set([...starts, ...events.filter((e) => e.kind !== 'mark').map((e) => e.at)])].sort((a, b) => a - b)
    for (const at of times) {
      const here = events.filter((e) => e.at === at)
      quarters = here.findLast((e) => e.kind === 'tempo')?.bpm ?? quarters
      const slide = here.find((e) => e.kind === 'slide')
      const spot = place(at)
      const now = tempo.at(-1)
      if (slide || !now || Math.abs(now.quarters - quarters) > EPS || Math.abs(now.pulse - spot.pulse) > EPS) {
        if (now && spot.count - now.count < EPS) tempo.pop()
        tempo.push({ ...spot, quarters, measure: number, slide })
      }
    }
    count += pulses.length
  }

  const out: Music['tempo'] = []
  for (const [i, t] of tempo.entries()) {
    const next = tempo[i + 1]
    const reaches = !!t.slide && !!next && next.pulse === t.pulse && next.count - t.count <= LONGEST_SLIDE &&
      (t.slide.faster ? next.quarters > t.quarters : next.quarters < t.quarters)
    if (t.slide && !reaches) {
      warnings.push(`“${t.slide.text}” at measure ${t.measure} does not say which tempo it leads to, so the tempo stays the same there. Add a tempo change if you need one.`)
    }
    const bpm = t.quarters / t.pulse
    if (reaches || Math.abs((out.at(-1)?.bpm ?? 0) - bpm) > EPS || out.at(-1)?.ramp) out.push({ count: t.count, bpm, ...(reaches && { ramp: true }) })
  }
  return { meters, tempo: out, marks, totalCounts: count }
}

/** A measure split by a repeat sign in the middle, or a pickup returning after a repeat, is one measure to march. */
function joinSplitBars(bars: Bar[]): Bar[] {
  const out: Bar[] = []
  for (const bar of bars) {
    const last = out.at(-1)
    const isPart = (b: Bar): boolean => b.length < sum(b.pulses) - EPS
    if (last && isPart(last) && isPart(bar) && Math.abs(last.length + bar.length - sum(last.pulses)) < EPS) {
      const shifted = bar.events.map((e) => ({ ...e, at: e.at + last.length }))
      const back: BarEvent[] = [{ at: last.length, kind: 'tempo', bpm: bar.tempo }]
      out[out.length - 1] = { ...last, length: last.length + bar.length, events: [...last.events, ...back, ...shifted] }
    } else out.push(bar)
  }
  return out
}

/** Whole counts from the end of the measure, as many as the pickup needs. */
function pickupPulses(bar: Bar): number[] {
  let from = bar.pulses.length - 1
  while (from > 0 && sum(bar.pulses.slice(from)) < bar.length - EPS) from--
  return bar.pulses.slice(from)
}

/** A measure of an unexpected length keeps its usual pulse; what is left over makes the last count longer. */
function oddPulses(bar: Bar): number[] {
  const pulse = bar.pulses[0]!
  const n = Math.max(1, Math.floor(bar.length / pulse + EPS))
  const pulses = new Array<number>(n).fill(pulse)
  pulses[n - 1] = bar.length - pulse * (n - 1)
  return pulses
}

/** The time signature to show. Falls back to plain quarters when no usual signature has this many counts. */
function meterFor(pulses: number[], bar: Bar): { beats: number; unit: number } {
  let unit = bar.unit
  let beats = (sum(pulses) * unit) / 4
  while (Math.abs(beats - Math.round(beats)) > EPS && unit < 64) {
    unit *= 2
    beats *= 2
  }
  const meter = { beats: Math.round(beats), unit }
  return countsPerMeasure(meter) === pulses.length ? meter : { beats: pulses.length, unit: 4 }
}
