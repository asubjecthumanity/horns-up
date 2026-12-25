/** Sentences about a set, shared by the strip, screen readers and the count sheet. */
import { problemsInto, type Problem } from '@core/checks'
import { compileShow } from '@core/motion'
import { measureAt } from '@core/music'
import type { DrillSet, Show } from '@core/types'
import { describeProblems, plural } from '@core/words'
import { secondsOf } from './draw'

/** "9 to 12", or "9" when a set stays inside one bar. The bars its counts are played in. */
export function barsOfSet(show: Show, index: number): string {
  const span = compileShow(show).spans[index]!
  if (span.end <= span.start) return String(measureAt(show.music, span.start).measure)
  const first = measureAt(show.music, span.start).measure
  const last = measureAt(show.music, span.end - 1).measure
  return first === last ? String(first) : `${first} to ${last}`
}

export const seconds = (s: number): string => (s >= 59.95 ? `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}` : `${s.toFixed(1)} s`)

/** One line for each kind of problem on the way into a set. */
export function problemLines(show: Show, index: number): string[] {
  const kinds = new Map<Problem['kind'], Problem[]>()
  for (const p of problemsInto(show, index)) kinds.set(p.kind, [...(kinds.get(p.kind) ?? []), p])
  return [...kinds.values()].map((list) => describeProblems(show, list))
}

/** "letter B", but "Trio" stays as it is. */
export const letterWords = (label: string): string => (/^[A-Z0-9]{1,3}$/i.test(label) ? `letter ${label}` : label)

/** Title first, then what there is to know. */
export function setWords(show: Show, index: number): string[] {
  const set = show.sets[index]!
  const span = compileShow(show).spans[index]!
  const length = index === 0 ? (set.hold ? `Opening picture, hold ${set.hold}` : 'Opening picture') : plural(set.counts, 'count') + (set.hold ? `, hold ${set.hold}` : '')
  const lasts = span.end > span.start
  const bars = barsOfSet(show, index)
  return [
    `Set ${set.name}`,
    lasts ? `${length}, ${seconds(secondsOf(show.music, span))}` : length,
    ...(lasts ? [`${bars.includes(' to ') ? 'Bars' : 'Bar'} ${bars}`] : []),
    ...problemLines(show, index),
  ]
}

const moving = new WeakMap<DrillSet, { before: DrillSet | undefined; performers: Show['performers']; sections: Show['sections']; words: string }>()
/** "Everyone", "Nobody", or the sections: "Trumpet, 4 of 12 Flute", "All but Color guard". */
export function whoMoves(show: Show, index: number): string {
  const set = show.sets[index]!
  const before = show.sets[index - 1]
  const hit = moving.get(set)
  if (hit && hit.before === before && hit.performers === show.performers && hit.sections === show.sections) return hit.words
  const words = describeMovers(show, index)
  moving.set(set, { before, performers: show.performers, sections: show.sections, words })
  return words
}
function describeMovers(show: Show, index: number): string {
  if (index === 0 || !show.performers.length) return ''
  const travels = compileShow(show).travels(index)
  const tally = new Map<string, { moving: number; all: number }>()
  show.performers.forEach((p, k) => {
    const t = tally.get(p.sectionId) ?? { moving: 0, all: 0 }
    t.all++
    if (travels[k]!.length > 0.25) t.moving++
    tally.set(p.sectionId, t)
  })
  const sections = show.sections.flatMap((s) => (tally.has(s.id) ? [{ name: s.name, ...tally.get(s.id)! }] : []))
  const all = sections.filter((s) => s.moving === s.all)
  const still = sections.filter((s) => s.moving === 0)
  if (!sections.length || still.length === sections.length) return 'Nobody'
  if (all.length === sections.length) return 'Everyone'
  if (all.length > 3 && still.length <= 2 && all.length + still.length === sections.length) return `All but ${still.map((s) => s.name).join(' and ')}`
  return sections.filter((s) => s.moving).map((s) => (s.moving === s.all ? s.name : `${s.moving} of ${s.all} ${s.name}`)).join(', ')
}
