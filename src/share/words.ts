/**
 * What a dot sheet says, worked out once. Cards, charts, the count sheet, the CSV and the phone dot book all read
 * from here, so no two pieces of paper can disagree with each other or with the screen.
 */
import { coordinateOf, formatSteps, type Coordinate, type Rounding } from '@core/coords'
import { compileShow, type Compiled } from '@core/motion'
import { bpmAt, countToTime, measureAt } from '@core/music'
import { labelOf } from '@core/ops'
import type { Move, Performer, PerformerId, Pt, Revision, Section, Show } from '@core/types'
import { depthWords, faceWords, sideWords, strideLabel } from './phrases'

export * from './phrases'

const counts = (n: number): string => `${formatSteps(Math.round(n * 100) / 100)} ${n === 1 ? 'count' : 'counts'}`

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
function isFor(audience: string, performer: Performer, section: Section | undefined, label: string): boolean {
  const a = audience.trim().toLowerCase()
  if (EVERYONE.has(a) || a === performer.id.toLowerCase() || a === label.toLowerCase()) return true
  if (!section) return false
  const names = [section.id, section.name, `${section.name}s`, section.code, section.family, ...FAMILY_NAMES[section.family]]
  return names.some((n) => n.toLowerCase() === a)
}

export const audienceName = (audience: string, show: Show): string => {
  const a = audience.trim()
  if (EVERYONE.has(a.toLowerCase())) return 'Everyone'
  // A section that went before notes kept its name. The bare id would mean nothing to anyone.
  return show.sections.find((s) => s.id === a)?.name ?? (/^sec_/.test(a) ? 'A deleted section' : a.charAt(0).toUpperCase() + a.slice(1))
}

/** False once the last person a note was for has gone, with their section or without it. */
export const isHeard = (audience: string, show: Show): boolean => {
  const sections = new Map(show.sections.map((s) => [s.id, s]))
  return show.performers.some((p) => isFor(audience, p, sections.get(p.sectionId), labelOf(show, p)))
}

// ───────────────────────── One performer's dots

export interface Dot {
  set: SetFacts
  spot: Coordinate
  /** Step size of the walk into this set; Infinity when standing still. */
  step: number
  /** Where they are partway in, on a whole count, when they move. `told` when `how` already covers that count. */
  mid: { count: number; spot: Coordinate; told: boolean } | null
  /** Things the numbers alone would hide: waits, curves, a leader to follow, spots to hit. */
  how: string[]
  /** Only when it reads differently from the set before. */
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
  /** Length of the show in seconds. */
  seconds: number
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
      const facing = faceWords(set.facings[id] ?? 0)
      const before = faceWords(i ? (show.sets[i - 1]!.facings[id] ?? 0) : 0)
      const walk = moving ? howWords(show, i, id, travel, labels, rounding, midCount) : { lines: [], told: false }
      return {
        set: facts,
        spot: coordinateOf(set.positions[id]!, show.field, rounding),
        step: moving && travel.pace > 0 ? 8 / travel.pace : Infinity,
        mid: moving && set.counts > 1 ? { count: midCount, spot: coordinateOf(travel.at(midCount), show.field, rounding), told: walk.told } : null,
        how: walk.lines,
        facing: facing !== before ? facing : null,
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
  return { show, rounding, compiled, sets, seconds: countToTime(show.music, compiled.total) - countToTime(show.music, 0), people, dots }
}

interface Stay { from: number; to: number; words: string }

/** Every spot they hit on the way, first and last included. Spots that read the same one after another are one stay. */
function staysOf(show: Show, move: Move | undefined, id: PerformerId, travel: { leave: number; arrive: number; from: Pt; to: Pt }, rounding: Rounding): Stay[] {
  const stops = move?.kind === 'waypoints' ? (move.stops[id] ?? []).filter((s) => s.count > travel.leave && s.count < travel.arrive).sort((a, b) => a.count - b.count) : []
  const out: Stay[] = []
  for (const { count, at } of [{ count: travel.leave, at: travel.from }, ...stops, { count: travel.arrive, at: travel.to }]) {
    const spot = coordinateOf(at, show.field, rounding)
    const words = `${sideWords(spot, show.field, 'medium')}, ${depthWords(spot, 'medium').replace(/^On/, 'on')}`
    const last = out.at(-1)
    if (last?.words === words) last.to = count
    else out.push({ from: count, to: count, words })
  }
  return out
}

function howWords(show: Show, index: number, id: PerformerId, travel: { leave: number; arrive: number; from: Pt; to: Pt }, labels: Map<PerformerId, string>, rounding: Rounding, midCount: number): { lines: string[]; told: boolean } {
  const set = show.sets[index]!
  const lines: string[] = []
  const move = set.moves.findLast((m) => m.performerIds.includes(id))
  const stays = staysOf(show, move, id, travel, rounding)
  // A curve can end where it began. Then the first stay is also the last, and only the timing of the move says when.
  const [first, last] = [stays[0]!, stays.at(-1)!]
  const leave = stays.length > 1 ? first.to : travel.leave
  const arrive = stays.length > 1 ? last.from : travel.arrive
  if (leave > 0) lines.push(`Wait ${counts(leave)}, then go`)
  if (arrive < set.counts) lines.push(`Arrive on count ${formatSteps(Math.round(arrive * 100) / 100)}`)
  if (move?.kind === 'follow') {
    const order = move.performerIds.indexOf(id)
    const ahead = move.performerIds[order - 1]
    lines.push(ahead ? `Follow ${labels.get(ahead) ?? 'the leader'}` : 'Lead the line')
  }
  if (move?.kind === 'gate') lines.push('Swing with the gate')
  if (move?.kind === 'curve') lines.push('Curved path')
  const between = stays.slice(1, -1)
  for (const s of between) lines.push(s.from === s.to ? `Count ${s.from}: ${s.words}` : `Stand still, counts ${s.from} to ${s.to}: ${s.words}`)
  return { lines, told: midCount <= leave || midCount >= arrive || between.some((s) => midCount >= s.from && midCount <= s.to) }
}

// ───────────────────────── What changed

export interface Changes {
  since: Revision
  /** Set ids whose line reads differently, for each performer who has any. */
  sets: Map<PerformerId, Set<string>>
  /** Of those, the ones whose step size into the set reads differently. Some cards print it a line higher. */
  steps: Map<PerformerId, Set<string>>
  /** Names of sets on the old sheet that no longer exist. */
  removed: string[]
  /** People who need a new sheet: a changed line, a new label, or not there before. */
  people: Set<PerformerId>
  /** The same line on the old sheet. */
  was: (performer: PerformerId, setId: string) => Dot | undefined
}

/** One line of a sheet without the numbers everyone shares. */
export const ownWords = (d: Dot, show: Show): string[] => [
  sideWords(d.spot, show.field, 'full'), depthWords(d.spot, 'full'), d.facing ?? '', ...d.how, strideLabel(d.step),
  d.mid ? `${d.mid.count}: ${sideWords(d.mid.spot, show.field, 'full')}, ${depthWords(d.mid.spot, 'full')}` : '',
]
const printed = (d: Dot, show: Show): string => [d.set.name, d.set.counts, d.set.hold, ...ownWords(d, show)].join('|')

/**
 * The one answer to who needs a new sheet, for the Versions tab, paper and phones alike. It compares words, not raw
 * positions: a line has changed when the sheet in the student's hand is now wrong. That takes in the walk: move one dot
 * and the step size into the next set changes with it. Changed counts reach everyone, because everyone's sheet has them.
 * Bars alone do not mark a line: one inserted count would mark the whole rest of the show and hide the lines that
 * matter. Notes do not count either: a reminder to everyone would reprint the whole band's cards when nobody's dot has
 * moved.
 */
export function changedSince(sheet: Sheet, revision: Revision): Changes {
  const { show } = sheet
  // On its own field: the same spot reads differently between other hashes.
  const old = makeSheet({ ...show, field: revision.field, sets: revision.sets, performers: revision.performers }, sheet.rounding)
  const oldLabels = new Map(old.people.map((p) => [p.id, p.label]))
  const removed = revision.sets.filter((s) => !show.sets.some((n) => n.id === s.id)).map((s) => s.name)
  const oldIndex = new Map(revision.sets.map((s, i) => [s.id, i]))
  const was = (id: PerformerId, setId: string): Dot | undefined => old.dots(id)[oldIndex.get(setId) ?? -1]
  const sets = new Map<PerformerId, Set<string>>()
  const steps = new Map<PerformerId, Set<string>>()
  const people = new Set<PerformerId>()
  for (const { id, label } of sheet.people) {
    const changed = new Set<string>()
    const walks = new Set<string>()
    for (const dot of sheet.dots(id)) {
      const before = was(id, dot.set.id)
      if (before && printed(before, old.show) === printed(dot, show)) continue
      changed.add(dot.set.id)
      if (!before || strideLabel(before.step) !== strideLabel(dot.step)) walks.add(dot.set.id)
    }
    if (changed.size) sets.set(id, changed)
    if (walks.size) steps.set(id, walks)
    if (changed.size || removed.length || oldLabels.get(id) !== label) people.add(id)
  }
  return { since: revision, sets, steps, removed, people, was }
}
