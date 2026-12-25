/**
 * Opens shows saved in the OpenMarch interchange format (.om), going by its published description
 * (npm: @openmarch/schema, Apache-2.0). Everything here is our own code.
 *
 * The file may come from anywhere, so nothing in it is trusted: every number is checked, sizes are capped, and ids only
 * ever become keys of a Map. What our shows have no place for is listed instead of being dropped silently.
 */
import { Gunzip, strFromU8 } from 'fflate'
import { emptySet, newShow } from '../create'
import { FIELD_PRESETS } from '../field'
import { circleThrough, dist, lerp, makeTrack, rotate, trackAt, type Track } from '../geometry'
import { newId } from '../ids'
import type { DotSymbol, DrillSet, FieldSpec, Move, Music, PerformerId, PropDef, PropPlacement, Pt, Show } from '../types'
import { castOf } from './build'
import { ImportError, tidySet, type ParsedPerson } from './parsed'
import { groupSections } from './sections'

export interface OpenMarchShow {
  show: Show
  /** What the file has that did not come along, in plain words. */
  left: string[]
}

const TICKS = 480
const MOST = { bytes: 100_000_000, people: 1000, pages: 1000, props: 200, beats: 100_000, paths: 500_000, pieces: 20_000, steps: 2000 }

// ───────────────────────── Careful reading

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {})
const own = (v: unknown, key: string): unknown => (Object.hasOwn(obj(v), key) ? obj(v)[key] : undefined)
const list = (v: unknown, key: string): unknown[] => {
  const a = own(v, key)
  return Array.isArray(a) ? a : []
}
const num = (v: unknown, key: string, low = -1e9, high = 1e9): number | null => {
  const n = own(v, key)
  return typeof n === 'number' && Number.isFinite(n) && n >= low && n <= high ? n : null
}
const text = (v: unknown, key: string, most: number): string => {
  const s = own(v, key)
  return typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ').trim().slice(0, most) : ''
}
const id = (v: unknown, key: string): string | null => {
  const s = own(v, key)
  return (typeof s === 'string' && s.length <= 200) || typeof s === 'number' ? String(s) : null
}
const spot = (v: unknown): Pt | null =>
  Array.isArray(v) && v.length >= 2 && [v[0], v[1]].every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= MOST.steps) ? { x: v[0] as number, y: v[1] as number } : null

function unpack(bytes: Uint8Array): string {
  if (bytes.length > MOST.bytes) throw new ImportError('This file is too large to be a show.')
  if (strFromU8(bytes.subarray(0, 15), true) === 'SQLite format 3') {
    throw new ImportError('This is an OpenMarch working file (.dots), which cannot be read here. In OpenMarch, export the show as an .om file and bring that in.')
  }
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return strFromU8(bytes)
  const parts: Uint8Array[] = []
  let size = 0
  const gunzip = new Gunzip((part) => {
    size += part.length
    // A few kilobytes can unpack to gigabytes.
    if (size > MOST.bytes) throw new ImportError('This file is too large to be a show.')
    parts.push(part)
  })
  try {
    for (let at = 0; at < bytes.length; at += 65536) gunzip.push(bytes.subarray(at, at + 65536), at + 65536 >= bytes.length)
  } catch (e) {
    throw e instanceof ImportError ? e : new ImportError('This file is damaged and cannot be opened. Export it again.')
  }
  const whole = new Uint8Array(size)
  let at = 0
  for (const part of parts) {
    whole.set(part, at)
    at += part.length
  }
  return strFromU8(whole)
}

// ───────────────────────── The show

interface Page { id: string; name: string; beat: number; counts: number; subset: boolean }

export function readOpenMarch(bytes: Uint8Array): OpenMarchShow {
  let file: unknown
  try {
    file = JSON.parse(unpack(bytes).replace(/^\uFEFF/, ''))
  } catch (e) {
    throw e instanceof ImportError ? e : new ImportError('This file is damaged or is not an OpenMarch show. Export it again.')
  }
  if (own(file, 'ompbVersion') !== undefined) throw new ImportError('This is an OpenMarch playback copy, made for viewing only. In OpenMarch, export the show as an .om file and bring that in.')
  const people = list(file, 'performers')
  if (!list(file, 'pages').length || !own(file, 'metadata')) throw new ImportError('This is not an OpenMarch show. Look for a file that ends in .om.')
  if (!people.length || !list(file, 'coordinates').length) throw new ImportError('This OpenMarch file has tempo and sets but no performers, so there is no drill to bring in.')
  if (people.length > MOST.people) throw new ImportError(`This has ${people.length} performers. The most that can be brought in is ${MOST.people}.`)

  const left: string[] = []
  const { field, front } = fieldOf(own(own(file, 'metadata'), 'performanceArea'), left)
  const music = musicOf(file)
  const pages = pagesOf(file, music.beats, left)

  // People
  const parsed = new Map<string, ParsedPerson>()
  for (const p of people) {
    const key = id(p, 'id')
    if (key === null || parsed.has(key)) continue
    parsed.set(key, { label: text(p, 'label', 16), name: text(p, 'name', 80), id: key, section: text(p, 'section', 40), dots: [], where: `performer ${parsed.size + 1}` })
  }
  const crowd = [...parsed.values()]
  const { sections, performers, idOf, twins } = castOf(crowd, groupSections(crowd))
  if (twins.length) left.push(`${twins.length} ${twins.length === 1 ? 'label is' : 'labels are'} used by more than one performer. The extra ones were renamed.`)
  for (const p of people) {
    const who = parsed.get(id(p, 'id') ?? '')
    const performer = who && performers.find((q) => q.id === idOf.get(who))
    const notes = text(p, 'notes', 500)
    if (performer && notes) performer.notes = notes
  }
  dress(sections, file)

  // Where they stand
  const pageAt = new Map(pages.map((p, i) => [p.id, i]))
  const { positions, bad } = positionsOf(list(file, 'coordinates'), 'marcherId', [...parsed.keys()], pageAt, pages.length, front)
  if (bad) left.push(`${bad} ${bad === 1 ? 'position was' : 'positions were'} damaged and skipped. Those performers hold the spot before.`)
  const personId = new Map([...parsed].map(([key, p]) => [key, idOf.get(p)!]))

  const sets = pages.map((page, i): DrillSet => ({
    ...emptySet(page.name || String(i + 1), i ? page.counts : 0),
    hold: i ? 0 : Math.max(0, (pages[1]?.beat ?? 1) - 1),
    subset: i > 0 && page.subset,
    positions: Object.fromEntries([...personId].map(([key, pid]) => [pid, positions.get(key)![i]!])),
  }))

  const paths = pathsOf(list(file, 'exactPaths'), new Set(parsed.keys()), front)
  if (paths.bad) left.push(`${paths.bad} walking ${paths.bad === 1 ? 'path was' : 'paths were'} damaged. Those performers walk straight there.`)
  pages.forEach((page, i) => {
    if (i) sets[i]!.moves = movesInto(page, sets[i - 1]!, sets[i]!, paths.byPerson, personId)
  })
  facingsOf(list(file, 'facing'), pages, sets, personId, left)
  const props = propsOf(own(file, 'props'), pages, pageAt, sets, front, left)

  if (list(file, 'visible').some((v) => parsed.has(id(v, 'marcherId') ?? ''))) left.push('Some performers are hidden for part of the show. They are shown all the time here.')
  if (num(own(file, 'metadata'), 'audioOffsetSeconds')) left.push('OpenMarch files do not hold the recording. Add your audio file again under Music.')

  const info = own(own(file, 'metadata'), 'info')
  const base = newShow({ title: text(info, 'title', 120) || 'Imported show', ensemble: text(info, 'school', 120), field, sections })
  return {
    show: {
      ...base,
      designer: text(info, 'author', 120) || base.designer,
      season: text(info, 'year', 40) || base.season,
      performers, props,
      sets: joinHolds(sets),
      music: { ...base.music, tempo: music.tempo, meters: music.meters, marks: music.marks },
    },
    left,
  }
}

/** The format has no holds, so a writer adds a page where nobody moves. When it is named after the set before, it is that set's hold. */
function joinHolds(sets: DrillSet[]): DrillSet[] {
  const out: DrillSet[] = []
  for (const set of sets) {
    const last = out.at(-1)
    const still = last && set.name === `${last.name} hold` && !set.moves.length
      && Object.keys(set.positions).every((k) => dist(set.positions[k]!, last.positions[k]!) < 1e-6 && (set.facings[k] ?? 0) === (last.facings[k] ?? 0))
      && Object.keys(set.props).every((k) => JSON.stringify(set.props[k]) === JSON.stringify(last.props[k]))
    if (still) out[out.length - 1] = { ...last, hold: last.hold + set.counts }
    else out.push(set)
  }
  return out
}

// ───────────────────────── Field

function fieldOf(area: unknown, left: string[]): { field: FieldSpec; front: number } {
  const checkpoints = (key: string, value: string): { name: string; short: string; at: number }[] =>
    list(area, key).slice(0, 500).flatMap((c) => {
      const at = num(c, value, -MOST.steps, MOST.steps)
      return at === null ? [] : [{ name: text(c, 'name', 40), short: text(c, 'terseName', 12), at }]
    })
  const xs = checkpoints('xCheckpoints', 'stepsFromCenter')
  const ys = checkpoints('yCheckpoints', 'stepsFromYOrigin')
  if (xs.length < 2 || ys.length < 2) {
    left.push('The file does not describe its field, so a high school field was used.')
    return { field: FIELD_PRESETS.highSchool, front: 0 }
  }
  const front = Math.min(...ys.map((c) => c.at))
  const depth = Math.max(...ys.map((c) => c.at)) - front
  // End zone marks lie beyond the goal lines.
  const lines = xs.filter((c) => !/end ?zone|end line/i.test(c.name))
  const width = Math.max(...lines.map((c) => c.at)) - Math.min(...lines.map((c) => c.at))
  const hashes = ys.filter((c) => /hash/i.test(c.name) && !/grid|number/i.test(c.name)).map((c) => ({ name: c.name.toLowerCase(), short: c.short, y: c.at - front })).sort((a, b) => a.y - b.y)

  const presets = Object.values(FIELD_PRESETS).map((field) => {
    const same = field.hashes.length === hashes.length || !hashes.length
    // Back lines are rounded in different ways; hashes and yard lines are what people count from.
    const off = [field.width - width, (field.depth - depth) / 2, ...(same ? hashes.map((h, i) => field.hashes[i]!.y - h.y) : [99])].map(Math.abs)
    return { field, worst: Math.max(...off), total: off.reduce((a, b) => a + b, 0) }
  })
  const best = presets.filter((p) => p.worst < 0.75).sort((a, b) => a.total - b.total)[0]
  if (best) return { field: best.field, front }
  if (width < 8 || depth < 8 || width > 400 || depth > 400) {
    left.push('The size of the field does not make sense, so a high school field was used.')
    return { field: FIELD_PRESETS.highSchool, front }
  }
  const football = hashes.length > 0 || lines.some((c) => /yard/i.test(c.name))
  return { field: { ...(football ? FIELD_PRESETS.highSchool : FIELD_PRESETS.floor), preset: 'custom', name: 'OpenMarch field', width, depth, hashes }, front }
}

// ───────────────────────── Music and sets

function musicOf(file: unknown): Pick<Music, 'tempo' | 'meters' | 'marks'> & { beats: (from: number, seconds: number) => number } {
  const tempo: Music['tempo'] = []
  let beat = 0
  list(file, 'tempoSections').forEach((s, i) => {
    const bpm = num(s, 'tempo', 0, 1000)
    const beats = num(s, 'numberOfBeats', 0, MOST.beats)
    // Older files start with one beat of tempo 0 that stands for the opening picture.
    if (bpm === null || beats === null || beat > MOST.beats || (i === 0 && bpm === 0)) return
    if (bpm >= 10 && beats > 0 && tempo.at(-1)?.bpm !== bpm) tempo.push({ count: beat, bpm })
    beat += Math.round(beats)
  })
  if (!tempo.length || tempo[0]!.count > 0) tempo.unshift({ count: 0, bpm: tempo[0]?.bpm ?? 120 })

  const measures = list(file, 'measures').slice(0, MOST.beats).flatMap((m) => {
    const start = num(m, 'startBeatIndex', 0, MOST.beats)
    return start === null ? [] : [{ count: Math.max(0, Math.round(start) - 1), number: Number(text(m, 'name', 60).match(/(\d{1,5})\D*$/)?.[1] ?? NaN), mark: text(m, 'rehearsalMark', 12) }]
  }).sort((a, b) => a.count - b.count)
  const meters: Music['meters'] = []
  let expected = 1
  measures.forEach((m, i) => {
    const measure = Number.isNaN(m.number) ? expected : m.number
    const next = measures[i + 1]
    const beats = next ? next.count - m.count : meters.at(-1)?.beats ?? 4
    if (beats < 1) return
    // Counts before the first barline are a pickup.
    if (!meters.length && m.count > 0) meters.push({ count: 0, beats: Math.min(m.count, 32), unit: 4, measure: Math.max(0, measure - 1) })
    if (meters.at(-1)?.beats !== beats || measure !== expected || meters.length === 0) meters.push({ count: m.count, beats: Math.min(beats, 32), unit: 4, measure })
    expected = measure + 1
  })
  return {
    tempo,
    meters: meters.length ? meters : [{ count: 0, beats: 4, unit: 4, measure: 1 }],
    marks: measures.filter((m) => m.mark).map((m) => ({ count: m.count, label: m.mark })),
    beats: (from, seconds) => {
      let left = seconds
      let n = 0
      while (n < 10_000) {
        const bpm = tempo.findLast((t) => t.count <= from + n)!.bpm
        left -= 60 / bpm
        if (left < -0.5 * (60 / bpm)) break
        n++
      }
      return n
    },
  }
}

function pagesOf(file: unknown, beatsIn: (from: number, seconds: number) => number, left: string[]): Page[] {
  const all = list(file, 'pages')
  if (all.length > MOST.pages) throw new ImportError(`This has ${all.length} sets. The most that can be brought in is ${MOST.pages}.`)
  const seen = new Set<string>()
  const pages = all.flatMap((p) => {
    const key = id(p, 'id')
    const beat = num(p, 'startBeatIndex', 0, MOST.beats)
    if (key === null || beat === null || seen.has(key)) return []
    seen.add(key)
    return [{ id: key, name: tidySet(text(p, 'name', 24)) || text(p, 'name', 24), beat: Math.round(beat), counts: 0, given: num(p, 'counts', 0, MOST.beats), seconds: num(p, 'duration', 0, 36000) ?? 0, subset: own(p, 'isSubset') === true }]
  }).sort((a, b) => a.beat - b.beat)
  if (!pages.length) throw new ImportError('None of the sets in this file could be read.')
  const out: Page[] = []
  const empty: string[] = []
  pages.forEach((p, i) => {
    const next = pages[i + 1]
    // The last page has no page after it to say when its move ends.
    const counts = next ? next.beat - p.beat : p.given || beatsIn(Math.max(0, p.beat - 1), p.seconds) || 8
    if (i && counts < 1) empty.push(p.name)
    else out.push({ id: p.id, name: p.name, beat: p.beat, counts, subset: p.subset })
  })
  if (empty.length) left.push(`${empty.length === 1 ? `Set ${empty[0]} has` : `Sets ${empty.slice(0, 5).join(', ')} have`} no counts and ${empty.length === 1 ? 'was' : 'were'} left out.`)
  return out
}

/** Every spot on every page. A missing one keeps the page before; missing from the start takes the first there is. */
function positionsOf(coordinates: unknown[], key: string, ids: string[], pageAt: Map<string, number>, pages: number, front: number): { positions: Map<string, Pt[]>; bad: number } {
  const found = new Map<string, (Pt | undefined)[]>(ids.map((k) => [k, Array<Pt | undefined>(pages).fill(undefined)]))
  let bad = 0
  for (const c of coordinates) {
    const row = found.get(id(c, key) ?? '')
    const page = pageAt.get(id(c, 'pageId') ?? '')
    if (!row || page === undefined) continue
    const x = num(c, 'xSteps', -MOST.steps, MOST.steps)
    const y = num(c, 'ySteps', -MOST.steps, MOST.steps)
    if (x === null || y === null) bad++
    else row[page] = { x, y: y - front }
  }
  const positions = new Map<string, Pt[]>()
  for (const [k, row] of found) {
    let last = row.find((p) => p) ?? { x: 0, y: 0 }
    positions.set(k, row.map((p) => (last = p ?? last)))
  }
  return { positions, bad }
}

// ───────────────────────── Paths

interface Piece { track: Track; from: Pt; to: Pt; arc: number | null }
interface Path { start: number; end: number; pieces: Piece[]; keys: { tick: number; u: number }[] }

function pathsOf(entries: unknown[], known: Set<string>, front: number): { byPerson: Map<string, Path[]>; bad: number } {
  const byPerson = new Map<string, Path[]>()
  let bad = 0
  for (const e of entries.slice(0, MOST.paths)) {
    const who = id(e, 'marcherId') ?? ''
    if (!known.has(who)) continue
    const path = pathOf(e, front)
    if (!path) {
      bad++
      continue
    }
    const mine = byPerson.get(who)
    if (mine) mine.push(path)
    else byPerson.set(who, [path])
  }
  for (const mine of byPerson.values()) mine.sort((a, b) => a.start - b.start)
  return { byPerson, bad }
}

function pathOf(entry: unknown, front: number): Path | null {
  const start = num(entry, 'startTick', 0, MOST.beats * TICKS)
  const path = own(entry, 'path')
  const first = spot(own(path, 'from'))
  if (start === null || !first) return null
  const at = (p: Pt): Pt => ({ x: p.x, y: p.y - front })
  let from = at(first)
  const pieces: Piece[] = []
  const add = (to: Pt, points: Pt[], arc: number | null = null): void => {
    pieces.push({ track: makeTrack(points), from, to, arc })
    from = to
  }
  for (const shape of list(path, 'shapes')) {
    if (pieces.length > MOST.pieces) return null
    const kind = own(shape, 'kind')
    if (kind === 'points') {
      for (const raw of list(shape, 'points').slice(0, MOST.pieces)) {
        const p = spot(raw)
        if (!p) return null
        add(at(p), [from, at(p)])
      }
      continue
    }
    const raw = spot(own(shape, 'to'))
    if (!raw) return null
    const to = at(raw)
    if (kind === 'arc') {
      const bend = num(shape, 'bend', -0.5, 0.5)
      if (!bend || dist(from, to) < 1e-6) return null
      add(to, arcPoints(from, to, bend), bend)
    } else if (kind === 'cubic') {
      const [a, b] = [spot(own(shape, 'c1')), spot(own(shape, 'c2'))]
      if (!a || !b) return null
      const [c1, c2, p] = [at(a), at(b), from]
      add(to, Array.from({ length: 49 }, (_, i) => {
        const u = i / 48
        return lerp(lerp(lerp(p, c1, u), lerp(c1, c2, u), u), lerp(lerp(c1, c2, u), lerp(c2, to, u), u), u)
      }))
    } else return null
  }
  const keys: Path['keys'] = []
  for (const k of list(path, 'keys')) {
    const tick = num(k, 'tick', 0, MOST.beats * TICKS)
    const u = num(k, 'u', 0, pieces.length)
    const last = keys.at(-1)
    if (tick === null || u === null || (last && (tick <= last.tick || u < last.u))) return null
    keys.push({ tick, u })
  }
  if (!pieces.length || keys.length < 2 || keys[0]!.tick !== 0) return null
  return { start, end: start + keys.at(-1)!.tick, pieces, keys }
}

function arcPoints(from: Pt, to: Pt, bend: number): Pt[] {
  const middle = { x: (from.x + to.x) / 2 - bend * (to.y - from.y), y: (from.y + to.y) / 2 + bend * (to.x - from.x) }
  const c = circleThrough(from, middle, to)
  if (!c) return [from, to]
  // A bend of 1/2 is half a circle, turning the other way from the side it bows to.
  const turn = (4 * Math.atan(2 * bend) * 180) / Math.PI
  return Array.from({ length: 49 }, (_, i) => (i === 48 ? to : rotate(from, c.center, (turn * i) / 48)))
}

function along(path: Path, tick: number): Pt {
  const t = Math.min(path.keys.at(-1)!.tick, Math.max(0, tick - path.start))
  const k = Math.max(1, path.keys.findIndex((key) => key.tick >= t))
  const [a, b] = [path.keys[k - 1]!, path.keys[k]!]
  const u = a.u + ((b.u - a.u) * (t - a.tick)) / (b.tick - a.tick)
  const piece = Math.min(path.pieces.length - 1, Math.floor(u))
  const { track } = path.pieces[piece]!
  return trackAt(track, (u - piece) * track.total)
}

const tidyCount = (n: number): number => Math.round(n * 100) / 100

/** The walks into one set. A plain curve or a turn about a point stays one; anything else becomes stops on the counts. */
function movesInto(page: Page, before: DrillSet, set: DrillSet, paths: Map<string, Path[]>, personId: Map<string, PerformerId>): Move[] {
  const from = page.beat * TICKS
  const until = from + page.counts * TICKS
  const moves = new Map<string, Move>()
  const join = (key: string, id: PerformerId, make: () => Move): Move => {
    const move = moves.get(key) ?? make()
    move.performerIds.push(id)
    moves.set(key, move)
    return move
  }
  for (const [key, mine] of paths) {
    const id = personId.get(key)!
    const here = mine.filter((p) => p.start < until - 1 && p.end > from + 1)
    if (!here.length) continue
    const [a, b] = [before.positions[id]!, set.positions[id]!]
    const [only] = here
    const delay = tidyCount(Math.max(0, only!.start - from) / TICKS)
    const early = tidyCount(Math.max(0, until - only!.end) / TICKS)
    const timing = { ...(delay && { delay }), ...(early && { early }) }
    const one = here.length === 1 && only!.pieces.length === 1 && only!.keys.length === 2 && only!.start >= from - 1 && only!.end <= until + 1 && dist(only!.pieces[0]!.from, a) < 0.05 && dist(only!.pieces[0]!.to, b) < 0.05 ? only!.pieces[0]! : null
    if (one && one.track.total - dist(a, b) < 1e-3) {
      if (delay || early) join(`straight ${delay} ${early}`, id, () => ({ id: newId('mv'), kind: 'straight', performerIds: [], ...timing }))
      continue
    }
    if (one?.arc) {
      const bend = one.arc * dist(a, b)
      if (looksLikeCurve(one, bend)) {
        const round = Math.round(bend * 100) / 100
        join(`curve ${round} ${delay} ${early}`, id, () => ({ id: newId('mv'), kind: 'curve', performerIds: [], bend: round, ...timing }))
      } else {
        const center = circleThrough(a, trackAt(one.track, one.track.total / 2), b)!.center
        const degrees = (4 * Math.atan(2 * one.arc) * 180) / Math.PI
        const pivot = { x: Math.round(center.x * 100) / 100 + 0, y: Math.round(center.y * 100) / 100 + 0 }
        join(`gate ${pivot.x} ${pivot.y} ${degrees.toFixed(1)} ${delay} ${early}`, id, () => ({ id: newId('mv'), kind: 'gate', performerIds: [], pivot, degrees: Math.round(degrees * 100) / 100, ...timing }))
      }
      continue
    }
    const where = (count: number): Pt => {
      const tick = from + count * TICKS
      // On counts without a path the performer stands still where the last one ended.
      const path = here.findLast((p) => p.start <= tick) ?? here[0]!
      return along(path, tick)
    }
    const stops = simplify([{ count: 0, at: a }, ...Array.from({ length: page.counts - 1 }, (_, i) => ({ count: i + 1, at: where(i + 1) })), { count: page.counts, at: b }])
    if (!stops.length) continue
    const move = join('stops', id, () => ({ id: newId('mv'), kind: 'waypoints', performerIds: [], stops: {} }))
    if (move.kind === 'waypoints') move.stops[id] = stops
  }
  return [...moves.values()]
}

/** Our curve is a parabola. For a gentle arc nobody could tell them apart. */
function looksLikeCurve({ track, from, to }: Piece, bend: number): boolean {
  const d = dist(from, to)
  const normal = { x: -(to.y - from.y) / d, y: (to.x - from.x) / d }
  const control = { x: (from.x + to.x) / 2 + normal.x * 2 * bend, y: (from.y + to.y) / 2 + normal.y * 2 * bend }
  const curve = makeTrack(Array.from({ length: 33 }, (_, i) => lerp(lerp(from, control, i / 32), lerp(control, to, i / 32), i / 32)))
  return Array.from({ length: 15 }, (_, i) => (i + 1) / 16).every((u) => dist(trackAt(curve, u * curve.total), trackAt(track, u * track.total)) < 0.1)
}

type Stop = { count: number; at: Pt }
/** Leaves out the counts where the walk just carries on. */
function simplify(all: Stop[]): Stop[] {
  const keep = new Set([0, all.length - 1])
  const work: [number, number][] = [[0, all.length - 1]]
  while (work.length) {
    const [i, j] = work.pop()!
    const [a, b] = [all[i]!, all[j]!]
    let worst = 0.02
    let at = -1
    for (let k = i + 1; k < j; k++) {
      const off = dist(all[k]!.at, lerp(a.at, b.at, (all[k]!.count - a.count) / (b.count - a.count)))
      if (off > worst) [worst, at] = [off, k]
    }
    if (at < 0) continue
    keep.add(at)
    work.push([i, at], [at, j])
  }
  return all.filter((_, k) => keep.has(k) && k > 0 && k < all.length - 1).map((s) => ({ count: s.count, at: { x: Math.round(s.at.x * 1e4) / 1e4, y: Math.round(s.at.y * 1e4) / 1e4 } }))
}

// ───────────────────────── Turning, props, looks

interface Turn { tick: number; ease: number; degrees: number }
const turnsOf = (v: unknown, key: string): Turn[] =>
  list(v, key).slice(0, 20_000).flatMap((k) => {
    const tick = num(k, 'tick', 0, MOST.beats * TICKS)
    const degrees = num(k, 'degrees', -1e6, 1e6)
    return tick === null || degrees === null ? [] : [{ tick, degrees, ease: num(k, 'easeTicks', 0, MOST.beats * TICKS) ?? 0 }]
  }).sort((a, b) => a.tick - b.tick)

function turnedAt(turns: Turn[], tick: number): number {
  const next = turns.findIndex((t) => t.tick > tick)
  const last = turns.at(next < 0 ? -1 : next - 1)
  const from = next === 0 || !last ? 0 : last.degrees
  const to = next < 0 ? undefined : turns[next]
  if (!to || !to.ease || tick <= to.tick - to.ease) return from
  return from + (to.degrees - from) * ((tick - (to.tick - to.ease)) / to.ease)
}
/** Where each page's walk ends. The opening picture has no walk. */
const arrivalOf = (page: Page, i: number): number => (i ? (page.beat + page.counts) * TICKS : TICKS)

function facingsOf(entries: unknown[], pages: Page[], sets: DrillSet[], personId: Map<string, PerformerId>, left: string[]): void {
  let between = 0
  const arrivals = new Set(pages.map(arrivalOf))
  for (const e of entries.slice(0, MOST.people * 2)) {
    const id = personId.get(own(e, 'marcherId') === undefined ? '' : String(own(e, 'marcherId')))
    if (!id) continue
    const turns = turnsOf(e, 'keys')
    if (turns.some((t) => t.tick > 0 && !arrivals.has(t.tick))) between++
    pages.forEach((page, i) => {
      const degrees = ((Math.round(turnedAt(turns, arrivalOf(page, i)) * 10) / 10) % 360 + 360) % 360
      if (degrees) sets[i]!.facings[id] = degrees
    })
  }
  if (between) left.push(`${between} ${between === 1 ? 'performer turns' : 'performers turn'} in the middle of a move. Here they turn as they arrive in the set.`)
}

function propsOf(source: unknown, pages: Page[], pageAt: Map<string, number>, sets: DrillSet[], front: number, left: string[]): PropDef[] {
  const items = list(source, 'items').slice(0, MOST.props)
  const ids = items.flatMap((p) => id(p, 'id') ?? [])
  const { positions } = positionsOf(list(source, 'coordinates'), 'propId', ids, pageAt, pages.length, front)
  const props: PropDef[] = []
  const seen = new Set<string>()
  let grows = 0
  let shaped = 0
  for (const item of items) {
    const key = id(item, 'id')
    const sizes = list(item, 'size')
    const width = num(sizes[0], 'widthSteps', 0.05, 400)
    const depth = num(sizes[0], 'depthSteps', 0.05, 400)
    if (key === null || seen.has(key) || width === null || depth === null) continue
    seen.add(key)
    if (sizes.length > 1) grows++
    const outline = list(list(item, 'rings')[0], 'points').slice(0, 5000).flatMap((p) => spot(p) ?? [])
    const round = outline.length >= 8 && outline.every((p) => Math.abs(Math.hypot(p.x, p.y) - 0.5) < 0.03)
    const square = outline.length === 4 && outline.every((p) => Math.abs(Math.abs(p.x) - 0.5) < 0.02 && Math.abs(Math.abs(p.y) - 0.5) < 0.02)
    if (!round && !square) shaped++
    const pid = newId('prop')
    props.push({ id: pid, name: text(item, 'label', 60) || `Prop ${props.length + 1}`, shape: round ? 'ellipse' : 'rect', width, depth, height: 2, color: hexOf(text(item, 'fillRgba', 60)) ?? '#808080', walkable: true })
    const turns = turnsOf(item, 'facing')
    const shown = list(item, 'visible').flatMap((v) => {
      const tick = num(v, 'tick', 0, MOST.beats * TICKS)
      return tick === null ? [] : [{ tick, on: own(v, 'visible') !== false }]
    }).sort((a, b) => a.tick - b.tick)
    pages.forEach((page, i) => {
      const at = positions.get(key)![i]!
      const tick = arrivalOf(page, i)
      const hidden = shown.findLast((v) => v.tick < tick)?.on === false
      // Their turns run the other way from ours.
      const rotation = -Math.round(turnedAt(turns, tick) * 10) / 10 || 0
      const placed: PropPlacement = { x: at.x, y: at.y, rotation, ...(hidden && { hidden }) }
      sets[i]!.props[pid] = placed
    })
  }
  if (grows) left.push(`${grows} ${grows === 1 ? 'prop changes' : 'props change'} size during the show. ${grows === 1 ? 'It keeps its' : 'They keep their'} first size here.`)
  if (shaped) left.push(`${shaped} ${shaped === 1 ? 'prop has' : 'props have'} an unusual outline and became ${shaped === 1 ? 'a rectangle' : 'rectangles'} of the same size.`)
  if (props.length) left.push('Prop heights are not in the file. They are set to 2 steps; change them under Props.')
  return props
}

/** "rgba(40, 90, 160, 0.6)" → "#285aa0" */
function hexOf(rgba: string): string | null {
  const m = rgba.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\b/i)
  return m ? `#${m.slice(1, 4).map((n) => Math.min(255, Number(n)).toString(16).padStart(2, '0')).join('')}` : null
}

const SYMBOLS = new Map<unknown, DotSymbol>([['circle', 'circle'], ['square', 'square'], ['triangle', 'triangle'], ['cross', 'cross'], ['x', 'cross']])

/** Section colours and shapes, where the file gives them. */
function dress(sections: Show['sections'], file: unknown): void {
  for (const look of list(own(file, 'performerAppearance'), 'sections').slice(0, 200)) {
    const section = sections.find((s) => s.name === text(look, 'section', 40))
    if (!section) continue
    section.color = hexOf(text(look, 'fillRgba', 60)) ?? section.color
    section.symbol = SYMBOLS.get(own(look, 'shape')) ?? section.symbol
  }
}
