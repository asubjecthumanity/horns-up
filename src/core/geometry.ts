import type { Pt } from './types'

export const STEP_INCHES = 22.5
export const STEP_METERS = 0.5715

export const pt = (x: number, y: number): Pt => ({ x, y })
export const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y })
export const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y })
export const scale = (a: Pt, k: number): Pt => ({ x: a.x * k, y: a.y * k })
export const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
export const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y)
export const samePt = (a: Pt, b: Pt, eps = 1e-6): boolean => Math.abs(a.x - b.x) < eps && Math.abs(a.y - b.y) < eps

/** Rotates p about c. Positive degrees turn clockwise as drawn on screen (audience at the bottom). */
export function rotate(p: Pt, c: Pt, degrees: number): Pt {
  const r = (-degrees * Math.PI) / 180
  const cos = Math.cos(r)
  const sin = Math.sin(r)
  const dx = p.x - c.x
  const dy = p.y - c.y
  return { x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos }
}

export function centroid(points: Pt[]): Pt {
  if (!points.length) return { x: 0, y: 0 }
  let x = 0
  let y = 0
  for (const p of points) {
    x += p.x
    y += p.y
  }
  return { x: x / points.length, y: y / points.length }
}

export function bounds(points: Pt[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of points) {
    if (p.x < minX) minX = p.x
    if (p.x > maxX) maxX = p.x
    if (p.y < minY) minY = p.y
    if (p.y > maxY) maxY = p.y
  }
  return { minX, minY, maxX, maxY }
}

/** Facing in degrees (0 = toward the audience, 90 = side 2) for a direction of travel. */
export function headingOf(dx: number, dy: number): number {
  const deg = (Math.atan2(dx, -dy) * 180) / Math.PI
  return (deg + 360) % 360
}

/** Signed smallest turn from a to b, in (-180, 180]. */
export function turnBetween(a: number, b: number): number {
  let d = (b - a) % 360
  if (d > 180) d -= 360
  if (d <= -180) d += 360
  return d
}

/** A polyline with its running arc length, for "where is the point s steps along". */
export interface Track {
  points: Pt[]
  lengths: number[]
  total: number
}

export function makeTrack(points: Pt[]): Track {
  const pts: Pt[] = []
  for (const p of points) if (!pts.length || dist(pts[pts.length - 1]!, p) > 1e-9) pts.push(p)
  if (!pts.length) pts.push({ x: 0, y: 0 })
  const lengths = [0]
  for (let i = 1; i < pts.length; i++) lengths.push(lengths[i - 1]! + dist(pts[i - 1]!, pts[i]!))
  return { points: pts, lengths, total: lengths[lengths.length - 1]! }
}

/** Point at arc length s. Runs straight on past either end. */
export function trackAt(track: Track, s: number): Pt {
  const { points, lengths, total } = track
  const n = points.length
  if (n === 1) return points[0]!
  let i: number
  if (s <= 0) i = 1
  else if (s >= total) i = n - 1
  else {
    let lo = 1
    let hi = n - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (lengths[mid]! < s) lo = mid + 1
      else hi = mid
    }
    i = lo
  }
  const a = points[i - 1]!
  const b = points[i]!
  const seg = lengths[i]! - lengths[i - 1]!
  return lerp(a, b, seg ? (s - lengths[i - 1]!) / seg : 0)
}

/** Arc length of the closest point on the track to p. */
export const trackProject = (track: Track, p: Pt): number => trackNear(track, p, 0, 0).s

/**
 * Where the track comes nearest to p, looking only from `after` on. A track may cross itself or double back, so among
 * places that are as good to within `slack` steps, the one nearest to `hint` wins (by default the first).
 */
export function trackNear(track: Track, p: Pt, after: number, slack: number, hint = -Infinity): { s: number; off: number } {
  const spots: { s: number; off: number }[] = []
  let best = Infinity
  for (let i = 1; i < track.points.length; i++) {
    if (track.lengths[i]! < after) continue
    const a = track.points[i - 1]!
    const b = track.points[i]!
    const seg = track.lengths[i]! - track.lengths[i - 1]!
    const from = Math.max(0, (after - track.lengths[i - 1]!) / seg)
    const t = Math.max(from, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (seg * seg)))
    const off = dist(lerp(a, b, t), p)
    best = Math.min(best, off)
    spots.push({ s: track.lengths[i - 1]! + t * seg, off })
  }
  let pick = { s: Math.max(0, after), off: spots.length ? Infinity : dist(track.points[0]!, p) }
  for (const spot of spots) {
    if (spot.off > best + slack + 1e-9) continue
    if (pick.off === Infinity || (hint !== -Infinity && Math.abs(spot.s - hint) < Math.abs(pick.s - hint) - 1e-9)) pick = spot
  }
  return pick
}

/** The stretch of a track between two arc lengths, without points that change nothing. Runs straight on past the ends. */
export function trackSlice(track: Track, from: number, to: number): Pt[] {
  const points = [trackAt(track, from), ...track.points.filter((_, i) => track.lengths[i]! > from + 1e-6 && track.lengths[i]! < to - 1e-6), trackAt(track, to)]
  const out: Pt[] = []
  points.forEach((p, i) => {
    const last = out.at(-1)
    const next = points[i + 1]
    if (last && dist(last, p) < 1e-6) return
    if (last && next && dist(last, p) + dist(p, next) - dist(last, next) < 1e-9) return
    out.push(p)
  })
  return out
}

/** Centripetal Catmull-Rom through the points, as a dense polyline. Passes exactly through every point. */
export function smoothPath(points: Pt[], closed = false, perSegment = 24): Pt[] {
  const n = points.length
  if (n < 3 && !closed) return points.slice()
  if (n < 3) return points.slice()
  const at = (i: number): Pt => {
    if (closed) return points[((i % n) + n) % n]!
    if (i < 0) return { x: 2 * points[0]!.x - points[1]!.x, y: 2 * points[0]!.y - points[1]!.y }
    if (i >= n) return { x: 2 * points[n - 1]!.x - points[n - 2]!.x, y: 2 * points[n - 1]!.y - points[n - 2]!.y }
    return points[i]!
  }
  const out: Pt[] = []
  const segments = closed ? n : n - 1
  for (let i = 0; i < segments; i++) {
    const p0 = at(i - 1)
    const p1 = at(i)
    const p2 = at(i + 1)
    const p3 = at(i + 2)
    const t0 = 0
    const t1 = t0 + Math.max(1e-4, Math.sqrt(dist(p0, p1)))
    const t2 = t1 + Math.max(1e-4, Math.sqrt(dist(p1, p2)))
    const t3 = t2 + Math.max(1e-4, Math.sqrt(dist(p2, p3)))
    for (let k = 0; k < perSegment; k++) {
      const t = t1 + ((t2 - t1) * k) / perSegment
      const a1 = mix(p0, p1, (t1 - t) / (t1 - t0), (t - t0) / (t1 - t0))
      const a2 = mix(p1, p2, (t2 - t) / (t2 - t1), (t - t1) / (t2 - t1))
      const a3 = mix(p2, p3, (t3 - t) / (t3 - t2), (t - t2) / (t3 - t2))
      const b1 = mix(a1, a2, (t2 - t) / (t2 - t0), (t - t0) / (t2 - t0))
      const b2 = mix(a2, a3, (t3 - t) / (t3 - t1), (t - t1) / (t3 - t1))
      out.push(mix(b1, b2, (t2 - t) / (t2 - t1), (t - t1) / (t2 - t1)))
    }
  }
  out.push(closed ? points[0]! : points[n - 1]!)
  return out
}
const mix = (a: Pt, b: Pt, wa: number, wb: number): Pt => ({ x: a.x * wa + b.x * wb, y: a.y * wa + b.y * wb })

/** Circle through three points, or null when they are in line. */
export function circleThrough(a: Pt, b: Pt, c: Pt): { center: Pt; radius: number } | null {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y))
  if (Math.abs(d) < 1e-6) return null
  const a2 = a.x * a.x + a.y * a.y
  const b2 = b.x * b.x + b.y * b.y
  const c2 = c.x * c.x + c.y * c.y
  const center = {
    x: (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d,
    y: (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d,
  }
  return { center, radius: dist(center, a) }
}
