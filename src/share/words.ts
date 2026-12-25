/**
 * What a dot sheet says, worked out once. Cards, charts, the count sheet, the CSV and the phone dot book all read
 * from here, so no two pieces of paper can disagree with each other or with the screen.
 */
import { coordinateOf, formatSteps, type Coordinate, type Rounding } from '@core/coords'
import { compileShow, type Compiled } from '@core/motion'
import { bpmAt, countToTime, measureAt } from '@core/music'
import { labelOf } from '@core/ops'
import type { FieldSpec, Performer, PerformerId, Revision, Section, Show } from '@core/types'

// ───────────────────────── Phrases

/** How much room there is for a coordinate. */
export type Wording = 'full' | 'medium' | 'short'

export function sideWords(c: Coordinate, field: FieldSpec, wording: Wording): string {
  const floor = field.kind === 'floor'
  const line = floor ? (c.line === '0' ? 'centre line' : `${c.line}-step line`) : c.line
  const side = c.side ? (wording === 'full' ? `Side ${c.side}: ` : `S${c.side}: `) : ''
  if (c.xDir === 'on') return side ? `${side}on ${line}` : `On ${line}`
  const dir = wording === 'short' ? (c.xDir === 'inside' ? 'in' : 'out') : c.xDir
  return `${side}${formatSteps(c.xSteps)} ${dir} ${line}`
}

export function depthWords(c: Coordinate, wording: Wording): string {
  // "FH HS" says which rulebook the hash comes from. On one band's own sheet that is noise.
  const ref = wording === 'full' ? c.ref : c.refShort.split(' ')[0]!
  if (c.yDir === 'on') return `On ${ref}`
  const dir = c.yDir === 'behind' ? 'behind' : wording === 'short' ? 'front of' : 'in front of'
  return `${formatSteps(c.ySteps)} ${dir} ${ref}`
}

/** "8 to 5", "6.4 to 5". Past 32 to 5 a number says nothing useful. */
export function stepWords(stepsToFive: number, short = false): string {
  if (!Number.isFinite(stepsToFive)) return 'Hold'
  if (stepsToFive > 32) return 'Tiny'
  return `${Math.round(stepsToFive * 10) / 10}${short ? ':5' : ' to 5'}`
}

const CORNERS: Record<number, string> = {
  0: 'front', 45: 'the front corner on side 2', 90: 'side 2', 135: 'the back corner on side 2',
  180: 'the back', 225: 'the back corner on side 1', 270: 'side 1', 315: 'the front corner on side 1',
}
export function faceWords(degrees: number): string {
  const d = ((Math.round(degrees) % 360) + 360) % 360
  if (CORNERS[d]) return `Face ${CORNERS[d]}`
  return d < 180 ? `Face ${d}° from front toward side 2` : `Face ${360 - d}° from front toward side 1`
}

const counts = (n: number): string => `${formatSteps(Math.round(n * 100) / 100)} ${n === 1 ? 'count' : 'counts'}`

export function longDate(date: Date): string {
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

/** 74.6 → "1:15" */
export const clock = (seconds: number): string => {
  const s = Math.max(0, Math.round(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

// ───────────────────────── Sets

export interface SetFacts {
  index: number
  id: string
  name: string
  subset: boolean
  counts: number
  hold: number
  /** Counts from the top of the show: when the move starts, when it lands, when the hold is over. */
  start: number
  arrive: number
  end: number
  firstBar: number | null
  lastBar: number | null
  /** "12–15"; with counts when it starts or stops inside a bar: "12:3–15:2". */
  bars: string
  /** Rehearsal letters that fall in this set. */
  marks: string[]
  bpm: number
  /** Where in the recording this set begins, in seconds. */
  time: number
}

export function setFacts(show: Show, compiled: Compiled = compileShow(show)): SetFacts[] {
  return show.sets.map((set, index): SetFacts => {
    const span = compiled.spans[index]!
    const moves = span.end > span.start
    const from = measureAt(show.music, span.start)
    const to = measureAt(show.music, Math.max(span.start, span.end - 1))
    const whole = from.beat === 1 && to.beat === to.beatsInMeasure
    const at = (m: typeof from): string => (whole ? String(m.measure) : `${m.measure}:${m.beat}`)
    return {
      index,
      id: set.id,
      name: set.name,
      subset: !!set.subset,
      counts: set.counts,
      hold: set.hold,
      ...span,
      firstBar: moves ? from.measure : null,
      lastBar: moves ? to.measure : null,
      bars: !moves ? '' : at(from) === at(to) ? at(from) : `${at(from)}–${at(to)}`,
      marks: show.music.marks
        .filter((m) => (moves ? m.count >= span.start - 1e-6 && m.count < span.end - 1e-6 : Math.abs(m.count - span.start) < 1e-6 && index === show.sets.length - 1))
        .map((m) => m.label),
      bpm: bpmAt(show.music, span.start),
      time: countToTime(show.music, span.start),
    }
  })
}

// ───────────────────────── Who a note is for

const FAMILY_NAMES: Record<Section['family'], string[]> = {
  woodwind: ['woodwind', 'woodwinds', 'winds', 'wind', 'hornline', 'horns', 'band'],
  brass: ['brass', 'winds', 'wind', 'hornline', 'horns', 'band'],
  percussion: ['percussion', 'drums', 'drumline', 'battery', 'band'],
  guard: ['guard', 'color guard', 'colour guard', 'colorguard'],
  lead: ['lead', 'drum major', 'drum majors', 'leaders', 'band'],
  other: ['other'],
}
const EVERYONE = new Set(['', 'all', 'everyone', 'everybody', 'full band', 'ensemble'])

/** Notes carry an audience such as "Everyone", "Brass", "Trumpet" or one label. Matching is forgiving about wording. */
export function isFor(audience: string, performer: Performer, section: Section | undefined, label: string): boolean {
  const a = audience.trim().toLowerCase()
  if (EVERYONE.has(a) || a === performer.id.toLowerCase() || a === label.toLowerCase()) return true
  if (!section) return false
  const names = [section.id, section.name, `${section.name}s`, section.code, section.family, ...FAMILY_NAMES[section.family]]
  return names.some((n) => n.toLowerCase() === a)
}

export const audienceName = (audience: string, show: Show): string => {
  const a = audience.trim()
  if (EVERYONE.has(a.toLowerCase())) return 'Everyone'
  return show.sections.find((s) => s.id === a)?.name ?? a.charAt(0).toUpperCase() + a.slice(1)
}

// ───────────────────────── One performer's dots

export interface Dot {
  set: SetFacts
  spot: Coordinate
  /** Step size of the walk into this set; Infinity when standing still. */
  step: number
  /** Where they are partway in, on a whole count, when they move. */
  mid: { count: number; spot: Coordinate } | null
  /** Things the numbers alone would hide: waits, curves, a leader to follow, spots to hit. */
  how: string[]
  /** Only when it changes. */
  facing: string | null
  notes: string[]
}

export interface Person {
  id: PerformerId
  label: string
  /** Empty when nobody has been written in yet. */
  name: string
  vacant: boolean
  section: Section | undefined
  sectionName: string
  notes: string
}

export interface Sheet {
  show: Show
  rounding: Rounding
  compiled: Compiled
  sets: SetFacts[]
  people: Person[]
  dots: (performer: PerformerId) => Dot[]
}

export function makeSheet(show: Show, rounding: Rounding): Sheet {
  const compiled = compileShow(show)
  const sets = setFacts(show, compiled)
  const sections = new Map(show.sections.map((s) => [s.id, s]))
  const performers = new Map(show.performers.map((p) => [p.id, p]))
  const labels = new Map(show.performers.map((p) => [p.id, labelOf(show, p)]))
  const made = new Map<PerformerId, Dot[]>()

  const dots = (id: PerformerId): Dot[] => {
    const hit = made.get(id)
    if (hit) return hit
    const k = compiled.indexOf.get(id)
    const performer = performers.get(id)
    if (k === undefined || !performer) return []
    const section = sections.get(performer.sectionId)
    const label = labels.get(id)!
    const list = show.sets.map((set, i): Dot => {
      const travel = compiled.travels(i)[k]!
      const facts = sets[i]!
      const moving = i > 0 && travel.length > 0.05
      const midCount = Math.round(set.counts / 2)
      const facing = set.facings[id] ?? 0
      const before = i ? (show.sets[i - 1]!.facings[id] ?? 0) : 0
      return {
        set: facts,
        spot: coordinateOf(set.positions[id]!, show.field, rounding),
        step: moving && travel.pace > 0 ? 8 / travel.pace : Infinity,
        mid: moving && set.counts > 1 ? { count: midCount, spot: coordinateOf(travel.at(midCount), show.field, rounding) } : null,
        how: moving ? howWords(show, i, id, travel, labels, rounding) : [],
        facing: facing !== before ? faceWords(facing) : null,
        notes: set.notes.filter((n) => n.text.trim() && isFor(n.audience, performer, section, label)).map((n) => n.text.trim()),
      }
    })
    made.set(id, list)
    return list
  }

  const people = show.performers.map((p): Person => {
    const section = sections.get(p.sectionId)
    return { id: p.id, label: labels.get(p.id)!, name: p.name?.trim() ?? '', vacant: !!p.vacant, section, sectionName: section?.name ?? '', notes: p.notes?.trim() ?? '' }
  })
  return { show, rounding, compiled, sets, people, dots }
}

function howWords(show: Show, index: number, id: PerformerId, travel: { leave: number; arrive: number }, labels: Map<PerformerId, string>, rounding: Rounding): string[] {
  const set = show.sets[index]!
  const out: string[] = []
  const move = set.moves.findLast((m) => m.performerIds.includes(id))
  if (travel.leave > 0) out.push(`Wait ${counts(travel.leave)}, then go`)
  if (travel.arrive < set.counts) out.push(`Arrive on count ${formatSteps(Math.round(travel.arrive * 100) / 100)}`)
  if (move?.kind === 'follow') {
    const order = move.performerIds.indexOf(id)
    const ahead = move.performerIds[order - 1]
    out.push(ahead ? `Follow ${labels.get(ahead) ?? 'the leader'}` : 'Lead the line')
  }
  if (move?.kind === 'gate') out.push('Swing with the gate')
  if (move?.kind === 'curve') out.push('Curved path')
  if (move?.kind === 'waypoints')
    for (const stop of (move.stops[id] ?? []).filter((s) => s.count > travel.leave && s.count < travel.arrive).sort((a, b) => a.count - b.count)) {
      const c = coordinateOf(stop.at, show.field, rounding)
      out.push(`Count ${stop.count}: ${sideWords(c, show.field, 'short')}, ${depthWords(c, 'short')}`)
    }
  return out
}

// ───────────────────────── What changed

export interface Changes {
  since: Revision
  /** Set ids whose printed line differs, for each performer who has any. */
  sets: Map<PerformerId, Set<string>>
  /** Names of sets on the old sheet that no longer exist. */
  removed: string[]
  /** People who need a new sheet: a changed dot, a new label, or not there before. */
  people: Set<PerformerId>
}

const printed = (d: Dot, field: FieldSpec): string =>
  [d.set.name, d.set.counts, d.set.hold, sideWords(d.spot, field, 'full'), depthWords(d.spot, 'full'), d.facing ?? '', ...d.how].join('|')

/**
 * Compares words, not raw positions: a dot has changed when the sheet in the student's hand is now wrong.
 * Changed counts reach everyone, because everyone's sheet has them. Bars alone do not mark a line: one inserted count
 * would mark the whole rest of the show and hide the lines that matter.
 */
export function changedSince(sheet: Sheet, revision: Revision): Changes {
  const { show } = sheet
  const old = makeSheet({ ...show, sets: revision.sets, performers: revision.performers }, sheet.rounding)
  const oldLabels = new Map(old.people.map((p) => [p.id, p.label]))
  const removed = revision.sets.filter((s) => !show.sets.some((n) => n.id === s.id)).map((s) => s.name)
  const sets = new Map<PerformerId, Set<string>>()
  const people = new Set<PerformerId>()
  for (const person of sheet.people) {
    const before = new Map(old.dots(person.id).map((d) => [d.set.id, printed(d, show.field)]))
    const changed = new Set(sheet.dots(person.id).filter((d) => before.get(d.set.id) !== printed(d, show.field)).map((d) => d.set.id))
    if (changed.size) sets.set(person.id, changed)
    if (changed.size || removed.length || oldLabels.get(person.id) !== person.label) people.add(person.id)
  }
  return { since: revision, sets, removed, people }
}
