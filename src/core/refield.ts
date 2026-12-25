/** Moves a finished drill onto a different field without breaking its pictures. */
import type { FieldSpec, Move, PerformerId, Pt, Show } from './types'

export interface RefieldOptions {
  /** Which line keeps its distance to people. The 50 always does. */
  from: 'front' | 'hash'
  /** Shrinks the drill evenly when it would not fit. Intervals shrink with it. */
  shrink: boolean
}

const MARGIN = 1

/** Everyone's farthest reach across the whole show, measured from the 50 and the front sideline. */
function extent(show: Show): { x: number; y: number } {
  let x = 0
  let y = 0
  for (const s of show.sets)
    for (const p of Object.values(s.positions)) {
      x = Math.max(x, Math.abs(p.x))
      y = Math.max(y, p.y)
    }
  return { x, y }
}

export function refield(show: Show, field: FieldSpec, opts: RefieldOptions): Show {
  if (field === show.field) return show
  const oldHash = show.field.hashes[0]?.y
  const newHash = field.hashes[0]?.y
  const lift = opts.from === 'hash' && oldHash !== undefined && newHash !== undefined ? newHash - oldHash : 0
  const size = extent(show)
  // Only ever smaller: a drill that fits keeps its intervals exactly.
  const k = opts.shrink
    ? Math.min(1, (field.width / 2 + field.endZone - MARGIN) / Math.max(1, size.x), (field.depth - MARGIN) / Math.max(1, size.y + lift))
    : 1
  if (k === 1 && Math.abs(lift) < 1e-9) return { ...show, field }
  const at = (p: Pt): Pt => ({ x: p.x * k, y: (p.y + lift) * k })
  const move = (m: Move): Move => {
    switch (m.kind) {
      case 'curve':
        return { ...m, bend: m.bend * k }
      case 'follow':
        return { ...m, path: m.path.map(at), ...(m.trail && { trail: m.trail.map(at) }) }
      case 'gate':
        return { ...m, pivot: at(m.pivot) }
      case 'waypoints':
        return { ...m, stops: Object.fromEntries(Object.entries(m.stops).map(([id, list]) => [id, list.map((s) => ({ ...s, at: at(s.at) }))])) }
      default:
        return m
    }
  }
  return {
    ...show,
    field,
    sets: show.sets.map((set) => ({
      ...set,
      positions: Object.fromEntries(Object.entries(set.positions).map(([id, p]) => [id, at(p)])),
      forms: set.forms.map((f) => ({
        ...f,
        points: f.points.map(at),
        interval: f.interval * k,
        ...(f.rowGap ? { rowGap: f.rowGap * k } : {}),
        ...(f.fileGap ? { fileGap: f.fileGap * k } : {}),
      })),
      moves: set.moves.map(move),
      props: Object.fromEntries(Object.entries(set.props).map(([id, p]) => [id, { ...p, ...at(p) }])),
      ...(set.ink ? { ink: set.ink.map((s) => ({ ...s, points: s.points.map(at) })) } : {}),
    })),
  }
}

/** People standing outside the lines, and in how many sets. */
export function outsideLines(show: Show): { people: PerformerId[]; sets: number } {
  const edge = show.field.width / 2 + show.field.endZone + 0.01
  const people = new Set<PerformerId>()
  let sets = 0
  for (const set of show.sets) {
    let any = false
    for (const id in set.positions) {
      const p = set.positions[id]!
      if (Math.abs(p.x) <= edge && p.y <= show.field.depth + 0.01 && p.y >= -12) continue
      people.add(id)
      any = true
    }
    if (any) sets++
  }
  return { people: [...people], sets }
}
