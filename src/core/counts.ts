/**
 * Making sets longer and shorter without wrecking what comes after.
 *
 * Two different things happen in a season, and they need different answers:
 *   "Set 5 takes 16 counts, not 12."      The music is the same; the sets after it slide along the music.
 *                                         resizeSet, setHold, pushEdge
 *   "The arranger put 8 counts in at C."  The music itself is longer; sets, bars, letters, tempo and the recording's
 *                                         sync points all slide together, so everything keeps its own music.
 *                                         insertCounts, removeCounts
 */
import { newId } from './ids'
import { setIndexAt, setSpans, totalCounts } from './motion'
import { addTempoChange, applyBeats, bpmAt, countsPerMeasure, countToTime, measureAt } from './music'
import { addSet, mapSet, renumberSets, updateSet, usesPlainNumbers } from './ops'
import type { DrillSet, Music, Show } from './types'

type Meter = Music['meters'][number]
type Anchor = Music['anchors'][number]

const EPS = 1e-6

// ───────────────────────── The music gets longer or shorter

/**
 * Adds `n` counts just before the count that starts at `atCount`. The set those counts fall in gets longer, and
 * everything that starts at or after `atCount` slides. A set that arrives exactly there still arrives there.
 */
export function insertCounts(show: Show, atCount: number, n: number): Show {
  const total = totalCounts(show.sets)
  const at = clampCount(atCount, total)
  const more = Math.round(n)
  if (more <= 0) return show
  const spans = setSpans(show.sets)
  const index = setIndexAt(spans, at)
  const span = spans[index]!
  const next = mapSet(show, index, (set) => {
    if (at >= span.arrive - EPS) return { ...set, hold: set.hold + more }
    const local = at - span.start
    return withStops({ ...set, counts: set.counts + more }, (c) => (c > local + EPS ? c + more : c))
  })
  return { ...next, music: insertIntoMusic(show.music, at, more, total) }
}

/**
 * Cuts the `n` counts that start at `atCount`. Sets lose the counts that fall inside the cut; a set whose whole move and
 * hold are cut away goes too (see `setsInsideCut`, so the person can be told first).
 */
export function removeCounts(show: Show, atCount: number, n: number): Show {
  const total = totalCounts(show.sets)
  const at = clampCount(atCount, total)
  const less = Math.min(Math.round(n), total - at)
  if (less <= 0) return show
  const plain = usesPlainNumbers(show)
  const spans = setSpans(show.sets)
  const sets: DrillSet[] = []
  show.sets.forEach((set, i) => {
    const { start } = spans[i]!
    const cut = cutLengths(show, i, at, less)
    if (i > 0 && cut.counts + cut.hold === 0) return
    if (cut.counts === set.counts && cut.hold === set.hold) return void sets.push(set)
    // People still have to get there, so when only the hold survives it becomes the move.
    const [counts, hold] = i > 0 && cut.counts === 0 ? [cut.hold, 0] : [cut.counts, cut.hold]
    const local = at - start
    sets.push(withStops({ ...set, counts, hold }, (c) => (c <= local + EPS ? c : c < local + less - EPS ? null : c - less)))
  })
  const next = { ...show, sets, music: cutFromMusic(show.music, at, less, total) }
  return plain && sets.length < show.sets.length ? renumberSets(next) : next
}

/** Sets that would have no counts left after this cut. */
export function setsInsideCut(show: Show, atCount: number, n: number): DrillSet[] {
  const total = totalCounts(show.sets)
  const at = clampCount(atCount, total)
  return show.sets.filter((_, i) => {
    const left = cutLengths(show, i, at, Math.min(Math.round(n), total - at))
    return i > 0 && left.counts + left.hold === 0
  })
}

function cutLengths(show: Show, index: number, at: number, n: number): { counts: number; hold: number } {
  const { start, arrive, end } = setSpans(show.sets)[index]!
  const cut = (c: number): number => (c <= at ? c : Math.max(at, c - n))
  return { counts: cut(arrive) - cut(start), hold: cut(end) - cut(arrive) }
}

// ───────────────────────── One set gets longer or shorter

/** What the music does when a set changes length: stays where it is, or slides along with the later sets. */
export type MusicSlide = 'stays' | 'slides'

/**
 * A recording or a score fixes where bars and letters fall, so sets slide over them. Before there is either, letters were
 * typed against the sets and belong with them.
 */
export const usualSlide = ({ music, sets }: Show): MusicSlide => {
  const total = totalCounts(sets)
  const fixed = !!music.audioId || music.anchors.length > 0 || music.meters.length > 1 || music.tempo.length > 1 || music.marks.some((m) => m.count > total)
  return fixed ? 'stays' : 'slides'
}

/** Changes the counts into a set. Everything after it moves along by the difference. */
export function resizeSet(show: Show, index: number, counts: number, music = usualSlide(show)): Show {
  const set = show.sets[index]
  if (!set || index === 0 || !Number.isFinite(counts)) return show
  const by = Math.max(1, Math.round(counts)) - set.counts
  if (!by) return show
  return slideAfter(updateSet(show, index, { counts: set.counts + by }), show, setSpans(show.sets)[index]!.arrive, by, music)
}

/** Changes how long everyone stands in a set. Everything after it moves along by the difference. */
export function setHold(show: Show, index: number, n: number, music = usualSlide(show)): Show {
  const set = show.sets[index]
  if (!set || !Number.isFinite(n)) return show
  const by = Math.max(0, Math.round(n)) - set.hold
  if (!by) return show
  return slideAfter(updateSet(show, index, { hold: set.hold + by }), show, setSpans(show.sets)[index]!.end, by, music)
}

/** Drags the end of a set by `delta` counts, pushing everything after it. A hold gives way before the move does. */
export function pushEdge(show: Show, index: number, delta: number, music = usualSlide(show)): Show {
  const set = show.sets[index]
  if (!set) return show
  const by = Math.round(delta)
  if (index > 0 && !set.hold) return resizeSet(show, index, set.counts + by, music)
  const held = setHold(show, index, set.hold + by, music)
  const rest = Math.min(0, set.hold + by)
  return rest && index > 0 ? resizeSet(held, index, set.counts + rest, music) : held
}

/** Arrive sooner and hold longer, or the other way round. The set keeps its place in the music. */
export function moveArrival(show: Show, index: number, counts: number): Show {
  const set = show.sets[index]
  if (!set || index === 0) return show
  const length = set.counts + set.hold
  const into = Math.max(1, Math.min(length, Math.round(counts)))
  return into === set.counts ? show : updateSet(show, index, { counts: into, hold: length - into })
}

const slideAfter = (next: Show, before: Show, edge: number, by: number, music: MusicSlide): Show => {
  if (music === 'stays') return next
  const total = totalCounts(before.sets)
  return { ...next, music: by > 0 ? insertIntoMusic(before.music, edge, by, total) : cutFromMusic(before.music, edge + by, -by, total) }
}

/** The same picture again: same length, hold and notes. Everyone is already there, so the move into it is a rest. */
export function duplicateSet(show: Show, index: number): Show {
  const set = show.sets[index]
  if (!set) return show
  return mapSet(addSet(show, index, set.counts || 16), index + 1, (copy) => ({
    ...copy,
    hold: set.hold,
    notes: set.notes.map((note) => ({ ...note, id: newId('note') })),
    ink: set.ink,
  }))
}

/** A subset sits between two numbered sets: 4, 4A, 5. Plain numbering is kept up to date. */
export function setSubset(show: Show, index: number, subset: boolean): Show {
  if (index === 0 || !show.sets[index]) return show
  const plain = usesPlainNumbers(show)
  const next = updateSet(show, index, { subset })
  return plain ? renumberSets(next) : next
}

// ───────────────────────── The clock behind the counts

/** How long, in seconds, the clock takes to step over counts the recording does not have. Too short to hear. */
const BLINK = 0.01
/** How far, in counts, the drill creeps while the recording plays music that was cut. */
const CREEP = 0.01

/**
 * The recording cannot grow: the new counts are not in it. So the sync points after them keep their seconds and take
 * later counts, which keeps every later set on the music it had, and playback steps over the new counts in a blink.
 * Stretching the clock evenly instead would drag every later set off its music, and giving the new counts real time
 * would put everything after them late. When a recording with the new counts arrives, it gets a map of its own.
 *
 * Without a recording the tempo list is the clock, and the new counts simply take their time at the tempo before them.
 */
function insertIntoMusic(music: Music, at: number, n: number, total: number): Music {
  // After the last set there is nothing to keep together, and the music may already run on.
  if (at >= total - EPS) return music
  const later = <T extends { count: number }>(e: T): T => (e.count >= at - EPS ? { ...e, count: e.count + n } : e)
  const tempo = music.tempo.map(later)
  if (tempo[0] && tempo[0].count > 0) tempo.unshift({ count: 0, bpm: tempo[0].bpm })
  return {
    ...music,
    tempo: sameTempoOnce(tempo),
    meters: moveBars(music.meters, at, at, n),
    marks: music.marks.map(later),
    anchors: insertIntoAnchors(music, at, n, total),
  }
}

function insertIntoAnchors(music: Music, at: number, n: number, total: number): Anchor[] {
  const known = clockAnchors(music, total)
  const slide = (a: Anchor): Anchor => (a.count >= at - EPS ? { count: a.count + n, time: a.time } : a)
  // New counts before the first one run up to the music, like a count-off.
  if (!known || at <= EPS) return (known ?? music.anchors).map(slide)
  const time = countToTime(music, at)
  const all = reachPast(music, known, at, at, total)
  return [
    ...all.filter((a) => a.count < at - EPS),
    { count: at, time },
    { count: at + n, time: time + BLINK },
    ...all.filter((a) => a.count > at + EPS && a.time > time + BLINK + EPS).map(slide),
  ]
}

/**
 * The recording still holds what was cut, so everyone waits at the cut while it plays past, and every later set stays on
 * the music it had. Letters and tempo changes inside the cut close up onto the point where the music goes on.
 */
function cutFromMusic(music: Music, at: number, n: number, total: number): Music {
  const from = at + n
  const inside = (count: number): boolean => count >= at - EPS && count < from + EPS
  const later = <T extends { count: number }>(e: T): T => (e.count > from ? { ...e, count: e.count - n } : e)
  const closeUp = <T extends { count: number }>(list: T[]): T[] => {
    const last = list.findLast((e) => inside(e.count))
    return [...list.filter((e) => e.count < at - EPS), ...(last ? [{ ...last, count: at }] : []), ...list.filter((e) => e.count >= from + EPS).map(later)]
  }
  const resumed = music.tempo.findLast((e) => inside(e.count))
  const tempo = closeUp(music.tempo)
  return {
    ...music,
    // A ritardando cut in the middle goes on from the speed it had reached.
    tempo: sameTempoOnce(resumed ? addTempoChange({ ...music, tempo }, at, bpmAt({ ...music, anchors: [] }, from), resumed.ramp).tempo : tempo),
    meters: moveBars(music.meters, at, from, -n),
    marks: closeUp(music.marks),
    anchors: cutFromAnchors(music, at, n, total),
  }
}

function cutFromAnchors(music: Music, at: number, n: number, total: number): Anchor[] {
  const from = at + n
  const known = clockAnchors(music, total)
  if (!known) return music.anchors.map((a) => (a.count > from ? { ...a, count: a.count - n } : a.count > at ? { ...a, count: at } : a))
  const all = reachPast(music, known, at, from, total)
  const [stop, go] = [countToTime(music, at), countToTime(music, from)]
  const after = all.filter((a) => a.count > from + CREEP && a.time > go + EPS).map((a) => ({ count: a.count - n, time: a.time }))
  if (at <= EPS) return [{ count: 0, time: go }, ...after]
  const before = all.filter((a) => a.count < at - EPS)
  // Cutting counts the recording never had leaves nothing to wait for.
  if (go - stop < 3 * BLINK) return [...before, { count: at, time: stop }, ...after]
  return [...before, { count: at, time: stop }, { count: at + CREEP, time: go }, ...after]
}

/** The sync points that set the clock, or null when it runs on the tempo list and there is no recording to stay with. */
function clockAnchors(music: Music, total: number): Anchor[] | null {
  if (music.anchors.length > 1) return music.anchors
  return music.audioId ? bakeClock(music, total).anchors : null
}

/** Makes sure there is a sync point on both sides of a change, so what lies outside keeps its speed. */
function reachPast(music: Music, anchors: Anchor[], at: number, from: number, total: number): Anchor[] {
  const end = Math.max(total, from + 1)
  return [
    ...(anchors[0]!.count < at - EPS || at <= EPS ? [] : [{ count: 0, time: countToTime(music, 0) }]),
    ...anchors,
    ...(anchors.at(-1)!.count > from + CREEP ? [] : [{ count: end, time: countToTime(music, end) }]),
  ]
}

/** Writes the tempo list out as sync points, so one spot can then be moved without losing the tempo around it. */
export function bakeClock(music: Music, total: number): Music {
  if (music.anchors.length > 1) return music
  const end = Math.ceil(Math.max(total, 16, ...music.tempo.map((e) => e.count + 4), ...music.marks.map((m) => m.count)))
  const times = Array.from({ length: end + 1 }, (_, count) => countToTime(music, count))
  return applyBeats({ ...music, anchors: [] }, times, 0, 0.002)
}

/** Fixes one count to a second of the recording. The sync points on either side stay, so only the counts between move. */
export function pinCount(music: Music, count: number, time: number, total: number): Music {
  if (!Number.isFinite(time)) return music
  // The first pin only says where the music starts; the tempo is still the clock.
  if (!music.anchors.length || (music.anchors.length === 1 && Math.abs(music.anchors[0]!.count - count) < EPS)) return { ...music, anchors: [{ count, time }] }
  const { anchors } = bakeClock(music, total)
  const before = anchors.filter((a) => a.count < count - EPS)
  const after = anchors.filter((a) => a.count > count + EPS)
  const low = before.length ? before.at(-1)!.time + 0.02 : -Infinity
  const high = after.length ? after[0]!.time - 0.02 : Infinity
  if (low > high) return music
  return { ...music, anchors: [...before, { count, time: Math.max(low, Math.min(high, time)) }, ...after] }
}

/** Lets one count float again between its neighbours. */
export const unpinCount = (music: Music, count: number): Music => {
  const anchors = music.anchors.filter((a) => Math.abs(a.count - count) > EPS)
  return anchors.length === music.anchors.length ? music : { ...music, anchors }
}

/** Counts before the first full bar, 0 for none. Later barlines move with it, and take the letters and tempos that stand on them. */
export function setPickup(music: Music, counts: number): Music {
  const list = music.meters.length ? [...music.meters].sort((a, b) => a.count - b.count) : [{ count: 0, beats: 4, unit: 4, measure: 1 }]
  const had = list.length > 1 && list[0]!.measure === 0 ? list[1]!.count : 0
  const first = had ? list[1]! : list[0]!
  const n = Math.max(0, Math.min(countsPerMeasure(first) - 1, Math.round(counts)))
  if (n === had) return music
  const rest = list.slice(had ? 2 : 1).map((m) => ({ ...m, count: m.count + n - had }))
  const pickup = n ? [{ ...first, count: 0, measure: 0 }] : []
  const along = <T extends { count: number }>(at: T): T => (at.count >= had && measureAt(music, at.count).isDownbeat ? { ...at, count: at.count + n - had } : at)
  const inOrder = <T extends { count: number }>(at: T[]): T[] => at.filter((a, i) => a.count >= 0 && (i === 0 || a.count > at[i - 1]!.count))
  const [opening, ...tempo] = music.tempo
  return {
    ...music,
    meters: [...pickup, { ...first, count: n, measure: 1 }, ...rest],
    marks: inOrder(music.marks.map(along).sort((a, b) => a.count - b.count)),
    // The tempo a show starts in starts with its first count, pickup or not.
    tempo: opening ? inOrder([opening, ...tempo.map(along)]) : music.tempo,
  }
}
export const pickupOf = (music: Music): number => (music.meters[0]?.measure === 0 ? (music.meters[1]?.count ?? 0) : 0)

/** Whether the counts here are not in the recording, or the recording holds music the drill has cut. */
export const offTheRecording = (bpm: number): 'missing' | 'cut' | null => (bpm > 1500 ? 'missing' : bpm < 6 ? 'cut' : null)

const sameTempoOnce = (tempo: Music['tempo']): Music['tempo'] =>
  tempo.filter((e, i) => i === 0 || e.ramp || tempo[i - 1]!.ramp || Math.abs(tempo[i - 1]!.bpm - e.bpm) > EPS)

/**
 * Bars before `at` stay. Music from `from` on moves by `by`, barlines included, so a bar at the join may be cut short.
 * Printed numbers run on from there; a jump in them (a written-out repeat) is kept.
 */
function moveBars(meters: Meter[], at: number, from: number, by: number): Meter[] {
  const runs = meters.length ? [...meters].sort((a, b) => a.count - b.count) : [{ count: 0, beats: 4, unit: 4, measure: 1 }]
  const barsIn = (m: Pick<Meter, 'count' | 'beats' | 'unit'>, to: number): number => Math.ceil((to - m.count) / countsPerMeasure(m) - EPS)
  const jump = runs.map((r, i) => (i ? r.measure - (runs[i - 1]!.measure + barsIn(runs[i - 1]!, r.count)) : 0))
  const entries: (Omit<Meter, 'measure'> & { jump: number })[] = runs.flatMap((r, i) => (r.count < at - EPS ? [{ ...r, jump: jump[i]! }] : []))
  const g = Math.max(0, runs.findLastIndex((r) => r.count <= from + EPS))
  const going = runs[g]!
  if (!entries.length) entries.push({ ...going, count: 0, jump: 0 })
  const bar = going.count + barsIn(going, from) * countsPerMeasure(going)
  if (bar < (runs[g + 1]?.count ?? Infinity) - EPS) entries.push({ ...going, count: bar + by, jump: Math.abs(bar - going.count) < EPS ? jump[g]! : 0 })
  runs.forEach((r, i) => i > g && entries.push({ ...r, count: r.count + by, jump: jump[i]! }))

  const out: Meter[] = []
  for (const { jump: skip, ...e } of entries) {
    const last = out.at(-1)
    if (!last) out.push({ ...e, measure: runs[0]!.measure })
    else if (e.count > last.count + EPS) {
      const whole = Math.abs((e.count - last.count) / countsPerMeasure(last) - Math.round((e.count - last.count) / countsPerMeasure(last))) < EPS
      if (whole && !skip && last.beats === e.beats && last.unit === e.unit) continue
      out.push({ ...e, measure: last.measure + barsIn(last, e.count) + skip })
    } else out[out.length - 1] = { ...e, measure: last.measure }
  }
  return out
}

// ───────────────────────── Small helpers

const clampCount = (count: number, total: number): number => Math.max(0, Math.min(total, Math.round(count)))

/** Moves the stops people make inside a move. `to` returns null for a stop that was cut out. */
function withStops(set: DrillSet, to: (count: number) => number | null): DrillSet {
  if (!set.moves.some((m) => m.kind === 'waypoints')) return set
  return {
    ...set,
    moves: set.moves.map((m) =>
      m.kind !== 'waypoints'
        ? m
        : {
            ...m,
            stops: Object.fromEntries(
              Object.entries(m.stops).map(([id, list]) => {
                const seen = new Set<number>()
                return [id, list.flatMap((stop) => {
                  const count = to(stop.count)
                  if (count === null || count <= 0 || count >= set.counts || seen.has(count)) return []
                  seen.add(count)
                  return [{ ...stop, count }]
                })]
              }),
            ),
          },
    ),
  }
}
