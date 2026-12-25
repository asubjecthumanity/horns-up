/**
 * Coaching: things worth a second look that can still be marched. Never a block, always one press to say
 * "I meant this". Thresholds are the ones working drill writers publish.
 */
import { spaceApart } from './arrange'
import { formSpots, FORM_LABELS } from './forms'
import { centroid, dist, STEP_METERS } from './geometry'
import { neighbourTree, readRow } from './rows'
import { compileShow } from './motion'
import { labelOf, updateForm } from './ops'
import type { DrillSet, Performer, PerformerId, Pt, Section, Show } from './types'
import { sectionNoun, stepsWords, tidy } from './words'

export const COACH = {
  /** A line looks uneven once its gaps differ by this many steps and this share of the usual gap. */
  unevenSteps: 0.3,
  unevenShare: 0.12,
  /** Gaps this many times the usual one are a chosen break between groups, not a mistake. */
  breakRatio: 2.5,
  /** Fewer people than this in a row is not a line yet. */
  lineOf: 4,
  /** Tenors and basses keep about 3 steps between neighbours, snares about 2; half a step of slack each. */
  drumGap: 3.5,
  snareGap: 2.5,
  /** 25 yards. Past this the drums reach the winds noticeably late. */
  batteryFar: 40,
  /** Bands under 50 hold together between the 35s: 48 steps. Bigger bands get a step per player. */
  smallBand: 50,
  smallBandWidth: 48,
  /** In a small band, winds this far from each other stop hearing each other. */
  smallBandGap: 8,
  /** About a minute of moving with no chance to breathe or reset. */
  countsWithoutHold: 128,
  /** Long enough to count as a rest. */
  restCounts: 4,
  /** Counts a guard member needs standing still to put one thing down and pick up another. */
  equipmentChange: 8,
  /** A new picture more often than this, on average, is hard to clean in a season. */
  countsPerSet: 10,
  /** Shorter sketches are not judged as whole shows. */
  wholeShowCounts: 128,
} as const

export type CoachKind = 'uneven' | 'drumGap' | 'batteryFar' | 'wide' | 'noHold' | 'equipment' | 'tooManySets'

export const COACH_KINDS: Record<CoachKind, { label: string; why: string }> = {
  uneven: { label: 'Uneven gaps in a line', why: 'One odd gap is the first thing people see from the stands.' },
  drumGap: { label: 'Wide gaps in the drumline', why: 'Drummers play together by listening to the person beside them. Snares keep to about 2 steps, tenors and basses about 3.' },
  batteryFar: { label: 'Drumline far from the winds', why: 'Sound takes time to cross a field, so the winds hear the beat late.' },
  wide: { label: 'Band spread wide for its size', why: 'A small band sounds and looks bigger close together. Under 50 players, staying between the 35s is a good start.' },
  noHold: { label: 'Long stretches without a hold', why: 'A few still counts let people breathe, reset their lines and be heard.' },
  equipment: { label: 'No time to change equipment', why: 'Putting down a flag and picking up a rifle takes about 8 counts standing still.' },
  tooManySets: { label: 'Many sets for the length', why: 'Every picture has to be learned and cleaned. Fewer, longer moves often look better by October.' },
}

export interface CoachNote {
  key: string
  kind: CoachKind
  /** null: about the whole show. */
  setIndex: number | null
  performerIds: PerformerId[]
  text: string
  fix?: { label: string; undo: string; apply: (show: Show) => Show }
}

/** Everything worth a look, without what the writer has switched off or already said was meant. */
export function coachNotes(show: Show): CoachNote[] {
  const quiet = new Set(show.limits.quiet ?? [])
  return [...show.sets.flatMap((_, i) => notesInSet(show, i)), ...notesOnShow(show)].filter((n) => !quiet.has(n.key) && !quiet.has(quietKind(n.kind)))
}

/** What Limits.quiet holds when a whole kind of note is switched off. */
export const quietKind = (kind: CoachKind): string => `kind:${kind}`

const cache = new WeakMap<DrillSet, { performers: readonly Performer[]; sections: readonly Section[]; notes: Omit<CoachNote, 'setIndex'>[] }>()

function notesInSet(show: Show, index: number): CoachNote[] {
  const set = show.sets[index]!
  let hit = cache.get(set)
  if (!hit || hit.performers !== show.performers || hit.sections !== show.sections) {
    hit = { performers: show.performers, sections: show.sections, notes: inspect(show, set) }
    cache.set(set, hit)
  }
  return hit.notes.map((n) => ({ ...n, setIndex: index }))
}

function inspect(show: Show, set: DrillSet): Omit<CoachNote, 'setIndex'>[] {
  const notes: Omit<CoachNote, 'setIndex'>[] = []
  const label = new Map(show.performers.map((p) => [p.id, labelOf(show, p)]))
  const sectionOf = new Map(show.sections.map((s) => [s.id, s]))
  const spot = (id: PerformerId): Pt => set.positions[id]!
  const atSetIndex = (now: Show): number => now.sets.findIndex((s) => s.id === set.id)

  // Holes in live forms
  const onForm = new Set<PerformerId>()
  for (const form of set.forms) {
    form.slots.forEach((id) => id && onForm.add(id))
    const last = form.slots.findLastIndex((s) => s !== null)
    const holes = form.slots.flatMap((s, i) => (s === null && (i < last || form.kind !== 'block') ? [i] : []))
    if (!holes.length) continue
    const spots = formSpots(form)
    const beside = form.slots.flatMap((s, i) => (s && holes.some((h) => dist(spots[h]!, spots[i]!) < 1.6 * nearestGap(spots, h)) ? [s] : []))
    notes.push({
      key: `uneven:${set.id}:${form.id}`,
      kind: 'uneven',
      performerIds: beside,
      text: `The ${FORM_LABELS[form.kind].toLowerCase()} has ${holes.length === 1 ? 'a hole' : `${holes.length} holes`}${beside.length ? ` beside ${label.get(beside[0]!)}` : ''}.`,
      fix: { label: holes.length === 1 ? 'Close the hole' : 'Close the holes', undo: 'Close holes', apply: (now) => updateForm(now, atSetIndex(now), form.id, { slots: form.slots.filter((s) => s !== null) }) },
    })
  }

  // Loose lines, section by section
  const bySection = new Map<string, PerformerId[]>()
  for (const p of show.performers) if (!onForm.has(p.id)) bySection.set(p.sectionId, [...(bySection.get(p.sectionId) ?? []), p.id])
  for (const [sectionId, ids] of bySection) {
    for (const group of clusters(ids, spot)) {
      if (group.length < COACH.lineOf) continue
      const line = readRow(group.map(spot))
      if (!line || line.closed) continue
      const order = line.order.map((k) => group[k]!)
      const gaps = order.slice(1).map((id, i) => dist(spot(order[i]!), spot(id)))
      const sorted = gaps.toSorted((a, b) => a - b)
      const usual = sorted[sorted.length >> 1]!
      const [min, max] = [sorted[0]!, sorted.at(-1)!]
      if (max - min < Math.max(COACH.unevenSteps, usual * COACH.unevenShare)) continue
      const odd = gaps.reduce((best, g, i) => (Math.abs(g - usual) > Math.abs(gaps[best]! - usual) ? i : best), 0)
      const pair = [order[odd]!, order[odd + 1]!]
      const even = gaps.reduce((a, b) => a + b, 0) / gaps.length
      notes.push({
        key: `uneven:${set.id}:${sectionId}:${order[0]}`,
        kind: 'uneven',
        performerIds: pair,
        text: `${label.get(pair[0]!)} and ${label.get(pair[1]!)} are ${stepsWords(gaps[odd]!)} apart. The rest of that line is about ${tidy(usual)}.`,
        fix: { label: `Even it out to ${tidy(even)}`, undo: 'Even out line', apply: (now) => spaceApart(now, atSetIndex(now), order, even) },
      })
    }
  }

  const is = (family: (s: Section) => boolean): PerformerId[] => show.performers.filter((p) => { const s = sectionOf.get(p.sectionId); return !!s && family(s) }).map((p) => p.id)
  const drums = is((s) => s.family === 'percussion' && ['snare', 'tenors', 'bass', 'cymbals'].includes(s.equipment))
  const winds = is((s) => s.family === 'woodwind' || s.family === 'brass')

  if (drums.length >= 3) {
    const gearOf = new Map(show.performers.map((p) => [p.id, sectionOf.get(p.sectionId)?.equipment]))
    let worst: { pair: [PerformerId, PerformerId]; d: number; limit: number } | null = null
    neighbourTree(drums.map(spot)).forEach((links, i) => {
      for (const j of links) {
        if (j < i) continue
        const pair: [PerformerId, PerformerId] = [drums[i]!, drums[j]!]
        const limit = pair.every((id) => gearOf.get(id) === 'snare') ? COACH.snareGap : COACH.drumGap
        const d = dist(spot(pair[0]), spot(pair[1]))
        if (d > limit && (!worst || d - limit > worst.d - worst.limit)) worst = { pair, d, limit }
      }
    })
    const found = worst as { pair: [PerformerId, PerformerId]; d: number; limit: number } | null
    if (found) notes.push({ key: `drumGap:${set.id}`, kind: 'drumGap', performerIds: found.pair, text: `${label.get(found.pair[0])} and ${label.get(found.pair[1])} are ${stepsWords(found.d)} apart in the drumline.` })
  }

  if (drums.length && winds.length) {
    const d = dist(centroid(drums.map(spot)), centroid(winds.map(spot)))
    if (d > COACH.batteryFar) notes.push({ key: `batteryFar:${set.id}`, kind: 'batteryFar', performerIds: drums, text: `The drumline is ${Math.round(d)} steps from the middle of the winds, who hear it about ${((d * STEP_METERS) / 343).toFixed(2)} seconds late.` })
  }

  const players = [...winds, ...drums]
  if (players.length >= 8) {
    const xs = players.map((id) => spot(id).x).sort((a, b) => a - b)
    // A soloist out on their own should not count as the whole band being wide.
    const trim = Math.floor(xs.length * 0.05)
    const width = xs[xs.length - 1 - trim]! - xs[trim]!
    const room = Math.max(COACH.smallBandWidth, COACH.smallBandWidth + players.length - COACH.smallBand)
    if (width > room + 0.5) notes.push({ key: `wide:${set.id}`, kind: 'wide', performerIds: players.filter((id) => Math.abs(spot(id).x) > room / 2), text: `${players.length} players cover ${Math.round(width)} steps side to side. About ${room} is easier to hold together.` })
    else if (winds.length >= 4 && winds.length < COACH.smallBand) {
      const typical = winds.map((id) => Math.min(...winds.filter((o) => o !== id).map((o) => dist(spot(o), spot(id))))).sort((a, b) => a - b)[winds.length >> 1]!
      if (typical >= COACH.smallBandGap) notes.push({ key: `wide:${set.id}`, kind: 'wide', performerIds: winds, text: `Most wind players stand ${stepsWords(typical)} from the nearest other player.` })
    }
  }
  return notes
}

const nearestGap = (spots: Pt[], i: number): number => Math.min(...spots.map((p, j) => (j === i ? Infinity : dist(p, spots[i]!))))

/** Splits people wherever the gap is wide enough to be on purpose. */
function clusters(ids: PerformerId[], spot: (id: PerformerId) => Pt): PerformerId[][] {
  const links = neighbourTree(ids.map(spot))
  const lengths = links.flatMap((l, i) => l.filter((j) => j > i).map((j) => dist(spot(ids[i]!), spot(ids[j]!)))).sort((a, b) => a - b)
  const cut = lengths[lengths.length >> 1]! * COACH.breakRatio
  const seen = new Set<number>()
  const out: PerformerId[][] = []
  for (let i = 0; i < ids.length; i++) {
    if (seen.has(i)) continue
    const group: PerformerId[] = []
    const todo = [i]
    seen.add(i)
    while (todo.length) {
      const at = todo.pop()!
      group.push(ids[at]!)
      for (const j of links[at]!)
        if (!seen.has(j) && dist(spot(ids[at]!), spot(ids[j]!)) <= cut) {
          seen.add(j)
          todo.push(j)
        }
    }
    out.push(group)
  }
  return out
}

function notesOnShow(show: Show): CoachNote[] {
  const c = compileShow(show)
  if (c.total < COACH.wholeShowCounts) return []
  const notes: CoachNote[] = []

  // Stretches where the band never stops
  let from = 1
  const close = (to: number): void => {
    const counts = c.spans[to]!.arrive - c.spans[from - 1]!.end
    if (to >= from && counts > COACH.countsWithoutHold)
      notes.push({ key: `noHold:${show.sets[from]!.id}`, kind: 'noHold', setIndex: from, performerIds: [], text: `The band keeps moving from set ${show.sets[from - 1]!.name} to set ${show.sets[to]!.name}: ${counts} counts with no hold.` })
  }
  for (let i = 1; i < show.sets.length; i++) {
    const still = c.travels(i).every((t) => t.length < 0.05)
    if (still) {
      close(i - 1)
      from = i + 1
    } else if (show.sets[i]!.hold >= COACH.restCounts || i === show.sets.length - 1) {
      close(i)
      from = i + 1
    }
  }

  const guard = show.performers.filter((p) => show.sections.find((s) => s.id === p.sectionId)?.family === 'guard')
  if (guard.length) {
    const rushed = guard.filter((p) => longestStill(show, p.id) < COACH.equipmentChange)
    if (rushed.length > guard.length / 2) {
      const noun = sectionNoun(show.sections.find((s) => s.family === 'guard')!.name, 2)
      notes.push({ key: 'equipment', kind: 'equipment', setIndex: null, performerIds: rushed.map((p) => p.id), text: `${rushed.length === guard.length ? `The ${noun}` : `Most of the ${noun}`} never stands still for ${COACH.equipmentChange} counts, so there is no moment to change equipment.` })
    }
  }

  const full = show.sets.filter((s) => !s.subset).length - 1
  if (full >= 10 && c.total / full < COACH.countsPerSet)
    notes.push({ key: 'tooManySets', kind: 'tooManySets', setIndex: null, performerIds: [], text: `${full + 1} sets in ${c.total} counts is a new picture about every ${Math.round(c.total / full)} counts.` })
  return notes
}

/** Most counts in a row this person stays on one spot. */
function longestStill(show: Show, id: PerformerId): number {
  const c = compileShow(show)
  const k = c.indexOf.get(id)!
  let run = 0
  let best = 0
  show.sets.forEach((set, i) => {
    const t = c.travels(i)[k]!
    if (t.length < 0.05) run += set.counts + set.hold
    else {
      best = Math.max(best, run + t.leave)
      run = set.counts - t.arrive + set.hold
    }
  })
  return Math.max(best, run)
}
