import type { Form, FormKind, PerformerId, Pt } from './types'
import { circleThrough, dist, lerp, makeTrack, rotate, smoothPath, trackAt } from './geometry'

/**
 * Handles by kind:
 *  line       [start, end]
 *  arc        [start, a point the arc passes through, end]
 *  curve      two or more points the curve passes through
 *  freehand   many points, drawn by hand
 *  circle     [centre, a point on the rim: where slot 1 stands]
 *  ellipse    [centre, end of one axis (slot 1), end of the other axis]
 *  polygon    [centre, first corner]
 *  star       [centre, first outer corner]
 *  spiral     [centre, outer end]
 *  block      [front corner of slot 1, end of the front row, sets direction and width]
 */
export const FORM_LABELS: Record<FormKind, string> = {
  line: 'Line',
  arc: 'Arc',
  curve: 'Curve',
  circle: 'Circle',
  ellipse: 'Oval',
  block: 'Block',
  polygon: 'Polygon',
  star: 'Star',
  spiral: 'Spiral',
  freehand: 'Freehand',
}

/** The drawn outline of the form, for display and for spacing people along it. Blocks return their border. */
export function formOutline(form: Form): Pt[] {
  const p = form.points
  switch (form.kind) {
    case 'line':
      return [p[0]!, p[1]!]
    case 'arc': {
      const [a, m, b] = [p[0]!, p[1]!, p[2]!]
      const c = circleThrough(a, m, b)
      if (!c || c.radius > 2000) return [a, b]
      const ang = (q: Pt): number => Math.atan2(q.y - c.center.y, q.x - c.center.x)
      const tau = Math.PI * 2
      const from = ang(a)
      const toMid = (ang(m) - from + tau) % tau
      const toEnd = (ang(b) - from + tau) % tau
      const sweep = toMid <= toEnd ? toEnd : toEnd - tau
      return samples(96, (u) => ({
        x: c.center.x + c.radius * Math.cos(from + sweep * u),
        y: c.center.y + c.radius * Math.sin(from + sweep * u),
      }))
    }
    case 'curve':
      return smoothPath(p, !!form.closed)
    case 'freehand':
      return form.closed ? [...p, p[0]!] : p.slice()
    case 'circle': {
      const r = dist(p[0]!, p[1]!)
      const a0 = Math.atan2(p[1]!.y - p[0]!.y, p[1]!.x - p[0]!.x)
      return samples(128, (u) => ({
        x: p[0]!.x + r * Math.cos(a0 - u * Math.PI * 2),
        y: p[0]!.y + r * Math.sin(a0 - u * Math.PI * 2),
      }))
    }
    case 'ellipse': {
      const c = p[0]!
      const u1 = { x: p[1]!.x - c.x, y: p[1]!.y - c.y }
      const u2 = { x: p[2]!.x - c.x, y: p[2]!.y - c.y }
      return samples(160, (u) => {
        const a = u * Math.PI * 2
        return { x: c.x + u1.x * Math.cos(a) + u2.x * Math.sin(a), y: c.y + u1.y * Math.cos(a) + u2.y * Math.sin(a) }
      })
    }
    case 'polygon': {
      const n = Math.max(3, form.sides ?? 4)
      const out: Pt[] = []
      for (let i = 0; i <= n; i++) out.push(rotate(p[1]!, p[0]!, (360 / n) * i))
      return out
    }
    case 'star': {
      const n = Math.max(3, form.sides ?? 5)
      const inner = lerp(p[0]!, p[1]!, n === 5 ? 0.382 : 0.5)
      const out: Pt[] = []
      for (let i = 0; i < n; i++) {
        out.push(rotate(p[1]!, p[0]!, (360 / n) * i))
        out.push(rotate(inner, p[0]!, (360 / n) * (i + 0.5)))
      }
      out.push(p[1]!)
      return out
    }
    case 'spiral': {
      const turns = form.turns ?? 2
      const r = dist(p[0]!, p[1]!)
      const a0 = Math.atan2(p[1]!.y - p[0]!.y, p[1]!.x - p[0]!.x)
      // A share of the whole, so a spiral made larger keeps its people on the line.
      const rMin = r * 0.15
      return samples(Math.ceil(64 * turns), (u) => {
        const rad = rMin + (r - rMin) * u
        const a = a0 + (1 - u) * turns * Math.PI * 2
        return { x: p[0]!.x + rad * Math.cos(a), y: p[0]!.y + rad * Math.sin(a) }
      })
    }
    case 'block': {
      const spots = formSpots(form)
      if (!spots.length) return [p[0]!, p[1]!]
      const { files, rows, across, back } = blockFrame(form)
      const o = p[0]!
      const w = files - 1
      const d = rows - 1
      const at = (i: number, j: number): Pt => ({ x: o.x + across.x * i + back.x * j, y: o.y + across.y * i + back.y * j })
      return [at(0, 0), at(w, 0), at(w, d), at(0, d), at(0, 0)]
    }
  }
}

export const isClosed = (form: Form): boolean =>
  form.kind === 'circle' || form.kind === 'ellipse' || form.kind === 'polygon' || form.kind === 'star' ||
  ((form.kind === 'curve' || form.kind === 'freehand') && !!form.closed)

function samples(n: number, at: (u: number) => Pt): Pt[] {
  const out: Pt[] = []
  for (let i = 0; i <= n; i++) out.push(at(i / n))
  return out
}

function blockFrame(form: Form): { files: number; rows: number; across: Pt; back: Pt } {
  const files = Math.max(1, Math.min(form.files ?? 8, Math.max(1, form.slots.length)))
  const rows = Math.max(1, Math.ceil(form.slots.length / files))
  const a = form.points[0]!
  const b = form.points[1]!
  const d = dist(a, b)
  const dir = d > 1e-6 ? { x: (b.x - a.x) / d, y: (b.y - a.y) / d } : { x: 1, y: 0 }
  const fileGap = form.fileGap ?? (files > 1 ? d / (files - 1) : 2)
  const rowGap = form.rowGap ?? fileGap
  // Rows stack away from the audience: 90° counter-clockwise from the front row's direction.
  return { files, rows, across: { x: dir.x * fileGap, y: dir.y * fileGap }, back: { x: -dir.y * rowGap, y: dir.x * rowGap } }
}

/** Where each slot stands. */
export function formSpots(form: Form): Pt[] {
  const n = form.slots.length
  if (!n) return []
  if (form.kind === 'block') {
    const { files, across, back } = blockFrame(form)
    const o = form.points[0]!
    return form.slots.map((_, k) => {
      const row = Math.floor(k / files)
      const file = (k % files) + (form.staggered && row % 2 ? 0.5 : 0)
      return { x: o.x + across.x * file + back.x * row, y: o.y + across.y * file + back.y * row }
    })
  }
  const track = makeTrack(formOutline(form))
  const closed = isClosed(form)
  if (form.spacing === 'interval') {
    const gap = Math.max(0.1, form.interval)
    if (closed) return form.slots.map((_, i) => trackAt(track, (i * gap) % track.total))
    const start = (track.total - gap * (n - 1)) / 2
    return form.slots.map((_, i) => trackAt(track, start + i * gap))
  }
  if (n === 1) return [trackAt(track, closed ? 0 : track.total / 2)]
  const gap = track.total / (closed ? n : n - 1)
  return form.slots.map((_, i) => trackAt(track, i * gap))
}

export function formInterval(form: Form): number {
  if (form.kind === 'block') return form.fileGap ?? 2
  if (form.spacing === 'interval') return form.interval
  const n = form.slots.length
  if (n < 2) return 0
  return makeTrack(formOutline(form)).total / (isClosed(form) ? n : n - 1)
}

export const mapFormPoints = (form: Form, f: (p: Pt) => Pt): Form => ({ ...form, points: form.points.map(f) })

export const formMembers = (form: Form): PerformerId[] => form.slots.filter((s): s is PerformerId => s !== null)
