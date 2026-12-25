/** Edits offered in the side panel that need working out first: spacing, seating, timing, trimming a path. */
import { assign, type AssignMode } from './assign'
import { formMembers, formOutline, formSpots, isClosed } from './forms'
import { centroid, dist, lerp, makeTrack, trackAt } from './geometry'
import { newId } from './ids'
import { gapsBetween, readRow } from './rows'
import { compileShow, followTrack } from './motion'
import * as ops from './ops'
import type { FollowMove, Form, FormKind, Id, Move, PerformerId, Pt, Revision, Show } from './types'

// ───────────────────────── Spacing

/**
 * Puts neighbours `gap` steps apart and keeps the picture. A line or arc is evened out along its own curve; a block
 * or a scatter grows or shrinks about its middle.
 */
export function spaceApart(show: Show, index: number, ids: PerformerId[], gap: number): Show {
  const set = show.sets[index]
  const people = ids.filter((id) => set?.positions[id])
  if (!set || people.length < 2 || gap <= 0) return show
  const points = people.map((id) => set.positions[id]!)
  const typical = gapsBetween(points)!.typical
  const form = set.forms.find((f) => f.slots.includes(people[0]!))
  const members = form ? new Set(formMembers(form)) : null
  if (members?.size === people.length && people.every((id) => members.has(id)) && typical > 1e-6) {
    // One whole live form: resize it so it stays live.
    return ops.scaleSelection(show, index, people, gap / typical, gap / typical)
  }
  const line = readRow(points)
  if (!line) return typical > 1e-6 ? ops.scaleSelection(show, index, people, gap / typical, gap / typical) : show
  const walk = line.order.map((k) => points[k]!)
  const track = makeTrack(line.closed ? [...walk, walk[0]!] : walk)
  const links = line.closed ? people.length : people.length - 1
  if (track.total < 1e-6) return show
  const c = centroid(points)
  const k = (gap * links) / track.total
  return ops.setPositions(show, index, Object.fromEntries(line.order.map((who, i) => {
    const p = trackAt(track, (track.total * i) / links)
    return [people[who]!, { x: c.x + (p.x - c.x) * k, y: c.y + (p.y - c.y) * k }]
  })))
}

/**
 * Makes the gaps equal along the line, arc or loop people already stand in, with the two ends staying put. Null when
 * they stand in no such row, as in a block.
 */
export function spreadEvenly(show: Show, index: number, ids: PerformerId[]): Show | null {
  const set = show.sets[index]
  if (!set) return null
  const chosen = new Set(ids)
  const form = set.forms.find((f) => formMembers(f).length === ids.length && formMembers(f).every((id) => chosen.has(id)))
  if (form && form.kind !== 'block') return ops.updateForm(show, index, form.id, { slots: formMembers(form), spacing: 'fit' })
  const points = ids.map((id) => set.positions[id]!)
  const row = readRow(points)
  if (!row) return null
  const walk = row.order.map((k) => points[k]!)
  const track = makeTrack(row.closed ? [...walk, walk[0]!] : walk)
  const links = row.closed ? ids.length : ids.length - 1
  return ops.setPositions(show, index, Object.fromEntries(row.order.map((who, i) => [ids[who]!, trackAt(track, (track.total * i) / links)])), { letGo: true })
}

/** Brings a ragged row onto one straight line, evenly spaced between the two people at its ends. */
export function straighten(show: Show, index: number, ids: PerformerId[]): Show {
  const at = (id: PerformerId): Pt => show.sets[index]!.positions[id]!
  const c = centroid(ids.map(at))
  let [xx, xy, yy] = [0, 0, 0]
  for (const id of ids) {
    const p = at(id)
    xx += (p.x - c.x) ** 2
    xy += (p.x - c.x) * (p.y - c.y)
    yy += (p.y - c.y) ** 2
  }
  // The direction the group runs in.
  const angle = 0.5 * Math.atan2(2 * xy, xx - yy)
  const along = (p: Pt): number => p.x * Math.cos(angle) + p.y * Math.sin(angle)
  const order = ids.slice().sort((a, b) => along(at(a)) - along(at(b)))
  const [a, b] = [at(order[0]!), at(order.at(-1)!)]
  return ops.setPositions(show, index, Object.fromEntries(order.map((id, k) => [id, lerp(a, b, k / (order.length - 1))])), { letGo: true })
}

// ───────────────────────── Forms

/** Rounds everyone on a form to the grid. The form is let go, because rounded dots no longer sit on it. */
export const roundForm = (show: Show, index: number, formId: Id, grid: number): Show => {
  const form = show.sets[index]?.forms.find((f) => f.id === formId)
  return form ? ops.snapSelection(ops.releaseForm(show, index, formId), index, formMembers(form), grid) : show
}

export type Seating = AssignMode | 'section' | 'label'

/** Changes who stands where on a form without changing its shape. Holes stay where they are. */
export function seatForm(show: Show, index: number, formId: Id, how: Seating): Show {
  const form = show.sets[index]?.forms.find((f) => f.id === formId)
  if (!form) return show
  const members = formMembers(form)
  let order: PerformerId[]
  if (how === 'section' || how === 'label') order = inOrder(show, members, how)
  else {
    const from = (show.sets[index - 1] ?? show.sets[index]!).positions
    const all = formSpots(form)
    const spots = form.slots.flatMap((id, i) => (id ? [all[i]!] : []))
    order = members.slice()
    assign(members.map((id, i) => from[id] ?? spots[i]!), spots, how, isClosed(form)).forEach((spot, i) => (order[spot] = members[i]!))
  }
  let next = 0
  return ops.updateForm(show, index, formId, { slots: form.slots.map((id) => (id ? order[next++]! : null)) })
}

/** 'section' follows the order of the people list; 'label' is alphabetical with numbers in order. */
function inOrder(show: Show, ids: PerformerId[], how: 'section' | 'label'): PerformerId[] {
  const chosen = new Set(ids)
  const people = show.performers.filter((p) => chosen.has(p.id))
  if (how === 'label') people.sort((a, b) => ops.labelOf(show, a).localeCompare(ops.labelOf(show, b), undefined, { numeric: true }))
  return people.map((p) => p.id)
}

/** The same people on a different kind of shape in about the same place. */
export function formAs(form: Form, kind: FormKind): Form {
  if (kind === form.kind) return form
  const [a, b] = [form.points[0]!, form.points.at(-1)!]
  const wasRound = form.kind === 'circle' || form.kind === 'ellipse' || form.kind === 'polygon' || form.kind === 'star' || form.kind === 'spiral'
  const isRound = kind === 'circle' || kind === 'ellipse' || kind === 'polygon' || kind === 'star' || kind === 'spiral'
  const centre = wasRound ? a : lerp(a, b, 0.5)
  const rim = wasRound ? form.points[1]! : b
  const radius = dist(centre, rim)
  const files = Math.max(1, Math.ceil(Math.sqrt(form.slots.length * 1.6)))
  let points: Pt[]
  if (isRound) points = kind === 'ellipse' ? [centre, { x: centre.x + radius, y: centre.y }, { x: centre.x, y: centre.y + radius * 0.6 }] : [centre, rim]
  else {
    const [left, right] = wasRound ? [{ x: centre.x - radius, y: centre.y }, { x: centre.x + radius, y: centre.y }] : [a, b]
    if (kind === 'block' && form.spacing === 'interval') {
      // An exact interval was asked for, so the block keeps it instead of filling the old shape's width.
      const half = ((files - 1) * form.interval) / 2 / Math.max(1e-6, dist(left, right))
      points = [lerp(left, right, 0.5 - half), lerp(left, right, 0.5 + half)]
    } else if (kind === 'line' || kind === 'block') points = [left, right]
    else if (kind === 'arc') {
      const d = dist(left, right)
      const bow = d ? { x: (-(right.y - left.y) / d) * d * 0.22, y: ((right.x - left.x) / d) * d * 0.22 } : { x: 0, y: 0 }
      const mid = lerp(left, right, 0.5)
      points = [left, { x: mid.x + bow.x, y: mid.y + bow.y }, right]
    } else {
      // A curve through a few points of the old outline starts out looking the same.
      const track = makeTrack(formOutline(form))
      points = [0, 0.25, 0.5, 0.75, 1].map((u) => trackAt(track, track.total * u))
    }
  }
  return {
    id: form.id, kind, points, slots: form.slots, spacing: form.spacing, interval: form.interval,
    ...(kind === 'block' ? { files, ...(form.spacing === 'interval' ? { fileGap: form.interval, rowGap: form.interval } : {}) } : {}),
    ...(kind === 'polygon' ? { sides: 4 } : kind === 'star' ? { sides: 5 } : {}),
    ...(kind === 'spiral' ? { turns: 1.5 } : {}),
  }
}

const BARE: Partial<Form> = { closed: undefined, files: undefined, sides: undefined, turns: undefined, rowGap: undefined, fileGap: undefined, staggered: undefined }

/** Changes a form's kind in place and stands its people on the new outline. */
export function reshapeForm(show: Show, index: number, formId: Id, kind: FormKind): Show {
  const form = show.sets[index]?.forms.find((f) => f.id === formId)
  return form ? ops.updateForm(show, index, formId, { ...BARE, ...formAs(form, kind) }) : show
}

/** How far the drawn shape runs, for telling whether an exact interval fits on it. */
export const formLength = (form: Form): number => makeTrack(formOutline(form)).total

// ───────────────────────── Moves

export interface Timing { delay?: number; early?: number; ripple?: number }

/**
 * Changes when these people step off or arrive, keeping where they walk. People who share a curve with others are
 * split off with their own copy; a gate or a follow-the-leader only works as a whole, so its timing changes for all.
 */
export function setTiming(show: Show, index: number, ids: PerformerId[], timing: Timing): Show {
  if (index <= 0 || !show.sets[index] || !ids.length) return show
  return ops.mapSet(show, index, (set) => {
    const chosen = new Set(ids)
    const moves: Move[] = []
    for (const m of set.moves) {
      const here = m.performerIds.filter((id) => chosen.has(id))
      if (!here.length) moves.push(m)
      else if (here.length === m.performerIds.length || m.kind === 'gate' || m.kind === 'follow') {
        m.performerIds.forEach((id) => chosen.delete(id))
        moves.push({ ...m, ...timing })
      } else {
        here.forEach((id) => chosen.delete(id))
        const stay = m.performerIds.filter((id) => !here.includes(id))
        moves.push({ ...m, performerIds: stay }, { ...m, ...timing, id: newId('move'), performerIds: here })
      }
    }
    const rest = ids.filter((id) => chosen.has(id))
    if (rest.length) moves.push({ id: newId('move'), kind: 'straight', performerIds: rest, ...timing })
    // A straight walk with no waiting is what everyone does anyway.
    return { ...set, moves: moves.filter((m) => m.kind !== 'straight' || m.delay || m.early || m.ripple) }
  })
}

export type RippleOrder = 'side1' | 'side2' | 'front' | 'back' | 'middle' | 'ends'

/** The order a ripple runs through a group, judged from where they start. */
export function rippleOrder(ids: PerformerId[], from: Record<PerformerId, Pt>, order: RippleOrder): PerformerId[] {
  const c = centroid(ids.map((id) => from[id]!))
  const key: Record<RippleOrder, (p: Pt) => number> = {
    side1: (p) => p.x,
    side2: (p) => -p.x,
    front: (p) => p.y,
    back: (p) => -p.y,
    middle: (p) => dist(p, c),
    ends: (p) => -dist(p, c),
  }
  return ids.slice().sort((a, b) => key[order](from[a]!) - key[order](from[b]!))
}

/** Edits a move in place. Gates and follow-the-leader also decide where people end up, so they are settled again. */
export function editMove(show: Show, index: number, moveId: Id, edit: (m: Move) => Move): Show {
  const at = show.sets[index]?.moves.findIndex((m) => m.id === moveId) ?? -1
  if (at < 0) return show
  const next = ops.putMove(show, index, { ...edit(show.sets[index]!.moves[at]!), id: moveId })
  // Keep its place in the list, so rows do not jump about while one is being edited.
  return ops.mapSet(next, index, (set) => {
    const edited = set.moves.find((m) => m.id === moveId)
    if (!edited) return set
    const others = set.moves.filter((m) => m.id !== moveId)
    return { ...set, moves: [...others.slice(0, at), edited, ...others.slice(at)] }
  })
}

/** How far a follow-the-leader group walks, and the counts it has to do it in. */
export function followLoad(show: Show, index: number, move: FollowMove): { steps: number; counts: number } {
  const prev = show.sets[index - 1]!.positions
  const line = move.performerIds.filter((id) => prev[id]).map((id) => prev[id]!)
  const { travel } = followTrack(line, move)
  const counts = show.sets[index]!.counts - (move.delay ?? 0) - (move.early ?? 0)
  return { steps: travel, counts: Math.max(1, counts) }
}

/** Shortens the leader's path, or runs it straight on, so everyone takes steps of this size (8 = 8 to 5). */
export function fitFollow(show: Show, index: number, moveId: Id, stepsToFive = 8): Show {
  const move = show.sets[index]?.moves.find((m) => m.id === moveId)
  if (move?.kind !== 'follow' || index < 1) return show
  const prev = show.sets[index - 1]!.positions
  const leader = prev[move.performerIds[0]!]!
  const { counts } = followLoad(show, index, move)
  const want = (counts * 8) / stepsToFive
  const route = [leader, ...move.path.slice(1)]
  const walked = (path: Pt[]): number => followLoad(show, index, { ...move, path }).steps
  let path = route
  while (path.length > 2 && walked(path.slice(0, -1)) >= want) path = path.slice(0, -1)
  // Rounding the corners changes the length a little, so close in on the answer.
  const from = path.at(-2)!
  const to = path.at(-1)!
  const leg = Math.max(1e-6, dist(from, to))
  let reach = leg
  for (let i = 0; i < 24; i++) {
    const miss = want - walked([...path.slice(0, -1), lerp(from, to, reach / leg)])
    if (Math.abs(miss) < 1e-4) break
    reach = Math.max(0.05, reach + miss)
  }
  const end = lerp(from, to, reach / leg)
  return editMove(show, index, moveId, (m) => ({ ...(m as FollowMove), path: [...path.slice(0, -1), end] }))
}

/** The last person becomes the leader and heads for the same places. */
export const reverseFollow = (show: Show, index: number, moveId: Id): Show =>
  editMove(show, index, moveId, (m) => {
    if (m.kind !== 'follow') return m
    const performerIds = m.performerIds.slice().reverse()
    return { ...m, performerIds, path: [show.sets[index - 1]!.positions[performerIds[0]!]!, ...m.path.slice(1)], trail: m.trail?.slice().reverse() }
  })

/** Moves one stop to another count, for everyone who makes it. */
export function moveStop(show: Show, index: number, moveId: Id, from: number, to: number): Show {
  const counts = show.sets[index]?.counts ?? 0
  return editMove(show, index, moveId, (m) => {
    if (m.kind !== 'waypoints' || to <= 0 || to >= counts) return m
    return { ...m, stops: Object.fromEntries(Object.entries(m.stops).map(([id, list]) => [id, list.filter((s) => s.count !== to || from === to).map((s) => (s.count === from ? { ...s, count: to } : s)).sort((a, b) => a.count - b.count)])) }
  })
}

/** Takes one stop away. The last one gone leaves a straight walk. */
export function removeStop(show: Show, index: number, moveId: Id, count: number): Show {
  const m = show.sets[index]?.moves.find((x) => x.id === moveId)
  if (m?.kind !== 'waypoints') return show
  const stops = Object.fromEntries(Object.entries(m.stops).map(([id, list]) => [id, list.filter((s) => s.count !== count)]))
  if (Object.values(stops).every((list) => !list.length)) return ops.removeMove(show, index, moveId)
  return editMove(show, index, moveId, () => ({ ...m, stops }))
}

// ───────────────────────── Versions

/**
 * Brings back a version's sets and people, on the field they were written for: a version is dots on a field, and the
 * same dots mean something else between other hashes. Props keep their present definitions and stand where they stand now.
 */
export function restoreRevision(show: Show, rev: Revision): Show {
  const now = new Map(show.sets.map((s) => [s.id, s.props]))
  const latest = show.sets.at(-1)!.props
  const known = new Set(show.sections.map((s) => s.id))
  const homeless = rev.performers.filter((p) => !known.has(p.sectionId))
  return {
    ...show,
    field: rev.field,
    performers: rev.performers,
    sections: homeless.length
      ? [...show.sections, ...[...new Set(homeless.map((p) => p.sectionId))].map((id, i) => ({ id, name: `Restored section${i ? ` ${i + 1}` : ''}`, code: 'Z', family: 'other' as const, color: '#5f6d65', symbol: 'circle' as const, equipment: 'none' as const }))]
      : show.sections,
    sets: rev.sets.map((set) => {
      const missing = show.props.filter((p) => !set.props[p.id])
      return missing.length ? { ...set, props: { ...set.props, ...Object.fromEntries(missing.flatMap((p) => { const at = now.get(set.id)?.[p.id] ?? latest[p.id]; return at ? [[p.id, at]] : [] })) } } : set
    }),
  }
}

// ───────────────────────── What a move asks of people

export interface MoveLoad {
  /** Longest and shortest ground covered, in steps. */
  farthest: number
  nearest: number
  /** Biggest step, in steps to 5. Infinity when nobody moves. */
  biggestStep: number
  /** Who takes it. */
  who: PerformerId | null
  moving: number
}

export function loadOf(show: Show, index: number, ids: PerformerId[]): MoveLoad {
  const c = compileShow(show)
  const travels = c.travels(index)
  const out: MoveLoad = { farthest: 0, nearest: Infinity, biggestStep: Infinity, who: null, moving: 0 }
  for (const id of ids) {
    const t = travels[c.indexOf.get(id) ?? -1]
    if (!t) continue
    out.nearest = Math.min(out.nearest, t.length)
    out.farthest = Math.max(out.farthest, t.length)
    if (t.length < 0.05) continue
    out.moving++
    const v = t.pace > 0 ? 8 / t.pace : Infinity
    if (v < out.biggestStep) {
      out.biggestStep = v
      out.who = id
    }
  }
  if (!Number.isFinite(out.nearest)) out.nearest = 0
  return out
}
