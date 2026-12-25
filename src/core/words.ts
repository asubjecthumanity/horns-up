/** Plain English for people, problems and moves, the way a director would say it across a parking lot. */
import type { Problem } from './checks'
import { strideOf } from './checks'
import { formatSteps } from './coords'
import { turnBetween } from './geometry'
import { compileShow } from './motion'
import { labelOf } from './ops'
import type { DrillSet, Move, PerformerId, Pt, Section, Show, TextNote } from './types'

// ───────────────────────── Numbers

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

/** 2.625 → "2.63", 3 → "3" */
export const tidy = (v: number): string => String(Number(v.toFixed(2)))

export const stepsWords = (v: number): string => `${tidy(v)} ${Number(v.toFixed(2)) === 1 ? 'step' : 'steps'}`

/** "6.4 to 5". Rounded down, so a step is never described as easier than it is. */
export function strideWords(stepsToFive: number): string {
  if (!Number.isFinite(stepsToFive)) return 'standing still'
  if (stepsToFive > 32) return 'tiny steps'
  return `${formatSteps(Math.floor(stepsToFive * 10 + 1e-6) / 10)} to 5`
}

/** 8 to 5 is 22.5 inches. */
export const stepInches = (stepsToFive: number): number => 180 / stepsToFive

export function closenessWords(steps: number): string {
  if (steps < 0.38) return 'a quarter step'
  if (steps < 0.63) return 'half a step'
  if (steps < 0.88) return 'three quarters of a step'
  return stepsWords(Math.round(steps * 4) / 4)
}

// ───────────────────────── People

/** Names that already mean a group: "12 color guard", not "12 color guards". */
const GROUP_WORDS = /(guard|percussion|brass|ensemble|battery|line|crew|staff)$/i

/** "Trumpet" → "trumpets", "Alto sax" → "alto saxes", "Cymbals" → "cymbal" for one person. */
export function sectionNoun(name: string, n: number): string {
  // "F horn" and "DCI alumni" keep their capitals.
  const word = /^[A-Z][a-z]/.test(name) ? name[0]!.toLowerCase() + name.slice(1) : name
  if (GROUP_WORDS.test(word)) return word
  if (n === 1) return /[^s]s$/.test(word) ? word.slice(0, -1) : word
  if (/[^s]s$/.test(word)) return word
  return /(s|x|ch|sh)$/.test(word) ? `${word}es` : `${word}s`
}

/** "12 trumpets, 4 mellophones and 9 others" */
export function peopleWords(show: Show, ids: readonly PerformerId[], most = 4): string {
  const chosen = new Set(ids)
  const counts = new Map<string, number>()
  for (const p of show.performers) if (chosen.has(p.id)) counts.set(p.sectionId, (counts.get(p.sectionId) ?? 0) + 1)
  const parts = show.sections.filter((s) => counts.has(s.id)).map((s) => ({ n: counts.get(s.id)!, text: `${counts.get(s.id)} ${sectionNoun(s.name, counts.get(s.id)!)}` }))
  if (parts.length <= most) return listWords(parts.map((p) => p.text), false)
  const rest = parts.slice(most - 1).reduce((n, p) => n + p.n, 0)
  return `${parts.slice(0, most - 1).map((p) => p.text).join(', ')} and ${rest} more`
}

/** "T4 and M2", "T4, M2, M3 and 5 others" */
export function labelWords(show: Show, ids: readonly PerformerId[], most = 3): string {
  const by = new Map(show.performers.map((p) => [p.id, p]))
  const labels = ids.flatMap((id) => (by.has(id) ? [labelOf(show, by.get(id)!)] : []))
  if (labels.length <= most + 1) return listWords(labels)
  return `${labels.slice(0, most).join(', ')} and ${labels.length - most} others`
}

export function listWords(items: string[], and = true): string {
  if (items.length < 2) return items[0] ?? ''
  return and ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : items.join(', ')
}

// ───────────────────────── Direction

const EIGHTHS = ['the front', 'the front and side 2', 'side 2', 'the back and side 2', 'the back', 'the back and side 1', 'side 1', 'the front and side 1']

/** "side 2", "the back and side 1" for a facing or heading in degrees. */
export const directionWords = (degrees: number): string => EIGHTHS[Math.round((((degrees % 360) + 360) % 360) / 45) % 8]!

/** The way a group mostly travels, or null when they go every which way. */
export function sharedHeading(from: Pt[], to: Pt[]): number | null {
  let x = 0
  let y = 0
  let total = 0
  from.forEach((p, i) => {
    const dx = to[i]!.x - p.x
    const dy = to[i]!.y - p.y
    x += dx
    y += dy
    total += Math.hypot(dx, dy)
  })
  if (total < 0.05 || Math.hypot(x, y) < total * 0.8) return null
  return ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360
}

// ───────────────────────── Time

/** "on count 11", counted from the start of the move into the set. */
export function countWords(show: Show, setIndex: number, count: number): string {
  const set = show.sets[setIndex]!
  const n = Math.round(count - compileShow(show).spans[setIndex]!.start)
  return n <= 0 ? 'on the first step' : n >= set.counts ? 'as they arrive' : `on count ${n}`
}

// ───────────────────────── Problems

export function describeProblem(show: Show, p: Problem): string {
  const who = labelWords(show, p.performerIds)
  const many = p.performerIds.length > 1
  switch (p.kind) {
    case 'bigStep':
    case 'tooFast': {
      const c = compileShow(show)
      const id = p.performerIds[0]!
      const t = c.travels(p.setIndex)[c.indexOf.get(id)!]!
      const { backwards } = strideOf(t, show.sets[p.setIndex - 1]?.facings[id] ?? 0)
      const own = show.performers[c.indexOf.get(id)!]!.minStepsToFive
      const counts = `for ${plural(Math.round(t.arrive - t.leave), 'count')}`
      const limit = own && p.value < own ? `. Their own limit is ${strideWords(own)}` : ''
      return (backwards ? `${who} backs up at ${strideWords(p.value)} ${counts}` : `${who} needs ${strideWords(p.value)} ${counts}`) + limit
    }
    case 'collision': {
      const when = countWords(show, p.setIndex, p.count)
      return p.value < 0.15 ? `${who} run into each other ${when}` : `${who} come within ${closenessWords(p.value)} ${when}`
    }
    case 'sameSpot':
      return `${who} stand on the same spot`
    case 'offField':
      return `${who} ${many ? 'end' : 'ends'} up off the field`
    case 'prop': {
      const prop = show.props.find((x) => x.id === p.propId)
      return `${who} ${many ? 'stand' : 'stands'} inside ${prop?.name ?? 'a prop'}`
    }
  }
}

/** One line for several problems of the same kind in one set. */
export function describeProblems(show: Show, list: Problem[]): string {
  const first = list[0]!
  if (list.length === 1) return describeProblem(show, first)
  const people = new Set(list.flatMap((p) => p.performerIds)).size
  switch (first.kind) {
    case 'bigStep':
      return `${people} people take big steps, up to ${strideWords(Math.min(...list.map((p) => p.value)))}`
    case 'tooFast':
      return `${people} people cannot make it, up to ${strideWords(Math.min(...list.map((p) => p.value)))}`
    case 'collision': {
      const worst = list.reduce((a, b) => (b.value < a.value ? b : a))
      return `${list.length} pairs come too close. ${describeProblem(show, worst)}`
    }
    case 'sameSpot':
      return `${people} people share ${list.length} spots`
    case 'offField':
      return `${people} people end up off the field`
    case 'prop':
      return `${people} people stand inside props`
  }
}

// ───────────────────────── Moves

export const MOVE_NAMES: Record<Move['kind'], string> = {
  straight: 'Straight',
  curve: 'Curve',
  follow: 'Follow the leader',
  gate: 'Gate',
  waypoints: 'Stops on the way',
}

/** What is special about a move, in a few words: "90° right, waits 4 counts". */
export function describeMove(show: Show, set: DrillSet, m: Move): string {
  const parts: string[] = []
  if (m.kind === 'curve') parts.push(`bows ${stepsWords(Math.abs(m.bend))}`)
  if (m.kind === 'gate') parts.push(`${tidy(Math.abs(m.degrees))}° ${m.degrees < 0 ? 'left' : 'right'}`)
  if (m.kind === 'follow') parts.push(`${labelWords(show, m.performerIds.slice(0, 1))} leads`)
  if (m.kind === 'waypoints') {
    const counts = [...new Set(Object.values(m.stops).flatMap((l) => l.map((s) => s.count)))].filter((c) => c > 0 && c < set.counts).sort((a, b) => a - b)
    parts.push(counts.length > 3 ? `${counts.length} stops` : `on ${counts.length === 1 ? 'count' : 'counts'} ${listWords(counts.map(String))}`)
  }
  if (m.delay) parts.push(`waits ${plural(m.delay, 'count')}`)
  if (m.early) parts.push(`there ${plural(m.early, 'count')} early`)
  if (m.ripple) parts.push('ripples')
  return parts.join(', ')
}

/** "right" or "left" the short way round, for a turn in degrees. */
export const turnWords = (from: number, to: number): string => {
  const d = turnBetween(from, to)
  return d === 0 ? 'no turn' : `${Math.abs(d)}° ${d > 0 ? 'left' : 'right'}`
}

// ───────────────────────── Notes

/** A note is for everyone, for one of these groups, or for the section whose id it carries. */
export const NOTE_GROUPS: { value: string; label: string; families: Section['family'][] }[] = [
  { value: 'all', label: 'Everyone', families: ['woodwind', 'brass', 'percussion', 'guard', 'lead', 'other'] },
  { value: 'winds', label: 'Winds', families: ['woodwind', 'brass'] },
  { value: 'percussion', label: 'Percussion', families: ['percussion'] },
  { value: 'guard', label: 'Guard', families: ['guard'] },
]

export const audienceWords = (show: Show, audience: string): string =>
  NOTE_GROUPS.find((g) => g.value === audience)?.label ?? show.sections.find((s) => s.id === audience)?.name ?? 'Everyone'

/** Whether a note belongs on this person's card. */
export function noteIsFor(show: Show, note: TextNote, id: PerformerId): boolean {
  const section = show.sections.find((s) => s.id === show.performers.find((p) => p.id === id)?.sectionId)
  const group = NOTE_GROUPS.find((g) => g.value === note.audience)
  // A note for a section that has since been deleted is better read by all than by nobody.
  if (!group) return note.audience === section?.id || !show.sections.some((s) => s.id === note.audience)
  return note.audience === 'all' || (!!section && group.families.includes(section.family))
}
