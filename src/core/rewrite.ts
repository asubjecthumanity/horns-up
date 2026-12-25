/**
 * Mid-season rewrites: someone leaves, joins, changes instrument or trades spots, and every set has to be put right.
 *
 * A rewrite is planned set by set. Each set gets a choice (close up, leave the hole, …); `makeRewriter` turns choices
 * into a finished show plus an honest account of the cost: who needs a new card, how far their dots moved, which gaps
 * still show and which problems appear or go away. Nothing here touches the original show.
 */
import type { DrillSet, Form, Id, Move, Performer, PerformerId, Pt, Show } from './types'
import { solveAssignment } from './assign'
import { problemsInto, type Problem } from './checks'
import { formInterval, formSpots, isClosed } from './forms'
import { circleThrough, dist, headingOf, lerp, makeTrack, rotate, trackAt, turnBetween } from './geometry'
import { newId } from './ids'
import { ALONE, atEdge, blockFiles, leavesGap, onField, placeOf, type Picture, type Place, type SectionOf } from './lines'
import { leaveMoves } from './moves'
import { changeSection, labelOf, sortPerformers } from './ops'
import { listWords, peopleWords, plural, sectionNoun, stepsWords } from './words'

// ───────────────────────── What happened, and what to do about it

export type Situation =
  /** `takers`: who steps into each empty spot when the choice is 'fill'. */
  | { kind: 'leave'; ids: PerformerId[]; takers: Record<PerformerId, PerformerId> }
  /** One entry in `names` per new person; an empty string is fine. `spots` are open spots they could take. */
  | { kind: 'join'; sectionId: Id; names: string[]; spots: PerformerId[]; beside: PerformerId | null }
  | { kind: 'switch'; id: PerformerId; sectionId: Id; spot: PerformerId | null }
  | { kind: 'trade'; a: PerformerId; b: PerformerId; from: number }

/** What happens in one set. */
export type Choice =
  /** Leaving: keep the empty spot. */
  | 'hole'
  /** Leaving: the line, file or form closes up. */
  | 'close'
  /** Leaving: someone else stands there instead. */
  | 'fill'
  /** Joining: stand on an open spot. */
  | 'spot'
  /** Joining: the open end of the section's line. Nobody else moves. */
  | 'end'
  /** Joining: next to a chosen person; the line opens up. */
  | 'beside'
  /** Changing instrument: same dots, new section. */
  | 'stay'
  | 'trade'
  | 'keep'

/** An answer for the whole show. Single sets can still be given a different Choice. */
export type Option = Exclude<Choice, 'trade' | 'keep'> | 'all' | 'onward' | 'here'

export const choiceIn = (option: Option, index: number, situation: Situation): Choice => {
  if (situation.kind !== 'trade') return option as Choice
  if (option === 'all') return 'trade'
  return (option === 'here' ? index === situation.from : index >= situation.from) ? 'trade' : 'keep'
}

/** The answers on offer, in the order they are shown. */
export function optionsFor(situation: Situation): Option[] {
  switch (situation.kind) {
    case 'leave':
      return ['fill', 'close', 'hole']
    case 'join':
      return situation.spots.length ? ['spot', 'end', 'beside'] : ['end', 'beside']
    case 'switch':
      return situation.spot ? ['spot', 'stay', 'close', 'hole'] : ['stay', 'close', 'hole']
    case 'trade':
      return situation.from > 0 ? ['all', 'onward', 'here'] : ['all', 'here']
  }
}

/** What a single set can be switched to. An open spot is either taken for the show or not at all. */
export function choicesFor(situation: Situation, option: Option): Choice[] {
  if (situation.kind === 'trade') return ['trade', 'keep']
  return (optionsFor(situation) as Choice[]).filter((c) => c !== 'spot' || option === 'spot')
}

// ───────────────────────── The plan

/** `from` is null for someone new, `to` is null for someone gone. */
export interface DotMove { id: PerformerId; from: Pt | null; to: Pt | null; shift: number }

export interface SetPlan {
  setId: Id
  index: number
  choice: Choice
  /** Everyone whose dot differs, biggest shift first. */
  moves: DotMove[]
  /** Existing people whose dot changes. */
  changed: number
  largestShift: number
  introduced: Problem[]
  solved: Problem[]
  /** Empty spots the audience would notice, and spots that were empty before and are not any more. */
  gaps: Pt[]
  filled: number
}

export interface RewritePlan {
  option: Option
  show: Show
  sets: SetPlan[]
  /** Everyone whose card is out of date, in roster order. Includes new people. */
  people: PerformerId[]
  newDots: number
  setsTouched: number
  largestShift: number
  introduced: number
  solved: number
  gapSets: number
  /** Rehearsal cost; see scorePlan. Lower is better. */
  score: number
}

/** Shifts smaller than this are ignored: half of the finest step a dot sheet prints. */
const TOLERANCE = 0.125

export interface Rewriter {
  situation: Situation
  options: Option[]
  plan: (option: Option, overrides?: Readonly<Record<Id, Choice>>) => RewritePlan
}

/** Work shared between plans is kept, so changing one set or comparing options does not start over. */
export function makeRewriter(show: Show, situation: Situation): Rewriter {
  const engine = engineFor(show, situation)
  const pictures = new Map<string, Picture>()
  const finished = new Map<string, DrillSet>()
  const crews = new Map<string, Performer[]>()
  const vacant = vacancies(show)
  const before: Problem[][] = []

  const pictureAt = (i: number, choice: Choice): Picture => {
    const key = `${i}:${choice}`
    let hit = pictures.get(key)
    if (!hit) pictures.set(key, (hit = engine.picture(show.sets[i]!, choice)))
    return hit
  }
  const setAt = (i: number, choice: Choice, before: Choice | null): DrillSet => {
    const key = `${i}:${choice}:${before}`
    let hit = finished.get(key)
    if (hit) return hit
    const set = show.sets[i]!
    const pic = pictureAt(i, choice)
    const moves = i && before ? engine.moves(set, choice, before, pic, pictureAt(i - 1, before), show.sets[i - 1]!) : set.moves
    hit = pic.positions === set.positions && pic.forms === set.forms && pic.facings === set.facings && moves === set.moves ? set : { ...set, ...pic, moves }
    finished.set(key, hit)
    return hit
  }

  return {
    situation,
    options: optionsFor(situation),
    plan(option, overrides = {}) {
      const choices = show.sets.map((s, i) => overrides[s.id] ?? choiceIn(option, i, situation))
      const crewKey = engine.crewKey(option, choices)
      let performers = crews.get(crewKey)
      if (!performers) crews.set(crewKey, (performers = engine.crew(crewKey)))
      const roster = performers
      // An open spot stays in the drill as a vacancy, so the sets themselves do not change.
      const made = crewKey === 'open' ? show.sets : show.sets.map((_, i) => setAt(i, choices[i]!, i ? choices[i - 1]! : null))
      const sets = crewKey === 'open' ? made : made.map((set, i) => onlyWith(set, roster, made[i - 1]))
      if (!before.length) show.sets.forEach((_, i) => before.push(realProblems(show, i, vacant)))
      return measure(show, { ...show, performers: roster, sets }, option, choices, engine, before)
    },
  }
}

/** An open spot that was given away is gone from every set, even one where the new person was sent elsewhere. */
function onlyWith(set: DrillSet, roster: Performer[], prev: DrillSet | undefined): DrillSet {
  if (Object.keys(set.positions).length === roster.length) return set
  const here = new Set(roster.map((p) => p.id))
  const extra = Object.keys(set.positions).filter((id) => !here.has(id))
  const pic = extra.reduce((p, id) => emptySpot(p, id), set as Picture)
  return { ...set, positions: pic.positions, facings: pic.facings, forms: pic.forms, moves: leaveMoves(set.moves, new Set(extra), prev?.positions) }
}

interface Engine {
  picture: (set: DrillSet, choice: Choice) => Picture
  moves: (set: DrillSet, choice: Choice, before: Choice, now: Picture, prev: Picture, prevSet: DrillSet) => Move[]
  crewKey: (option: Option, choices: Choice[]) => string
  crew: (key: string) => Performer[]
  /** Spots that would look empty in this set, and spots that stop being empty. */
  gaps: (set: DrillSet, choice: Choice) => { open: Pt[]; filled: number }
  sectionOf: SectionOf
  /** Needs a new card even if no dot changes: a new instrument or a new name on the spot. */
  relabelled: PerformerId[]
}

/** Stands in for someone while they look for a new spot. */
const HELD = 'held'

const sectionLookup = (show: Show): SectionOf => {
  const by = new Map(show.performers.map((p) => [p.id, p.sectionId]))
  return (id) => by.get(id)
}

function engineFor(show: Show, situation: Situation): Engine {
  const sectionOf = sectionLookup(show)
  const gapAt = (set: DrillSet, id: PerformerId): Pt[] => (set.positions[id] && leavesGap(placeOf(set, id, sectionOf)) ? [set.positions[id]!] : [])
  const lonely = (set: DrillSet, id: PerformerId): Pt[] => {
    const place = placeOf(set, id, sectionOf)
    return place.kind === 'apart' && place.nearest > ALONE ? [set.positions[id]!] : []
  }
  const asIs = (set: DrillSet): Picture => ({ positions: set.positions, facings: set.facings, forms: set.forms })

  if (situation.kind === 'leave') {
    const { ids, takers } = situation
    const gone = new Set(ids)
    const how = (choice: Choice, id: PerformerId): Choice => (choice === 'fill' && !takers[id] ? 'close' : choice)
    return {
      sectionOf,
      relabelled: [],
      picture: (set, choice) => ids.reduce((pic, id) => vacate(pic, id, how(choice, id), takers[id], sectionOf), asIs(set)),
      moves: (set, choice, before, now, prev, prevSet) => {
        let moves = set.moves
        let at = prevSet.positions
        for (const id of ids) {
          const taker = takers[id]
          const steps = how(choice, id) === 'fill' && how(before, id) === 'fill'
          if (taker && (how(choice, id) === 'fill' || how(before, id) === 'fill')) moves = leaveMoves(moves, new Set([taker]), at)
          if (steps) {
            moves = renameInMoves(moves, { [id]: taker! })
            at = { ...at, [taker!]: at[id]! }
          } else moves = leaveMoves(moves, new Set([id]), at)
        }
        const takerIds = new Set(ids.map((id) => takers[id]).filter((t): t is string => !!t))
        return bendStops(moves, set, prevSet, now, prev, takerIds)
      },
      crewKey: (option, choices) => (option === 'hole' && choices.every((c) => c === 'hole') ? 'open' : 'gone'),
      crew: (key) =>
        key === 'open'
          ? show.performers.map((p) => (gone.has(p.id) ? { id: p.id, sectionId: p.sectionId, number: p.number, ...(p.label ? { label: p.label } : {}), vacant: true } : p))
          : show.performers.filter((p) => !gone.has(p.id)),
      gaps: (set, choice) => ({
        filled: 0,
        open: ids.flatMap((id) => {
          const c = how(choice, id)
          return c === 'hole' ? gapAt(set, id) : c === 'close' ? lonely(set, id) : gapAt(set, takers[id]!)
        }),
      }),
    }
  }

  if (situation.kind === 'join') {
    const { names, spots, sectionId: into, beside } = situation
    const fresh = names.map(() => newId('p'))
    const newcomers = new Set(fresh)
    const withNew: SectionOf = (id) => (newcomers.has(id) ? into : sectionOf(id))
    const buddies = buddiesFor(show, into, names.length)
    const besideId = beside ?? show.performers.find((p) => p.sectionId === into)?.id ?? show.performers[0]?.id
    const takes = (choice: Choice, k: number): PerformerId | undefined => (choice === 'spot' ? spots[k] : undefined)
    const refOf = (choice: Choice, k: number): PerformerId | undefined =>
      choice === 'beside' ? (k ? fresh[k - 1] : besideId) : k < buddies.length ? buddies[k] : (fresh[k - Math.max(1, buddies.length)] ?? besideId)
    return {
      sectionOf,
      relabelled: fresh,
      picture: (set, choice) => {
        let pic = asIs(set)
        fresh.forEach((id, k) => {
          const spot = takes(choice, k)
          pic = spot && pic.positions[spot] ? stepInto(pic, spot, id) : arrive(pic, id, refOf(choice, k), choice === 'beside' ? 'beside' : 'end', show, withNew)
        })
        return pic
      },
      moves: (set, choice, before, now, prev, prevSet) => {
        let moves = set.moves
        fresh.forEach((id, k) => {
          const spot = takes(choice, k)
          if (spot && takes(before, k) === spot) moves = renameInMoves(moves, { [spot]: id })
          else {
            if (spot) moves = leaveMoves(moves, new Set([spot]), prevSet.positions)
            const ref = refOf(choice, k)
            if (ref) moves = marchWith(moves, id, ref, now, prev, set.counts)
          }
        })
        return bendStops(moves, set, prevSet, now, prev, new Set(fresh))
      },
      crewKey: (option) => (option === 'spot' ? 'spot' : 'new'),
      crew: (key) => {
        const given = key === 'spot' ? new Map(spots.slice(0, names.length).map((s) => [s, show.performers.find((p) => p.id === s)!])) : new Map<Id, Performer>()
        const kept = show.performers.filter((p) => !given.has(p.id))
        const numbers = new Set(kept.filter((p) => p.sectionId === into).map((p) => p.number))
        const people = fresh.map((id, k): Performer => {
          const old = key === 'spot' ? given.get(spots[k] ?? '') : undefined
          const same = old?.sectionId === into
          let number = same ? old!.number : 1
          while (numbers.has(number)) number++
          numbers.add(number)
          return { id, sectionId: into, number, ...(same && old!.label ? { label: old!.label } : {}), ...(names[k]?.trim() ? { name: names[k]!.trim() } : {}) }
        })
        return sortPerformers(show.sections, [...kept, ...people])
      },
      gaps: (set, choice) => ({ open: [], filled: choice === 'spot' ? spots.slice(0, names.length).filter((s) => gapAt(set, s).length).length : 0 }),
    }
  }

  if (situation.kind === 'switch') {
    const { id, sectionId: into, spot } = situation
    const without = show.performers.filter((p) => p.id !== id)
    const buddy = buddiesFor({ ...show, performers: without }, into, 1)[0]
    const after: SectionOf = (p) => (p === id ? into : sectionOf(p === HELD ? id : p))
    return {
      sectionOf,
      relabelled: [id],
      picture: (set, choice) => {
        if (choice === 'stay') return asIs(set)
        // The nearest gap in the line is the one they have just made. Their old spot counts as taken until they stand
        // somewhere else, so a hole that was asked for is really there.
        if (choice === 'hole') return emptySpot(arrive(stepInto(asIs(set), id, HELD), id, buddy, 'end', show, after), HELD)
        const left = vacate(asIs(set), id, 'close', undefined, sectionOf)
        if (choice === 'spot' && spot) return stepInto(left, spot, id)
        return arrive(left, id, buddy, 'end', show, after)
      },
      moves: (set, choice, before, now, prev, prevSet) => {
        if (choice === 'stay' && before === 'stay') return set.moves
        let moves = leaveMoves(set.moves, new Set([id]), prevSet.positions)
        if (choice === 'spot' && before === 'spot' && spot) moves = renameInMoves(moves, { [spot]: id })
        else if (buddy && choice !== 'stay' && before !== 'stay') moves = marchWith(moves, id, buddy, now, prev, set.counts)
        return bendStops(moves, set, prevSet, now, prev, new Set([id]))
      },
      crewKey: (option) => (option === 'spot' ? 'spot' : 'moved'),
      crew: (key) => {
        const old = key === 'spot' ? show.performers.find((p) => p.id === spot) : undefined
        const moved = changeSection({ ...show, performers: show.performers.filter((p) => p !== old) }, [id], into).performers
        return old ? sortPerformers(show.sections, moved.map((p) => (p.id === id ? { ...p, number: old.number, ...(old.label ? { label: old.label } : {}) } : p))) : moved
      },
      gaps: (set, choice) => ({
        open: choice === 'stay' ? [] : choice === 'hole' ? gapAt(set, id) : lonely(set, id),
        filled: choice === 'spot' && spot ? gapAt(set, spot).length : 0,
      }),
    }
  }

  const { a, b } = situation
  const pair = { [a]: b, [b]: a }
  return {
    sectionOf,
    relabelled: [],
    picture: (set, choice) => (choice === 'trade' ? exchange(asIs(set), a, b) : asIs(set)),
    moves: (set, choice, before, _now, _prev, prevSet) =>
      // A path shaped for one person's walk only fits the other when both ends of it changed hands.
      choice === before ? (choice === 'trade' ? renameInMoves(set.moves, pair) : set.moves) : leaveMoves(set.moves, new Set([a, b]), prevSet.positions),
    crewKey: () => 'same',
    crew: () => show.performers,
    gaps: () => ({ open: [], filled: 0 }),
  }
}

// ───────────────────────── Leaving

const without = <T>(rec: Record<string, T>, id: string): Record<string, T> => {
  if (!(id in rec)) return rec
  const { [id]: _, ...rest } = rec
  return rest
}

const setSlots = (pic: Picture, form: Form, slots: (string | null)[], patch: Partial<Form> = {}): Picture => {
  const next = { ...form, ...patch, slots }
  const positions = { ...pic.positions }
  formSpots(next).forEach((p, i) => {
    if (slots[i]) positions[slots[i]!] = p
  })
  return { ...pic, positions, forms: slots.some((s) => s) ? pic.forms.map((f) => (f.id === form.id ? next : f)) : pic.forms.filter((f) => f.id !== form.id) }
}

/** Takes someone out of one set. */
function vacate(pic: Picture, id: PerformerId, choice: Choice, taker: PerformerId | undefined, sectionOf: SectionOf): Picture {
  if (!pic.positions[id]) return pic
  if (choice === 'fill' && taker) return stepInto(emptySpot(pic, taker, true), id, taker)
  if (choice !== 'close') return emptySpot(pic, id)
  const form = pic.forms.find((f) => f.slots.includes(id))
  if (form) return closeForm(pic, form, id)
  const place = placeOf(pic, id, sectionOf)
  const left = emptySpot(pic, id)
  if (atEdge(place)) return left
  if (place.kind === 'block') return shuffleUp(pic, left, [id, ...place.behind])
  if (place.kind === 'row') return place.closed ? spreadRing(pic, left, place, -1) : shuffleUp(pic, left, shorterSide(place))
  return left
}

/** Removes the person but leaves their slot open. `stay` keeps their position entry for someone who is about to move. */
function emptySpot(pic: Picture, id: PerformerId, stay = false): Picture {
  return {
    positions: stay ? pic.positions : without(pic.positions, id),
    facings: without(pic.facings, id),
    forms: pic.forms.map((f) => (f.slots.includes(id) ? { ...f, slots: f.slots.map((s) => (s === id ? null : s)) } : f)).filter((f) => f.slots.some((s) => s)),
  }
}

/** `who` takes over the spot, facing and place on the form that belonged to `from`. */
function stepInto(pic: Picture, from: PerformerId, who: PerformerId): Picture {
  const facings = without(without(pic.facings, who), from)
  const facing = pic.facings[from]
  return {
    positions: { ...without(pic.positions, from), [who]: pic.positions[from]! },
    facings: facing === undefined ? facings : { ...facings, [who]: facing },
    forms: pic.forms.map((f) => (f.slots.includes(from) ? { ...f, slots: f.slots.map((s) => (s === from ? who : s)) } : f)),
  }
}

function exchange(pic: Picture, a: PerformerId, b: PerformerId): Picture {
  const swap = (s: string | null): string | null => (s === a ? b : s === b ? a : s)
  const facings = without(without(pic.facings, a), b)
  if (pic.facings[a] !== undefined) facings[b] = pic.facings[a]!
  if (pic.facings[b] !== undefined) facings[a] = pic.facings[b]!
  return {
    positions: { ...pic.positions, [a]: pic.positions[b]!, [b]: pic.positions[a]! },
    facings,
    forms: pic.forms.map((f) => (f.slots.includes(a) || f.slots.includes(b) ? { ...f, slots: f.slots.map(swap) } : f)),
  }
}

function closeForm(pic: Picture, form: Form, id: PerformerId): Picture {
  const k = form.slots.indexOf(id)
  const left = { ...pic, positions: without(pic.positions, id), facings: without(pic.facings, id) }
  const slots = form.slots.slice()
  if (form.kind === 'block') {
    const files = blockFiles(form)
    if (slots.length > files) {
      // The file covers down: each person behind moves up one, and the gap ends at the back where nobody sees it.
      let hole = k
      for (let i = k + files; i < slots.length; i += files) {
        if (!slots[i]) continue
        slots[hole] = slots[i]!
        hole = i
      }
      slots[hole] = null
      while (slots.length > files && slots.at(-1) === null) slots.pop()
      return setSlots(left, form, slots)
    }
    const after = slots.slice(k + 1)
    const next = after.length <= k ? [...slots.slice(0, k), ...after, null] : [null, ...slots.slice(0, k), ...after]
    return setSlots(left, form, next)
  }
  const members = slots.map((s, i) => (s ? i : -1)).filter((i) => i >= 0)
  const atEnd = !isClosed(form) && (k === members[0] || k === members.at(-1))
  slots[k] = null
  // One fewer at the end of a line leaves the rest exactly where they were.
  return setSlots(left, form, atEnd ? slots : form.slots.filter((_, i) => i !== k))
}

/** From the empty spot out to the nearer end of the row. */
function shorterSide(row: Extract<Place, { kind: 'row' }>): PerformerId[] {
  const before = row.ids.slice(0, row.at + 1).reverse()
  const after = row.ids.slice(row.at)
  if (before.length !== after.length) return before.length < after.length ? before : after
  // Even sides: always pick the same people, so the next set closes the same way.
  return before.at(-1)! > after.at(-1)! ? before : after
}

/** Everyone in the chain takes the spot of the person ahead; the first spot in the chain is the empty one. */
function shuffleUp(before: Picture, pic: Picture, chain: PerformerId[]): Picture {
  const positions = { ...pic.positions }
  for (let i = 1; i < chain.length; i++) positions[chain[i]!] = before.positions[chain[i - 1]!]!
  return { ...pic, positions }
}

/** Evens out a ring after one person leaves (-1) or before one joins (+1). The far side stays still. */
function spreadRing(before: Picture, pic: Picture, ring: Extract<Place, { kind: 'row' }>, change: 1 | -1, joiner?: PerformerId): Picture {
  const order = [...ring.ids.slice(ring.at), ...ring.ids.slice(0, ring.at)]
  const track = makeTrack([...order, order[0]!].map((id) => before.positions[id]!))
  const positions = { ...pic.positions }
  if (change < 0) {
    const gap = track.total / (order.length - 1)
    order.slice(1).forEach((id, i) => (positions[id] = trackAt(track, gap * (i + 0.5))))
  } else {
    // The new person stands just after order[0].
    const gap = track.total / (order.length + 1)
    const all = [order[0]!, joiner!, ...order.slice(1)]
    const start = track.lengths[1]! / 2 - gap
    all.forEach((id, i) => (positions[id] = trackAt(track, (start + gap * i + track.total) % track.total)))
  }
  return { ...pic, positions }
}

// ───────────────────────── Joining

const spotIsClear = (pic: Picture, p: Pt, gap: number, show: Show): boolean => {
  if (!onField(p, show.field)) return false
  const room = Math.max(1.4, Math.min(2, gap * 0.8))
  for (const id in pic.positions) if (dist(pic.positions[id]!, p) < room - 1e-6) return false
  return true
}

/** Stands a new person in one set, using `ref` to find where they belong. */
function arrive(pic: Picture, id: PerformerId, ref: PerformerId | undefined, how: 'end' | 'beside', show: Show, sectionOf: SectionOf): Picture {
  const at = ref ? pic.positions[ref] : undefined
  if (!ref || !at) return { ...pic, positions: { ...pic.positions, [id]: roomNear(pic, { x: 0, y: 4 }, 2, show) } }
  const facing = pic.facings[ref]
  const faced: Picture = facing === undefined ? pic : { ...pic, facings: { ...pic.facings, [id]: facing } }
  const form = pic.forms.find((f) => f.slots.includes(ref))
  const placed = form ? joinForm(faced, form, id, ref, how, show) : joinLoose(faced, id, ref, how, show, sectionOf)
  if (placed) return placed
  return { ...faced, positions: { ...pic.positions, [id]: roomNear(pic, at, 2, show) } }
}

function joinLoose(pic: Picture, id: PerformerId, ref: PerformerId, how: 'end' | 'beside', show: Show, sectionOf: SectionOf): Picture | null {
  const place = placeOf(pic, ref, sectionOf)
  const pos = pic.positions
  const stand = (p: Pt): Picture => ({ ...pic, positions: { ...pos, [id]: p } })
  if (place.kind === 'apart') return null
  if (place.kind === 'block') {
    const last = place.behind.at(-1) ?? ref
    const ahead = place.behind.length > 1 ? place.behind.at(-2)! : place.behind.length ? ref : place.ahead[0]
    if (!ahead) return null
    const p = beyond(pos[last]!, pos[ahead]!)
    return spotIsClear(pic, p, place.gap, show) ? stand(p) : null
  }
  if (place.closed) return spreadRing(pic, pic, place, 1, id)
  const toStart = place.ids.slice(0, place.at + 1).reverse()
  const toEnd = place.ids.slice(place.at)
  const sides = toStart.length < toEnd.length || (toStart.length === toEnd.length && toStart.at(-1)! > toEnd.at(-1)!) ? [toStart, toEnd] : [toEnd, toStart]
  for (const side of sides) {
    const row = side === toEnd ? place.ids : place.ids.slice().reverse()
    const [end, inner, third] = [row.at(-1)!, row.at(-2)!, row.at(-3)]
    const p = beyond(pos[end]!, pos[inner]!, third ? pos[third] : undefined)
    if (!spotIsClear(pic, p, place.gap, show)) continue
    if (how === 'end' || side.length === 1) return stand(p)
    // Open up: everyone from the neighbour outward moves out one place.
    const positions = { ...pos, [id]: pos[side[1]!]! }
    for (let i = 1; i < side.length; i++) positions[side[i]!] = i + 1 < side.length ? pos[side[i + 1]!]! : p
    return { ...pic, positions }
  }
  return null
}

/** The next spot past the end of a line, carrying on its curve. */
function beyond(end: Pt, inner: Pt, third?: Pt): Pt {
  const step = { x: end.x - inner.x, y: end.y - inner.y }
  if (!third) return { x: end.x + step.x, y: end.y + step.y }
  const turn = turnBetween(headingOf(inner.x - third.x, inner.y - third.y), headingOf(step.x, step.y))
  // Headings grow counter-clockwise as drawn, rotate() turns clockwise.
  const next = rotate(step, { x: 0, y: 0 }, Math.abs(turn) > 38 ? 0 : -turn)
  return { x: end.x + next.x, y: end.y + next.y }
}

/** The closest open ground: beside first, then behind, then in front, widening until something is free. */
function roomNear(pic: Picture, at: Pt, gap: number, show: Show): Pt {
  for (let r = gap; r < 60; r += gap / 2)
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]] as const) {
      const p = { x: at.x + dx * r, y: at.y + dy * r }
      if (spotIsClear(pic, p, gap, show)) return p
    }
  return at
}

function joinForm(pic: Picture, form: Form, id: PerformerId, ref: PerformerId, how: 'end' | 'beside', show: Show): Picture | null {
  const slots = form.slots
  const k = slots.indexOf(ref)
  if (form.kind === 'block') return joinBlock(pic, form, id, k, show)
  // A gap that is already there costs nobody anything.
  const open = slots.map((s, i) => (s ? -1 : i)).filter((i) => i >= 0 && (how === 'end' || Math.abs(i - k) === 1)).sort((a, b) => Math.abs(a - k) - Math.abs(b - k))[0]
  if (open !== undefined) return setSlots(pic, form, slots.map((s, i) => (i === open ? id : s)))
  const n = slots.length
  const nearStart = k < n - 1 - k
  if (!isClosed(form) && ['line', 'arc', 'freehand'].includes(form.kind) && n > 1) {
    // Let the line grow by one interval at its nearer end, so the spacing stays the same and few people move.
    for (const start of [nearStart, !nearStart]) {
      const points = growForm(form, formInterval(form), start)
      const at = how === 'end' ? (start ? 0 : n) : start ? k : k + 1
      const tip = formSpots({ ...form, points, slots: [...slots, null] })[start ? 0 : n]!
      if (spotIsClear(pic, tip, formInterval(form), show)) return setSlots(pic, form, [...slots.slice(0, at), id, ...slots.slice(at)], { points })
    }
  }
  const at = how === 'end' && !isClosed(form) ? (nearStart ? 0 : n) : k + 1
  return setSlots(pic, form, [...slots.slice(0, at), id, ...slots.slice(at)])
}

function growForm(form: Form, gap: number, atStart: boolean): Pt[] {
  const points = form.points.slice()
  if (form.kind === 'arc') {
    const [a, m, b] = [points[0]!, points[1]!, points[2]!]
    const c = circleThrough(a, m, b)
    if (c && c.radius < 2000) {
      const degrees = (gap / c.radius) * (180 / Math.PI)
      const [tip, other] = atStart ? [a, b] : [b, a]
      // Turn whichever way takes the tip farther from the middle of the arc.
      const out = [1, -1].map((s) => rotate(tip, c.center, s * degrees)).sort((p, q) => dist(q, m) - dist(p, m))
      const pick = dist(out[0]!, other) > 1 ? out[0]! : out[1]!
      points[atStart ? 0 : 2] = pick
      return points
    }
  }
  const [tip, inner] = atStart ? [points[0]!, points[1]!] : [points.at(-1)!, points.at(-2)!]
  const d = dist(tip, inner) || 1
  const next = lerp(inner, tip, (d + gap) / d)
  if (form.kind === 'freehand') return atStart ? [next, ...points] : [...points, next]
  points[atStart ? 0 : points.length - 1] = next
  return points
}

/** Blocks take new people at the back, as close as possible to the file asked for. */
function joinBlock(pic: Picture, form: Form, id: PerformerId, k: number, show: Show): Picture | null {
  const files = blockFiles(form)
  const file = k % files
  const single = form.slots.length <= files
  if (single) {
    const at = k < form.slots.length / 2 ? 0 : form.slots.length
    const gap = formInterval(form)
    const spots = formSpots(form)
    const [a, b] = [form.points[0]!, form.points[1]!]
    const d = dist(a, b) || 1
    const back = { x: ((b.x - a.x) / d) * gap, y: ((b.y - a.y) / d) * gap }
    const points = at === 0 ? form.points.map((p) => ({ x: p.x - back.x, y: p.y - back.y })) : form.points
    const tip = at === 0 ? { x: spots[0]!.x - back.x, y: spots[0]!.y - back.y } : { x: spots.at(-1)!.x + back.x, y: spots.at(-1)!.y + back.y }
    if (!spotIsClear(pic, tip, gap, show)) return null
    return setSlots(pic, form, [...form.slots.slice(0, at), id, ...form.slots.slice(at)], { points, files: files + 1, fileGap: gap })
  }
  const rows = Math.ceil(form.slots.length / files)
  // One spare row lets a full block grow backwards.
  const padded = [...form.slots, ...new Array<null>(files * (rows + 1) - form.slots.length).fill(null)]
  const spots = formSpots({ ...form, slots: padded })
  const choices = padded
    .map((s, i) => ({ s, i, row: Math.floor(i / files), cost: Math.abs((i % files) - file) + Math.floor(i / files) * 0.5 }))
    .filter((c) => c.s === null && (c.row < rows || !padded.slice(0, files * rows).includes(null)))
    .sort((a, b) => a.cost - b.cost)
  for (const c of choices) {
    if (!spotIsClear(pic, spots[c.i]!, formInterval(form), show)) continue
    const slots = padded.slice(0, Math.max(form.slots.length, c.i + 1))
    slots[c.i] = id
    return setSlots(pic, form, slots)
  }
  return null
}

// ───────────────────────── Moves

const renameInMoves = (moves: Move[], names: Record<PerformerId, PerformerId>): Move[] =>
  moves.map((m) => {
    if (!m.performerIds.some((id) => names[id])) return m
    const next = { ...m, performerIds: m.performerIds.map((id) => names[id] ?? id) }
    if (next.kind === 'waypoints') next.stops = Object.fromEntries(Object.entries(next.stops).map(([id, stops]) => [names[id] ?? id, stops]))
    return next
  })

/** Gives a new person the same kind of trip as the person they stand by. */
function marchWith(moves: Move[], id: PerformerId, ref: PerformerId, now: Picture, prev: Picture, counts: number): Move[] {
  const move = moves.find((m) => m.performerIds.includes(ref))
  const from = prev.positions[id]
  const refFrom = prev.positions[ref]
  const refTo = now.positions[ref]
  const to = now.positions[id]
  if (!move || !from || !to || !refFrom || !refTo) return moves
  const swap = (next: Move): Move[] => moves.map((m) => (m === move ? next : m))
  const k = move.performerIds.indexOf(ref)
  if (move.kind === 'follow') {
    const ahead = prev.positions[move.performerIds[k - 1] ?? '']
    const behind = prev.positions[move.performerIds[k + 1] ?? '']
    const trails = behind ? dist(from, behind) <= dist(refFrom, behind) : !ahead || dist(from, ahead) >= dist(refFrom, ahead)
    // Nobody can be put in front of the leader: the path was drawn from the leader's feet.
    if (!trails && k === 0) return moves
    const at = trails ? k + 1 : k
    return swap({ ...move, performerIds: [...move.performerIds.slice(0, at), id, ...move.performerIds.slice(at)] })
  }
  const ids = [...move.performerIds.slice(0, k + 1), id, ...move.performerIds.slice(k + 1)]
  if (move.kind !== 'waypoints') return swap({ ...move, performerIds: ids })
  const stops = (move.stops[ref] ?? []).map((s) => {
    const u = s.count / Math.max(1, counts)
    return { count: s.count, at: { x: s.at.x + (from.x - refFrom.x) * (1 - u) + (to.x - refTo.x) * u, y: s.at.y + (from.y - refFrom.y) * (1 - u) + (to.y - refTo.y) * u } }
  })
  return swap({ ...move, performerIds: ids, stops: { ...move.stops, [id]: stops } })
}

/** Mid-move spots slide along with people whose dots shifted, so nobody doubles back to an old mark. */
function bendStops(moves: Move[], set: DrillSet, prevSet: DrillSet, now: Picture, prev: Picture, skip: ReadonlySet<PerformerId>): Move[] {
  if (!moves.some((m) => m.kind === 'waypoints')) return moves
  const drift = (was: Pt | undefined, is: Pt | undefined): Pt => (was && is ? { x: is.x - was.x, y: is.y - was.y } : { x: 0, y: 0 })
  return moves.map((m) => {
    if (m.kind !== 'waypoints') return m
    let touched = false
    const stops = { ...m.stops }
    for (const id of m.performerIds) {
      if (skip.has(id) || !stops[id]) continue
      const a = drift(prevSet.positions[id], prev.positions[id])
      const b = drift(set.positions[id], now.positions[id])
      if (Math.hypot(a.x, a.y) + Math.hypot(b.x, b.y) < 1e-6) continue
      touched = true
      stops[id] = stops[id]!.map((s) => {
        const u = s.count / Math.max(1, set.counts)
        return { count: s.count, at: { x: s.at.x + a.x * (1 - u) + b.x * u, y: s.at.y + a.y * (1 - u) + b.y * u } }
      })
    }
    return touched ? { ...m, stops } : m
  })
}

// ───────────────────────── Who could step in

export interface Standing {
  id: PerformerId
  /** Sets where they stand at an end or in the back, so few would notice the spot empty. */
  edge: number
  /** Sets where they stand alone: a solo, most likely. */
  alone: number
}

/** Everyone in a section, easiest to spare first. */
export function sparePeople(show: Show, sectionId: Id, not: ReadonlySet<PerformerId> = new Set()): Standing[] {
  const sectionOf = sectionLookup(show)
  return show.performers
    .filter((p) => p.sectionId === sectionId && !p.vacant && !not.has(p.id))
    .map((p) => {
      let edge = 0
      let alone = 0
      for (const set of show.sets) {
        const place = placeOf(set, p.id, sectionOf)
        if (atEdge(place)) edge++
        else if (place.kind === 'apart' && place.nearest > ALONE) alone++
      }
      return { id: p.id, edge, alone, featured: /\b(solo|feature)/i.test(p.notes ?? '') ? 1 : 0, number: p.number }
    })
    .sort((a, b) => a.featured - b.featured || b.edge - b.alone * 2 - (a.edge - a.alone * 2) || b.number - a.number)
    .map(({ id, edge, alone }) => ({ id, edge, alone }))
}

/** Who should take each empty spot: the easiest people to spare, matched so nobody's dots change more than needed. */
export function suggestTakers(show: Show, leavers: PerformerId[]): Record<PerformerId, PerformerId> {
  const gone = new Set(leavers)
  const out: Record<PerformerId, PerformerId> = {}
  const bySection = new Map<Id, PerformerId[]>()
  for (const p of show.performers) if (gone.has(p.id)) bySection.set(p.sectionId, [...(bySection.get(p.sectionId) ?? []), p.id])
  for (const [section, ids] of bySection) {
    const spare = sparePeople(show, section, gone).slice(0, ids.length)
    const n = Math.max(spare.length, ids.length)
    const cost = new Float64Array(n * n)
    ids.forEach((id, i) => spare.forEach((s, j) => (cost[i * n + j] = show.sets.reduce((sum, set) => sum + dist(set.positions[id]!, set.positions[s.id]!), 0))))
    solveAssignment(cost, n).forEach((j, i) => {
      if (ids[i] && spare[j]) out[ids[i]!] = spare[j]!.id
    })
  }
  return out
}

/** Whose lines new people should join, one per new person, starting with whoever stands at an open end most. */
function buddiesFor(show: Show, sectionId: Id, count: number): PerformerId[] {
  let list = sparePeople(show, sectionId)
  if (!list.length) {
    const family = show.sections.find((s) => s.id === sectionId)?.family
    const kin = show.sections.find((s) => s.id !== sectionId && s.family === family && show.performers.some((p) => p.sectionId === s.id && !p.vacant))
    list = kin ? sparePeople(show, kin.id) : show.performers.slice(0, 1).map((p) => ({ id: p.id, edge: 0, alone: 0 }))
  }
  const useful = list.filter((s) => s.edge >= Math.max(1, show.sets.length * 0.4))
  return (useful.length ? useful : list.slice(0, 1)).slice(0, count).map((s) => s.id)
}

// ───────────────────────── Counting the cost

const realProblems = (show: Show, index: number, vacant: ReadonlySet<PerformerId>): Problem[] =>
  problemsInto(show, index).filter((p) => {
    const people = p.performerIds.filter((id) => !vacant.has(id)).length
    return people >= (p.kind === 'collision' || p.kind === 'sameSpot' ? 2 : 1)
  })

const keyOf = (p: Problem): string => `${p.kind}:${p.setIndex}:${p.performerIds.slice().sort().join()}`

function compareProblems(before: Problem[], after: Problem[], near: number): { introduced: Problem[]; solved: Problem[] } {
  const was = new Set(before.map(keyOf))
  const is = new Set(after.map(keyOf))
  const introduced = after.filter((p) => !was.has(keyOf(p)))
  const solved = before.filter((p) => !is.has(keyOf(p)))
  // The same trouble in the same place under another name was neither caused nor cured by the rewrite.
  for (let i = introduced.length - 1; i >= 0; i--) {
    const twin = solved.findIndex((s) => s.kind === introduced[i]!.kind && dist(s.at, introduced[i]!.at) < near)
    if (twin < 0) continue
    solved.splice(twin, 1)
    introduced.splice(i, 1)
  }
  return { introduced, solved }
}

const vacancies = (show: Show): Set<PerformerId> => new Set(show.performers.filter((p) => p.vacant).map((p) => p.id))

function measure(old: Show, show: Show, option: Option, choices: Choice[], engine: Engine, before: Problem[][]): RewritePlan {
  const vacantBefore = vacancies(old)
  const vacantAfter = vacancies(show)
  const here = show.performers.filter((p) => !p.vacant)
  const known = new Set(old.performers.map((p) => p.id))
  const cards = new Set<PerformerId>(engine.relabelled)
  const sets = show.sets.map((set, index): SetPlan => {
    const was = old.sets[index]!
    const moves: DotMove[] = []
    let changed = 0
    if (set !== was || here.length !== old.performers.length) {
      for (const p of here) {
        const to = set.positions[p.id]!
        const from = was.positions[p.id] ?? null
        const shift = from ? dist(from, to) : 0
        if (from && shift <= TOLERANCE) continue
        moves.push({ id: p.id, from, to, shift })
        cards.add(p.id)
        if (known.has(p.id)) changed++
      }
      for (const p of old.performers) if (!vacantBefore.has(p.id) && (!set.positions[p.id] || vacantAfter.has(p.id))) moves.push({ id: p.id, from: was.positions[p.id]!, to: null, shift: 0 })
    }
    moves.sort((a, b) => b.shift - a.shift)
    const { open, filled } = engine.gaps(was, choices[index]!)
    return {
      setId: set.id,
      index,
      choice: choices[index]!,
      moves,
      changed,
      largestShift: moves.reduce((m, v) => Math.max(m, v.shift), 0),
      // Two people trading on both ends of a move walk the very same two paths; only which clash gets named can differ.
      ...compareProblems(before[index]!, realProblems(show, index, vacantAfter), choices[index] === 'trade' && choices[index - 1] === 'trade' ? Infinity : 1.5),
      // A spot with somebody standing on it is no gap, whoever they are.
      gaps: open.filter((p) => !here.some((q) => dist(set.positions[q.id]!, p) < 1)),
      filled,
    }
  })
  const plan: RewritePlan = {
    option,
    show,
    sets,
    people: here.filter((p) => cards.has(p.id)).map((p) => p.id),
    newDots: sets.reduce((n, s) => n + s.changed, 0),
    setsTouched: sets.filter((s) => s.changed > 0).length,
    largestShift: Math.max(0, ...sets.map((s) => s.largestShift)),
    introduced: sets.reduce((n, s) => n + s.introduced.length, 0),
    solved: sets.reduce((n, s) => n + s.solved.length, 0),
    gapSets: sets.filter((s) => s.gaps.length > 0).length,
    score: 0,
  }
  plan.score = scorePlan(plan, old, show, engine)
  return plan
}

const weigh = (problems: Problem[]): number => problems.reduce((sum, p) => sum + (p.level === 'stop' ? 6 : 2), 0)

/**
 * What a plan costs the band, in "new dots learned". One completely new dot is 1.
 *   a shifted dot       0.2 for relearning it at all, up to 1 when it moves eight steps or more
 *   a new card          1 per person: printing it, handing it over, telling them
 *   a gap that shows    10 per set: the audience sees it every time, while a small shift is mostly dressing the line
 *   problems            6 each when it cannot be marched, 2 when it is worth a look, net of the ones that go away;
 *                       a set that ends up cleaner than before earns back half
 *   the wrong crowd     1 per set in which someone stands far from their new section
 */
function scorePlan(plan: RewritePlan, old: Show, show: Show, engine: Engine): number {
  let score = plan.people.length
  for (const set of plan.sets) {
    for (const m of set.moves) if (m.from && m.to) score += 0.2 + 0.8 * Math.min(1, m.shift / 8)
    score += 10 * (set.gaps.length - set.filled)
    const net = weigh(set.introduced) - weigh(set.solved)
    score += net > 0 ? net : net / 2
  }
  if (plan.option === 'stay') score += setsApart(old, show, engine.relabelled[0]!)
  return score
}

/** Sets in which someone stands more than eight steps from everyone who plays what they now play. */
export function setsApart(old: Show, show: Show, id: PerformerId): number {
  const section = show.performers.find((p) => p.id === id)?.sectionId
  const mates = old.performers.filter((p) => p.sectionId === section && p.id !== id && !p.vacant)
  if (!mates.length) return 0
  return show.sets.filter((s) => mates.every((m) => !s.positions[m.id] || dist(s.positions[m.id]!, s.positions[id]!) > 8)).length
}

// ───────────────────────── In words

const steps = (v: number): string => stepsWords(Math.round(v * 4) / 4)

/** "4 people get new dots in 6 sets" */
export function costInWords(plan: RewritePlan, situation: Situation): string {
  if (!plan.newDots) return situation.kind === 'join' ? 'Nobody else gets new dots' : 'Nobody gets new dots'
  const who = new Set(plan.sets.flatMap((s) => s.moves.filter((m) => m.from && m.to).map((m) => m.id))).size
  return who === 1 ? `One person, ${plural(plan.setsTouched, 'set')}` : `${who} ${situation.kind === 'join' ? 'others' : 'people'} get new dots in ${plural(plan.setsTouched, 'set')}`
}

/** The side effects worth knowing before choosing. */
export function sideEffects(plan: RewritePlan): { text: string; tone: 'plain' | 'warn' | 'good' }[] {
  const out: { text: string; tone: 'plain' | 'warn' | 'good' }[] = []
  if (plan.newDots) out.push({ text: `Largest shift ${steps(plan.largestShift)}`, tone: 'plain' })
  if (plan.gapSets) out.push({ text: `Gap shows in ${plural(plan.gapSets, 'set')}`, tone: 'warn' })
  // A small shift often trades one problem for its neighbour, so only the balance says whether the show got worse.
  const net = plan.introduced - plan.solved
  if (net > 0) out.push({ text: `${net} more ${net === 1 ? 'problem' : 'problems'}`, tone: 'warn' })
  if (net < 0) out.push({ text: `${-net} fewer ${net === -1 ? 'problem' : 'problems'}`, tone: 'good' })
  return out
}

export interface Advice { option: Option; reason: string }

/** Picks the cheapest plan and says why in one or two sentences. */
export function recommend(show: Show, situation: Situation, plans: RewritePlan[]): Advice | null {
  if (!plans.length) return null
  const total = show.sets.length
  const nameOf = (id: PerformerId | undefined): string => {
    const p = show.performers.find((q) => q.id === id)
    return p ? labelOf(show, p) : 'They'
  }
  if (situation.kind === 'trade') return { option: 'all', reason: 'Each of them walks a path that already works, so no steps get bigger.' }
  const best = plans.reduce((a, b) => (b.score < a.score - 1e-9 ? b : a))
  const say = (reason: string): Advice => ({ option: best.option, reason })
  const only = situation.kind === 'leave' && situation.ids.length === 1
  const leaver = situation.kind === 'leave' ? (only ? nameOf(situation.ids[0]) : 'They') : ''
  const quiet = situation.kind === 'leave' ? plans.find((p) => p.option === 'hole') : undefined
  const hidden = quiet ? total - quiet.gapSets : 0

  switch (best.option) {
    case 'fill': {
      const takers = situation.kind === 'leave' ? Object.values(situation.takers) : []
      if (takers.length !== 1) return say(`Only ${plural(takers.length, 'person', 'people')} learn new dots. Everyone else keeps the card they have.`)
      const edge = total - best.gapSets
      const who = nameOf(takers[0])
      return say(`Only ${who} learns new dots; everyone else keeps their card.${edge * 2 >= total ? ` ${who} stands at an end or in the back in ${edge === total ? 'every set' : `${edge} of ${total} sets`}, so the spot they leave hardly shows.` : ''}`)
    }
    case 'close':
      if (situation.kind === 'switch') return say(`They would stand far from their new section otherwise, and closing up behind them is cheap.`)
      if (!best.newDots) return say(`${leaver} ${only ? 'stands' : 'stand'} at an end or in the back in every set, so nobody has to move.`)
      return say(`${hidden ? `${leaver} ${only ? 'is' : 'are'} at an end or in the back in ${hidden} of ${total} sets. ` : ''}Closing the rest moves nobody more than ${steps(best.largestShift)}.`)
    case 'hole':
      if (situation.kind === 'switch') return say('Their old spot hardly shows, and nobody else has to move.')
      if (best.gapSets * 2 >= total) {
        const close = plans.find((p) => p.option === 'close')
        return say(`Every way costs something here. The gap shows in ${best.gapSets === total ? 'every set' : `${best.gapSets} of ${total} sets`}, but closing it gives ${plural(close?.people.length ?? 0, 'person', 'people')} new dots.`)
      }
      return say(best.gapSets ? `The gap shows in only ${plural(best.gapSets, 'set')}, and closing it would mean new cards for more people than it is worth.` : `${leaver} ${only ? 'stands' : 'stand'} at an end or in the back in every set, so nobody has to move and the spot stays ready for someone new.`)
    case 'spot':
      return say('It fills a hole that is already there, and nobody else has to move.')
    case 'end':
      return say(best.newDots ? 'It moves the fewest people and keeps every interval as it was.' : 'They fall in at the open end of the line, so nobody else has to move.')
    case 'beside':
      return say('The line opens up around them without causing new problems.')
    case 'stay':
      return say('The dots are the same, so the only new thing to learn is the music.')
    default:
      return say('')
  }
}

/** "T7 leaves". Used for the undo list and window title. */
export function describeSituation(show: Show, situation: Situation, tense: 'now' | 'past' = 'now'): string {
  const by = new Map(show.performers.map((p) => [p.id, p]))
  const name = (id: PerformerId): string => (by.get(id) ? labelOf(show, by.get(id)!) : '?')
  const list = (ids: PerformerId[]): string => (ids.length <= 3 ? listWords(ids.map(name)) : peopleWords(show, ids))
  const section = (id: Id): string => `the ${sectionNoun(show.sections.find((s) => s.id === id)?.name ?? 'section', 2)}`
  const past = tense === 'past'
  switch (situation.kind) {
    case 'leave':
      return `${list(situation.ids)} ${past ? 'left' : situation.ids.length > 1 ? 'leave' : 'leaves'}`
    case 'join': {
      const who = situation.names.length > 1 ? `${situation.names.length} people` : situation.names[0]?.trim() || 'someone'
      return `${who} ${past ? 'joined' : situation.names.length > 1 ? 'join' : 'joins'} ${section(situation.sectionId)}`
    }
    case 'switch':
      return `${name(situation.id)} ${past ? 'moved' : 'moves'} to ${section(situation.sectionId)}`
    case 'trade':
      return `${name(situation.a)} and ${name(situation.b)} ${past ? 'traded' : 'trade'} spots`
  }
}
