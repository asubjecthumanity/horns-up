/**
 * Repairs the app can offer for a problem. Each one is tried on a copy of the show first and only offered when it
 * clears trouble without causing any, so taking every offer in turn can only make a show easier to march.
 */
import { reassignSet, type AssignMode, type ReassignOptions } from './assign'
import { loadOf, setTiming } from './arrange'
import { problemsInto, strideOf, type Problem, type ProblemKind } from './checks'
import { resizeSet } from './counts'
import { formMembers } from './forms'
import { dist } from './geometry'
import { onField } from './lines'
import { compileShow } from './motion'
import { SHAPED } from './moves'
import * as ops from './ops'
import type { PerformerId, Pt, Section, Show } from './types'
import { labelWords, plural, stepsWords } from './words'

export interface Fix {
  label: string
  /** What Undo calls it. */
  undo: string
  result: Show
  /** Said once it is done, when something else changed too. */
  done?: string
  /** What Check would say before and after, for repairs that move many people. */
  change?: string
  /** What the repair does to the picture and to people's dots. */
  how?: string
  /** How many of the problems it was offered for would still be there. */
  left: number
}

// ───────────────────────── Before and after

type Trouble = 'pairs' | 'steps' | 'spots' | 'field' | 'props'
const TROUBLE: Record<ProblemKind, Trouble> = { collision: 'pairs', bigStep: 'steps', tooFast: 'steps', sameSpot: 'spots', offField: 'field', prop: 'props' }
const KINDS: Trouble[] = ['pairs', 'steps', 'spots', 'field', 'props']

type Tally = Record<Trouble, number> & {
  all: number
  /** Things that cannot be marched count for much more. */
  weight: number
}

function tally(show: Show, index: number): Tally {
  const out: Tally = { pairs: 0, steps: 0, spots: 0, field: 0, props: 0, all: 0, weight: 0 }
  for (const p of problemsInto(show, index)) {
    out[TROUBLE[p.kind]]++
    out.all++
    out.weight += p.level === 'stop' ? 4 : 1
  }
  return out
}

/** A change to one set also changes the walk out of it, so the set after is always weighed too. */
const around = (show: Show, index: number): [Tally, Tally] => [tally(show, index), tally(show, index + 1)]

/** The small repairs: this problem goes away and nothing of any kind gets worse. */
function clears(show: Show, result: Show, list: Problem[]): boolean {
  const index = list[0]!.setIndex
  const still = new Set(problemsInto(result, index).map((p) => p.key))
  if (list.some((p) => still.has(p.key))) return false
  const [was, is] = [around(show, index), around(result, index)]
  return is[0].all < was[0].all && is.every((t, i) => t.weight <= was[i]!.weight && KINDS.every((k) => t[k] <= was[i]![k]))
}

const left = (n: number): string => (n ? String(n) : 'none')
const SAY: Record<Trouble, (was: number, is: number) => string> = {
  pairs: (was, is) => `${plural(was, 'pair')} too close now, ${left(is)} after`,
  steps: (was, is) => `${plural(was, 'big step')} now, ${left(is)} after`,
  spots: (was, is) => `${plural(was, 'shared spot')} now, ${left(is)} after`,
  field: (was, is) => `${plural(was, 'person', 'people')} off the field now, ${left(is)} after`,
  props: (was, is) => `${plural(was, 'prop')} in the way now, ${left(is)} after`,
}

/** "58 pairs too close now, none after. 25 big steps now, 6 after." What it was offered for comes first. */
function changeWords(show: Show, result: Show, index: number, first: Trouble): string {
  const [was, is] = [around(show, index), around(result, index)]
  const said = [first, ...KINDS.filter((k) => k !== first)].filter((k) => was[0][k] !== is[0][k]).map((k) => SAY[k](was[0][k], is[0][k]))
  if (was[1].all !== is[1].all) said.push(`Set ${show.sets[index + 1]!.name} has ${plural(was[1].all, 'problem')} now, ${left(is[1].all)} after`)
  return `${said.join('. ')}.`
}

// ───────────────────────── Small repairs

/** Two people from one section take each other's spots. */
function tradeTwo(show: Show, p: Problem): Fix | null {
  const [a, b] = p.performerIds as [PerformerId, PerformerId]
  const free = new Map(freeToTrade(show, p.setIndex).map((q) => [q.id, q.sectionId]))
  if (!free.has(a) || free.get(a) !== free.get(b)) return null
  for (const onward of [false, true]) {
    const result = ops.carryOn(show, ops.swapPerformers(show, p.setIndex, a, b, onward))
    if (clears(show, result, [p])) return { label: `${labelWords(show, [a, b])} trade spots`, undo: 'Trade spots', result, left: 0, ...(onward ? { done: 'They keep the trade in every set after this one.' } : {}) }
  }
  return null
}

/** One person waits, or gets there early, so two paths no longer meet. */
function stagger(show: Show, p: Problem): Fix | null {
  const i = p.setIndex
  const set = show.sets[i]!
  for (const key of ['delay', 'early'] as const)
    for (let by = 1; by <= Math.min(4, set.counts / 2); by++)
      for (const id of p.performerIds) {
        if (set.moves.some((m) => m.performerIds.includes(id) && (m.kind === 'gate' || m.kind === 'follow'))) continue
        const result = setTiming(show, i, [id], { [key]: by })
        if (clears(show, result, [p]))
          return { label: `${labelWords(show, [id])} ${key === 'delay' ? `waits ${plural(by, 'count')}` : `arrives ${plural(by, 'count')} early`}`, undo: key === 'delay' ? 'Wait' : 'Arrive early', result, left: 0 }
      }
  return null
}

/** Farther than this and it is a new dot, not a repair. */
const ASIDE = 4

/** The nearest open ground, with a normal interval to everyone. */
function clearGround(show: Show, spots: Record<PerformerId, Pt>, id: PerformerId): Pt | null {
  const from = spots[id]!
  for (let r = 2; r <= ASIDE; r += 0.5)
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]] as const) {
      const p = { x: from.x + dx * r, y: from.y + dy * r }
      if (onField(p, show.field) && Object.entries(spots).every(([other, q]) => other === id || dist(p, q) >= 1.95)) return p
    }
  return null
}

/** One person keeps each crowded spot and the others step aside. Nobody is pulled off a shape. */
function stepAside(show: Show, list: Problem[]): Fix | null {
  const index = list[0]!.setIndex
  const set = show.sets[index]!
  const onShape = new Set(set.forms.flatMap(formMembers))
  const spots = { ...set.positions }
  const moved: PerformerId[] = []
  for (const p of list) {
    const holds = p.performerIds.find((id) => onShape.has(id)) ?? p.performerIds[0]!
    for (const id of p.performerIds) {
      if (id === holds) continue
      const to = onShape.has(id) ? null : clearGround(show, spots, id)
      if (!to) return null
      spots[id] = to
      moved.push(id)
    }
  }
  const result = ops.carryOn(show, ops.setPositions(show, index, spots))
  if (!clears(show, result, list)) return null
  const far = Math.max(...moved.map((id) => dist(set.positions[id]!, spots[id]!)))
  return { label: `Move ${moved.length > 3 ? `${moved.length} people` : labelWords(show, moved)} ${stepsWords(Math.round(far * 2) / 2)} over`, undo: 'Move', result, left: 0 }
}

/** How far to slide something so it lies between two lines, or null when it is too long to fit. */
const slideInto = (values: number[], low: number, high: number): number | null => {
  const [a, b] = [Math.min(...values), Math.max(...values)]
  return b - a > high - low ? null : a < low ? low - a : b > high ? high - b : 0
}

/** Slides people back inside the lines. Someone on a shape brings the whole shape along. */
function ontoField(show: Show, list: Problem[]): Fix | null {
  const { field } = show
  const index = list[0]!.setIndex
  const set = show.sets[index]!
  const half = field.width / 2 + field.endZone
  const done = new Set<PerformerId>()
  let result = show
  for (const id of list.flatMap((p) => p.performerIds)) {
    if (done.has(id)) continue
    const form = set.forms.find((f) => f.slots.includes(id))
    const group = form ? formMembers(form) : [id]
    group.forEach((g) => done.add(g))
    const at = group.map((g) => set.positions[g]!)
    const dx = slideInto(at.map((p) => p.x), -half, half)
    const dy = slideInto(at.map((p) => p.y), 0, field.depth)
    if (dx === null || dy === null) return null
    result = ops.nudge(result, index, group, dx, dy)
  }
  result = ops.carryOn(show, result)
  return clears(show, result, list) ? { label: `Slide ${done.size > 1 ? 'them' : labelWords(show, [...done])} onto the field`, undo: 'Bring onto field', result, left: 0 } : null
}

/** Fewest counts for this move that keep every step within its limit, or null when it already does. */
export function countsNeeded(show: Show, index: number): number | null {
  const c = compileShow(show)
  const set = show.sets[index]
  if (!set || index < 1) return null
  let need = set.counts
  for (const p of problemsInto(show, index)) {
    if (p.kind !== 'bigStep' && p.kind !== 'tooFast') continue
    const k = c.indexOf.get(p.performerIds[0]!)!
    const person = show.performers[k]!
    const t = c.travels(index)[k]!
    const { backwards } = strideOf(t, show.sets[index - 1]!.facings[person.id] ?? 0)
    const limit = backwards ? Math.max(show.limits.minStepsToFiveBack, person.minStepsToFive ?? 0) : (person.minStepsToFive ?? show.limits.minStepsToFive)
    need = Math.max(need, Math.ceil((t.pace * (t.arrive - t.leave) * limit) / 8 - 1e-6) + t.leave + (set.counts - t.arrive))
  }
  if (need <= set.counts) return null
  // Sets that sit on whole bars stay on whole bars.
  return set.counts % 4 === 0 ? Math.ceil(need / 4) * 4 : Math.ceil(need)
}

/** More counts for the move, with every later set sliding back to make room. */
function moreCounts(show: Show, index: number): Fix | null {
  const counts = countsNeeded(show, index)
  const set = show.sets[index]
  if (!counts || !set || counts > set.counts * 4) return null
  const result = resizeSet(show, index, counts)
  const [was, is] = [tally(show, index), tally(result, index)]
  if (is.steps >= was.steps || is.weight >= was.weight) return null
  const later = index < show.sets.length - 1
  return {
    label: `Give it ${counts} counts`,
    undo: 'Change counts',
    result,
    done: `Set ${set.name} now has ${counts} counts.${later ? ` Everything after it moves ${plural(counts - set.counts, 'count')} later.` : ''}`,
    change: changeWords(show, result, index, 'steps'),
    left: is.steps,
  }
}

// ───────────────────────── Trading spots across a whole set

/** People who can take someone else's spot: not an empty spot, and not on a path drawn for them. */
function freeToTrade(show: Show, index: number): Show['performers'] {
  const drawn = new Set(show.sets[index]!.moves.flatMap((m) => (SHAPED.includes(m.kind) ? m.performerIds : [])))
  return show.performers.filter((p) => !p.vacant && !drawn.has(p.id))
}

const isWind = (s: Section): boolean => s.family === 'brass' || s.family === 'woodwind' || s.family === 'other'

/** From the smallest change to the band's sound and look to the biggest. */
const TRADES: { label: string; how: string; mixes: (s: Section) => boolean }[] = [
  { label: 'Trade spots within sections', how: 'The picture stays the same, section by section.', mixes: () => false },
  { label: 'Trade spots between wind sections', how: 'The shapes stay the same, but the winds mix: a trumpet may stand where a clarinet stood.', mixes: isWind },
  { label: 'Trade spots between all sections', how: 'The shapes stay the same, but drums and guard take spots from the winds too.', mixes: (s) => s.family !== 'lead' },
]

/** Seating everyone afresh for the easiest walk. The best of each kind of trade is offered when it beats the kinds before it. */
function* tradeAround(show: Show, index: number, first: Trouble): Generator<Fix | null, void> {
  if (index < 1) return
  const sectionOf = new Map(show.sections.map((s) => [s.id, s]))
  const people = freeToTrade(show, index)
  const [now, next] = around(show, index)
  const later = index < show.sets.length - 1
  let most = 1
  let least = now
  let small: Fix | null = null
  for (const { label, how, mixes } of TRADES) {
    const mixing = people.filter((p) => mixes(sectionOf.get(p.sectionId)!))
    const sections = new Set(mixing.map((p) => p.sectionId)).size
    // The same people trading as last time would give the same answer.
    if (label !== TRADES[0]!.label && sections <= most) continue
    most = Math.max(most, sections)
    const mixed = new Set(mixing.map((p) => p.id))
    const others = people.filter((p) => !mixed.has(p.id)).map((p) => p.id)
    let best: { result: Show; is: Tally; weight: number; onward: boolean } | null = null
    for (const onward of later ? [false, true] : [false])
      for (const mode of ['easy', 'fair', 'smooth'] as const) {
        const traded = reassignSet(show, index, [...mixed], { mode, withinSections: false, onward })
        const result = ops.carryOn(show, reassignSet(traded, index, others, { mode, withinSections: true, onward }))
        const [is, then] = around(result, index)
        const weight = is.weight + then.weight
        if (is[first] < least[first] && is.all < least.all && is.weight < least.weight && then.weight <= next.weight && then.all <= next.all && (!best || weight < best.weight)) best = { result, is, weight, onward }
        yield null
      }
    if (!best) continue
    const { result, is, onward } = best
    const dots = show.sets[index]!.positions
    const moved = people.filter((p) => dist(dots[p.id]!, result.sets[index]!.positions[p.id]!) > 0.125).length
    const fix: Fix = {
      label,
      undo: 'Trade spots',
      result,
      done: `People traded spots in set ${show.sets[index]!.name}${onward ? ' and every set after it' : ''}. The shapes are unchanged.`,
      change: changeWords(show, result, index, first),
      how: `${how} ${plural(moved, 'person gets', 'people get')} a different dot${onward ? ', here and in every set after' : ''}.`,
      left: is[first],
    }
    // A trade that hardly helps is only worth a line when nothing else does better.
    if (is[first] > now[first] * 0.75) small ??= fix
    else {
      small = null
      yield fix
    }
    least = is
    if (!is[first]) return
  }
  yield small
}

// ───────────────────────── What to offer

/**
 * Works out the repairs for some problems of one kind in one set, one try at a time: the window takes a breath at each
 * `null`, because seating three hundred people again and again is too much for a single click.
 */
export function* repairsFor(show: Show, list: Problem[]): Generator<Fix | null, void> {
  const p = list[0]!
  switch (p.kind) {
    case 'collision': {
      const small = list.length === 1 ? (tradeTwo(show, p) ?? stagger(show, p)) : null
      if (small) yield small
      else yield* tradeAround(show, p.setIndex, 'pairs')
      return
    }
    case 'bigStep':
    case 'tooFast':
      yield moreCounts(show, p.setIndex)
      yield* tradeAround(show, p.setIndex, 'steps')
      return
    case 'sameSpot':
      yield stepAside(show, list)
      return
    case 'offField':
      yield ontoField(show, list)
      return
    case 'prop': {
      const props = list.flatMap((x) => (x.propId ? [x.propId] : []))
      yield { label: `People may stand on ${props.length > 1 ? 'them' : 'it'}`, undo: 'Allow people on prop', left: 0, result: props.reduce((s, id) => ops.updateProp(s, id, { walkable: true }), show) }
    }
  }
}

/** What to do by hand when no repair clears everything. Null when one does. */
export function whatToTry(kind: ProblemKind, fixes: Fix[]): string | null {
  if (fixes.some((f) => !f.left)) return null
  switch (TROUBLE[kind]) {
    case 'pairs':
      return `${fixes.length ? 'What is left needs' : 'Trading spots does not clear this. It needs'} a different path. Select one of the groups and give it a curve, a wait or a ripple in the Set tab. More counts alone will not help, because the paths still cross.`
    case 'steps':
      return `${fixes.length ? 'To clear the rest, give' : 'Give'} the move more counts, or bring the two pictures closer together.`
    case 'spots':
      return 'Two shapes cross here, or there is no room beside them. Move one of the shapes, or drag someone to open ground.'
    case 'field':
      return 'There is no room just inside the lines. Drag them back onto the field, or make the shape smaller.'
    case 'props':
      return null
  }
}

// ───────────────────────── Easiest paths for a selection

/** Pairs that come too close or share a spot on the way into a set, counting those with one of these people in them. */
export function pairsTooClose(show: Show, index: number, ids: readonly PerformerId[]): number {
  const chosen = new Set(ids)
  return problemsInto(show, index).filter((p) => (p.kind === 'collision' || p.kind === 'sameSpot') && p.performerIds.some((id) => chosen.has(id))).length
}

/** Everybody's steps into a set, added up. */
export function allTheWalking(show: Show, index: number, ids: readonly PerformerId[]): number {
  const c = compileShow(show)
  return ids.reduce((sum, id) => sum + (c.travels(index)[c.indexOf.get(id)!]?.length ?? 0), 0)
}

/**
 * Trades spots for the easiest walk, and only if the result is better at what was asked for; otherwise the show comes
 * back as it was. Matching looks at straight walks within the group, so what it promises has to be checked against
 * everybody's real path.
 */
export function bestPaths(show: Show, index: number, ids: PerformerId[], opts: ReassignOptions): Show {
  const pairs = (s: Show): [number, number] => [pairsTooClose(s, index, ids), pairsTooClose(s, index + 1, ids)]
  const now = pairs(show)
  const hits = (s: Show): number => {
    const [here, next] = pairs(s)
    // "Nobody bumps" may not pay for a clear next set with bumps in this one, or the other way round.
    return opts.mode === 'easy' && (here > now[0] || next > now[1]) ? Infinity : here + next
  }
  const far = (s: Show): number => loadOf(s, index, ids).farthest
  /** How good a show is at each promise, smallest best; ties go to the next number. */
  const score: Record<AssignMode, ((s: Show) => number[]) | null> = {
    easy: (s) => [hits(s), far(s)],
    fair: (s) => [far(s), hits(s)],
    smooth: (s) => [allTheWalking(s, index, ids), hits(s)],
    order: null,
  }
  const rate = score[opts.mode]
  const trade = (mode: AssignMode): Show => ops.carryOn(show, reassignSet(show, index, ids, { ...opts, mode }))
  if (!rate) return trade(opts.mode)
  const better = (a: number[], b: number[]): boolean => {
    const k = a.findIndex((v, i) => v !== b[i] && !(Math.abs(v - b[i]!) <= 1e-6))
    return k >= 0 && a[k]! < b[k]!
  }
  let best = show
  let least = rate(show)
  for (const mode of opts.mode === 'easy' ? (['easy', 'fair', 'smooth'] as const) : [opts.mode]) {
    const next = trade(mode)
    const r = rate(next)
    if (better(r, least)) [best, least] = [next, r]
  }
  return best
}
