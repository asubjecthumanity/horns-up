/** Taking people out of moves, and cutting moves in two, without changing anyone else's walk. */
import type { DrillSet, FollowMove, Move, MoveKind, PerformerId, Pt } from './types'
import { dist, trackSlice } from './geometry'
import { newId } from './ids'
import { followStretch, followTrack, travelsInto, type Travel } from './motion'

type Spots = Record<PerformerId, Pt>

/** Moves that are drawn for the exact people in them: another person's walk would not fit. */
export const SHAPED: readonly MoveKind[] = ['follow', 'gate', 'waypoints']

/** Takes people out of their moves. Whoever stays in a follow-the-leader still walks the ground that was drawn. */
export function leaveMoves(moves: Move[], ids: ReadonlySet<PerformerId>, before: Spots | undefined, kinds?: readonly MoveKind[]): Move[] {
  return moves.flatMap((m): Move[] => {
    if ((kinds && !kinds.includes(m.kind)) || !m.performerIds.some((id) => ids.has(id))) return [m]
    const performerIds = m.performerIds.filter((id) => !ids.has(id))
    if (!performerIds.length) return []
    if (m.kind === 'follow') return [before ? leaveLine(m, ids, before) : { ...m, performerIds }]
    if (m.kind === 'waypoints') return [{ ...m, performerIds, stops: Object.fromEntries(Object.entries(m.stops).filter(([id]) => !ids.has(id))) }]
    return [{ ...m, performerIds }]
  })
}

function leaveLine(m: FollowMove, ids: ReadonlySet<PerformerId>, before: Spots): FollowMove {
  const all = m.performerIds.filter((id) => before[id])
  const stay = all.filter((id) => !ids.has(id))
  const next: FollowMove = { ...m, performerIds: m.performerIds.filter((id) => !ids.has(id)) }
  if (!stay.length) return next
  const f = followTrack(all.map((id) => before[id]!), m)
  const lead = f.starts[all.indexOf(stay[0]!)]!
  const tail = f.starts[all.indexOf(stay.at(-1)!)]!
  Object.assign(next, trailOf(f.track, tail, lead))
  return stay[0] === all[0] ? next : { ...next, path: trackSlice(f.track, lead, lead + f.travel), smooth: false }
}

/** A straight trail says nothing that the people on it do not. */
const trailOf = (track: Parameters<typeof trackSlice>[0], from: number, to: number): { trail: Pt[] | undefined } => {
  const trail = trackSlice(track, from, to)
  return { trail: trail.length > 2 ? trail : undefined }
}

// ───────────────────────── Cutting a set in two

/** Counts agree when nobody is further off than a careful reader of a dot sheet could tell. */
const SAME = 0.1

/**
 * The moves into the two halves of a set, cut `at` counts in. Each keeps its kind so it can still be edited; anyone it
 * would put out of place on some count gets that count's exact spot instead.
 */
export function splitMoves(prev: DrillSet, set: DrillSet, halves: [DrillSet, DrillSet], at: number, ids: readonly PerformerId[]): [DrillSet, DrillSet] {
  const whole = travelsInto(prev, set, ids)
  const walk = new Map(ids.map((id, k) => [id, whole[k]!]))
  const first = { ...halves[0], moves: set.moves.flatMap((m) => firstPart(m, prev, set, at, walk)) }
  const second = { ...halves[1], moves: set.moves.flatMap((m) => secondPart(m, prev, set, at, walk)) }
  return [pinned(prev, first, 0, ids, whole), pinned(first, second, at, ids, whole)]
}

const leaves = (m: Move, order: number): number => (m.delay ?? 0) + (m.ripple ?? 0) * order

/** Share of the walk done `at` counts in. */
const doneBy = (t: Travel, at: number): number => (at <= t.leave ? 0 : at >= t.arrive ? 1 : (at - t.leave) / (t.arrive - t.leave))

const plain = (m: Move): boolean => m.kind === 'straight' && !m.delay && !m.early && !m.ripple

function firstPart(m: Move, prev: DrillSet, set: DrillSet, at: number, walk: Map<PerformerId, Travel>): Move[] {
  const lead = walk.get(m.performerIds[0]!)
  if (!lead || m.performerIds.every((id) => doneBy(walk.get(id)!, at) === 0)) return []
  const base = { ...m, id: newId('move'), early: Math.max(0, (m.early ?? 0) - (set.counts - at)) }
  if (plain(base)) return []
  if (base.kind === 'curve') return [{ ...base, bend: bowOf(m.performerIds, walk, 0, at) }]
  if (base.kind === 'gate') return [{ ...base, degrees: base.degrees * doneBy(lead, at) }]
  if (base.kind === 'waypoints') return [{ ...base, stops: mapStops(base.stops, (c) => (c < at ? c : null)) }]
  if (base.kind === 'follow') {
    const { track, from, to } = groundOf(base, prev, set)
    return [{ ...base, path: trackSlice(track, from[0]!, from[0]! + (to[0]! - from[0]!) * doneBy(lead, at)), smooth: false }]
  }
  return [base]
}

function secondPart(m: Move, prev: DrillSet, set: DrillSet, at: number, walk: Map<PerformerId, Travel>): Move[] {
  const lead = walk.get(m.performerIds[0]!)
  if (!lead || m.performerIds.every((id) => doneBy(walk.get(id)!, at) === 1)) return []
  if (m.kind === 'follow') {
    const { track, from, to } = groundOf(m, prev, set)
    const mid = m.performerIds.filter((id) => prev.positions[id]).map((id, i) => from[i]! + (to[i]! - from[i]!) * doneBy(walk.get(id)!, at))
    return [{
      ...m, delay: Math.max(0, leaves(m, 0) - at), ripple: leaves(m, 0) >= at ? m.ripple : 0,
      path: trackSlice(track, mid[0]!, to[0]!), smooth: false, ...trailOf(track, Math.min(...mid), mid[0]!),
    }]
  }
  // In a ripple some are already walking while the rest still wait their turn, and go on waiting it.
  const started = m.performerIds.filter((_, i) => leaves(m, i) < at)
  const waiting = m.performerIds.slice(started.length)
  const part = (performerIds: PerformerId[], delay: number, ripple: number | undefined): Move[] => {
    if (!performerIds.length) return []
    const base = { ...m, performerIds, delay, ripple }
    if (plain(base)) return []
    const left = 1 - doneBy(walk.get(performerIds[0]!)!, at)
    if (base.kind === 'curve') return [{ ...base, bend: bowOf(performerIds, walk, at, set.counts) }]
    if (base.kind === 'gate') return [{ ...base, degrees: base.degrees * left }]
    if (base.kind === 'waypoints') return [{ ...base, stops: mapStops(base.stops, (c) => (c > at ? c - at : null), performerIds) }]
    return [base]
  }
  const parts = [...part(started, 0, 0), ...part(waiting, leaves(m, started.length) - at, m.ripple)]
  return parts.map((p, i) => (i ? { ...p, id: newId('move') } : p))
}

/** Where everyone in a follow-the-leader starts and stops along its line, leader first. */
function groundOf(m: FollowMove, prev: DrillSet, set: DrillSet): { track: ReturnType<typeof followTrack>['track']; from: number[]; to: number[] } {
  const ids = m.performerIds.filter((id) => prev.positions[id])
  const f = followTrack(ids.map((id) => prev.positions[id]!), m)
  return { track: f.track, from: f.starts, to: ids.map((id, i) => followStretch(f, i, set.positions[id]!).to) }
}

/** How far these people's own stretch of a curve bows out at its middle, on average. */
function bowOf(ids: PerformerId[], walk: Map<PerformerId, Travel>, from: number, to: number): number {
  let sum = 0
  let n = 0
  for (const id of ids) {
    const t = walk.get(id)!
    const a = Math.max(from, t.leave)
    const b = Math.min(to, t.arrive)
    const [p, q, mid] = [t.at(a), t.at(b), t.at((a + b) / 2)]
    const d = dist(p, q)
    if (b <= a || d < 0.05) continue
    sum += ((mid.x - (p.x + q.x) / 2) * -(q.y - p.y) + (mid.y - (p.y + q.y) / 2) * (q.x - p.x)) / d
    n++
  }
  return n ? sum / n : 0
}

const mapStops = (stops: Record<PerformerId, { count: number; at: Pt }[]>, to: (count: number) => number | null, ids = Object.keys(stops)): typeof stops =>
  Object.fromEntries(ids.map((id) => [id, (stops[id] ?? []).flatMap((s) => { const count = to(s.count); return count === null ? [] : [{ ...s, count }] })]))

/** Gives anyone who would be out of place on some count that count's spot from the walk they had. */
function pinned(prev: DrillSet, set: DrillSet, from: number, ids: readonly PerformerId[], whole: Travel[]): DrillSet {
  const counts = Array.from({ length: Math.max(0, set.counts - 1) }, (_, i) => i + 1)
  let out = set
  // Taking someone out of a rippled move shifts the turns of the people after them, so look again until all agree.
  for (;;) {
    const now = travelsInto(prev, out, ids)
    const held = new Set(out.moves.flatMap((m) => (m.kind === 'waypoints' && m.id.startsWith(PIN) ? m.performerIds : [])))
    const lost = ids.filter((id, k) => !held.has(id) && counts.some((c) => dist(now[k]!.at(c), whole[k]!.at(c + from)) > SAME))
    if (!lost.length) return out
    const stops = Object.fromEntries(lost.map((id) => [id, turningPoints(whole[ids.indexOf(id)]!, counts, from, set.counts)]))
    out = { ...out, moves: [...leaveMoves(out.moves, new Set(lost), prev.positions), { id: newId(PIN), kind: 'waypoints', performerIds: lost, stops }] }
  }
}
const PIN = 'pin'

/** Only the counts where a straight, even walk from the last stop would miss. */
function turningPoints(t: Travel, counts: number[], from: number, end: number): { count: number; at: Pt }[] {
  const out: { count: number; at: Pt }[] = []
  let last = 0
  for (const c of counts) {
    const next = c + 1
    const a = t.at(last + from)
    const b = t.at(next + from)
    const misses = Array.from({ length: next - last - 1 }, (_, i) => last + i + 1).some((k) => {
      const u = (k - last) / (next - last)
      return dist({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u }, t.at(k + from)) > SAME / 2
    })
    if (misses && c < end) {
      out.push({ count: c, at: t.at(c + from) })
      last = c
    }
  }
  return out
}
