/** Reads the picture: which line, curve, ring or block is someone standing in, and would anyone miss them? */
import type { DrillSet, Form, FieldSpec, Id, PerformerId, Pt } from './types'
import { dist } from './geometry'
import { formSpots, isClosed } from './forms'

/** The parts of a set that say where people stand. */
export type Picture = Pick<DrillSet, 'positions' | 'facings' | 'forms'>

export type Place =
  /** A line, curve or ring, in walking order. `ids[at]` is the person asked about. */
  | { kind: 'row'; ids: PerformerId[]; at: number; closed: boolean; gap: number }
  /** A block. `behind` runs from the next person back to the end of the file. */
  | { kind: 'block'; behind: PerformerId[]; ahead: PerformerId[]; gap: number }
  /** Nobody lines up with them. `nearest` is the distance to the closest person. */
  | { kind: 'apart'; nearest: number }

export type SectionOf = (id: PerformerId) => Id | undefined

/** Beyond this, neighbours only count as a line when they share a section: a wide guard line behind a tight band. */
const CLOSE = 5.2
const FAR = 16
const MAX_TURN = 38
/** Farther than this from anyone, a performer is a picture of their own. */
export const ALONE = 6

const angleBetween = (ax: number, ay: number, bx: number, by: number): number => {
  const m = Math.hypot(ax, ay) * Math.hypot(bx, by)
  return m < 1e-9 ? 0 : (Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / m))) * 180) / Math.PI
}

type Near = Map<PerformerId, { o: PerformerId; d: number }[]>
const nearCache = new WeakMap<Picture['positions'], { forms: Form[]; near: Near; loose: PerformerId[] }>()

/** Neighbours within reach, nearest first, among people who are not riding on a living form. */
function neighbours(pic: Picture): { near: Near; loose: PerformerId[] } {
  const hit = nearCache.get(pic.positions)
  if (hit && hit.forms === pic.forms) return hit
  const riding = new Set<PerformerId>()
  for (const f of pic.forms) for (const s of f.slots) if (s) riding.add(s)
  const loose = Object.keys(pic.positions).filter((id) => !riding.has(id))
  const near: Near = new Map(loose.map((id) => [id, []]))
  for (let i = 0; i < loose.length; i++) {
    const a = pic.positions[loose[i]!]!
    for (let j = i + 1; j < loose.length; j++) {
      const b = pic.positions[loose[j]!]!
      const dx = b.x - a.x
      const dy = b.y - a.y
      if (dx > FAR || dx < -FAR || dy > FAR || dy < -FAR) continue
      const d = Math.hypot(dx, dy)
      if (d > FAR || d < 0.4) continue
      near.get(loose[i]!)!.push({ o: loose[j]!, d })
      near.get(loose[j]!)!.push({ o: loose[i]!, d })
    }
  }
  for (const list of near.values()) list.sort((a, b) => a.d - b.d)
  const made = { forms: pic.forms, near, loose }
  nearCache.set(pic.positions, made)
  return made
}

interface Axis { ids: PerformerId[]; at: number; closed: boolean; gap: number; dir: Pt; cost: number }

/** Follows a line outward from `from` through `to`, as long as the interval and direction hold. */
function follow(pos: Record<PerformerId, Pt>, near: Near, from: PerformerId, to: PerformerId, section: SectionOf, taken: PerformerId[] = []): { ids: PerformerId[]; closed: boolean } {
  const out = [to]
  const used = new Set([from, to, ...taken])
  let prev = from
  let cur = to
  let gap = dist(pos[from]!, pos[to]!)
  for (;;) {
    const p = pos[prev]!
    const c = pos[cur]!
    let best: PerformerId | null = null
    let bestCost = Infinity
    for (const { o: id, d } of near.get(cur)!) {
      if (d > gap * 1.32) break
      if (d < gap * 0.72 || id === prev || (used.has(id) && id !== from)) continue
      const q = pos[id]!
      if (d > CLOSE && section(id) !== section(cur)) continue
      const turn = angleBetween(c.x - p.x, c.y - p.y, q.x - c.x, q.y - c.y)
      if (turn > MAX_TURN) continue
      const cost = (Math.abs(d - gap) / gap) * 2 + turn / 40
      if (cost < bestCost) {
        bestCost = cost
        best = id
      }
    }
    if (best === null) return { ids: out, closed: false }
    if (best === from) return { ids: out, closed: out.length > 2 }
    out.push(best)
    used.add(best)
    gap = gap * 0.6 + dist(c, pos[best]!) * 0.4
    prev = cur
    cur = best
  }
}

function axesThrough(pos: Record<PerformerId, Pt>, all: Near, id: PerformerId, section: SectionOf): Axis[] {
  const p = pos[id]!
  const near = (all.get(id) ?? []).filter(({ o, d }) => d <= CLOSE || section(o) === section(id)).slice(0, 12)
  const axes: Axis[] = []
  const v = (o: PerformerId): Pt => ({ x: pos[o]!.x - p.x, y: pos[o]!.y - p.y })
  for (let i = 0; i < near.length; i++)
    for (let j = i + 1; j < near.length; j++) {
      const a = near[i]!
      const b = near[j]!
      if (b.d > a.d * 1.32) break
      const va = v(a.o)
      const vb = v(b.o)
      const turn = 180 - angleBetween(va.x, va.y, vb.x, vb.y)
      if (turn > MAX_TURN) continue
      const gap = (a.d + b.d) / 2
      axes.push({ ids: [a.o, id, b.o], at: 1, closed: false, gap, dir: { x: (vb.x - va.x) / 2, y: (vb.y - va.y) / 2 }, cost: gap * (1 + turn / 45 + (b.d / a.d - 1)) })
    }
  axes.sort((a, b) => a.cost - b.cost)
  const out: Axis[] = []
  for (const axis of axes.slice(0, 6)) {
    const right = follow(pos, all, id, axis.ids[2]!, section)
    if (right.closed) out.push({ ...axis, ids: [id, ...right.ids], at: 0, closed: true })
    else {
      const left = follow(pos, all, id, axis.ids[0]!, section, right.ids)
      out.push({ ...axis, ids: [...left.ids.reverse(), id, ...right.ids], at: left.ids.length })
    }
  }
  // The end of a line has a neighbour on one side only, so it needs two more people in a row to count.
  for (const { o, d } of near.slice(0, 8)) {
    const dir = v(o)
    if (out.some((a) => Math.min(angleBetween(a.dir.x, a.dir.y, dir.x, dir.y), angleBetween(-a.dir.x, -a.dir.y, dir.x, dir.y)) < 40)) continue
    const run = follow(pos, all, id, o, section)
    if (run.ids.length < 2) continue
    out.push({ ids: [id, ...run.ids], at: 0, closed: run.closed, gap: d, dir, cost: d * (run.ids.length > 2 ? 1.05 : 1.25) })
  }
  return out.sort((a, b) => a.cost - b.cost)
}

export function placeOf(pic: Picture, id: PerformerId, section: SectionOf): Place {
  const form = pic.forms.find((f) => f.slots.includes(id))
  if (form) return placeOnForm(pic, form, id)
  const pos = pic.positions
  const { near, loose } = neighbours(pic)
  const axes = axesThrough(pos, near, id, section)
  const first = axes[0]
  if (!first) return { kind: 'apart', nearest: nearestTo(pic, id) }
  const p = pos[id]!
  const lattice = (a: Axis, b: Axis): boolean => {
    const beside = (x: Axis): Pt[] => [x.ids[x.at - 1], x.ids[x.at + 1]].filter((o): o is string => !!o).map((o) => ({ x: pos[o]!.x - p.x, y: pos[o]!.y - p.y }))
    const slack = 0.4 * Math.min(a.gap, b.gap)
    for (const u of beside(a))
      for (const w of beside(b)) {
        const corner = { x: p.x + u.x + w.x, y: p.y + u.y + w.y }
        if (loose.some((o) => dist(pos[o]!, corner) < slack)) return true
      }
    return false
  }
  const across = axes.find((a) => {
    const turn = angleBetween(a.dir.x, a.dir.y, first.dir.x, first.dir.y)
    return turn > 50 && turn < 130 && a.gap < first.gap * 2.2 && !a.closed && !first.closed && lattice(first, a)
  })
  if (across) {
    const steep = (a: Axis): number => Math.abs(a.dir.y) / Math.hypot(a.dir.x, a.dir.y)
    const file = steep(across) >= steep(first) ? across : first
    const after = file.ids.slice(file.at + 1)
    const before = file.ids.slice(0, file.at).reverse()
    const next = after[0] ?? before[0]!
    const afterIsBack = after.length ? pos[next]!.y > p.y : pos[next]!.y < p.y
    return { kind: 'block', behind: afterIsBack ? after : before, ahead: afterIsBack ? before : after, gap: file.gap }
  }
  return { kind: 'row', ids: first.ids, at: first.at, closed: first.closed, gap: first.gap }
}

function placeOnForm(pic: Picture, form: Form, id: PerformerId): Place {
  const members = form.slots.filter((s): s is string => s !== null)
  if (members.length < 2) return { kind: 'apart', nearest: nearestTo(pic, id) }
  const spots = formSpots(form)
  const k = form.slots.indexOf(id)
  if (form.kind === 'block') {
    const files = blockFiles(form)
    if (form.slots.length > files) {
      const behind: PerformerId[] = []
      const ahead: PerformerId[] = []
      for (let i = k + files; i < form.slots.length; i += files) if (form.slots[i]) behind.push(form.slots[i]!)
      for (let i = k - files; i >= 0; i -= files) if (form.slots[i]) ahead.push(form.slots[i]!)
      return { kind: 'block', behind, ahead, gap: form.rowGap ?? form.fileGap ?? 2 }
    }
  }
  const at = members.indexOf(id)
  const near = form.slots.length > 1 ? dist(spots[k]!, spots[k ? k - 1 : 1]!) : 2
  return { kind: 'row', ids: members, at, closed: isClosed(form) && members.length > 2, gap: near }
}

export const blockFiles = (form: Form): number => Math.max(1, Math.min(form.files ?? 8, Math.max(1, form.slots.length)))

export function nearestTo(pic: Picture, id: PerformerId): number {
  const p = pic.positions[id]
  let best = Infinity
  if (p)
    for (const o in pic.positions) {
      if (o === id) continue
      const q = pic.positions[o]!
      const d = Math.hypot(q.x - p.x, q.y - p.y)
      if (d < best) best = d
    }
  return best
}

/** At the end of a line or the back of a file: take this person away and the picture still looks finished. */
export const atEdge = (place: Place): boolean =>
  place.kind === 'row' ? !place.closed && (place.at === 0 || place.at === place.ids.length - 1) : place.kind === 'block' ? place.behind.length === 0 : false

/** Would the crowd see a gap if this person were missing? */
export const leavesGap = (place: Place): boolean => (place.kind === 'apart' ? place.nearest > ALONE : !atEdge(place))

export const onField = (p: Pt, field: FieldSpec): boolean => Math.abs(p.x) <= field.width / 2 + 0.01 && p.y >= -0.01 && p.y <= field.depth + 0.01
