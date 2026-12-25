import { Vector3 } from 'three'
import type { Show } from '@core/types'
import { STEP_METERS } from '@core/geometry'
import type { Venue } from './venue'

export type CameraPreset = 'box' | 'director' | 'front' | 'field' | 'top' | 'performer' | 'free'

/** A camera on an arm: it looks at `target` from `distance` away. Angles are radians. */
export interface CameraPose {
  target: Vector3
  distance: number
  /** Around the field: 0 is on the audience side. */
  around: number
  /** Up from the ground: 0 is level, a quarter turn looks straight down. */
  above: number
  /** Vertical, in degrees. */
  fov: number
}

export const eyeOf = (p: CameraPose, out = new Vector3()): Vector3 =>
  out.set(Math.sin(p.around) * Math.cos(p.above), Math.sin(p.above), Math.cos(p.around) * Math.cos(p.above)).multiplyScalar(p.distance).add(p.target)

export function lookingFrom(eye: Vector3, target: Vector3, fov: number): CameraPose {
  const d = eye.clone().sub(target)
  const distance = d.length()
  return { target: target.clone(), distance, around: Math.atan2(d.x, d.z), above: Math.asin(d.y / distance), fov }
}

/** The ground the drill covers over the whole show, so a camera chosen once stays right to the last set. */
export function covered(show: Show, venue: Venue): Vector3[] {
  const { halfWidth, halfDepth } = venue.plan
  let [x0, x1, z0, z1] = [-halfWidth * 0.5, halfWidth * 0.5, -halfDepth * 0.45, halfDepth * 0.55]
  for (const set of show.sets) for (const p of Object.values(set.positions)) {
    const x = Math.max(-halfWidth * 1.1, Math.min(halfWidth * 1.1, p.x * STEP_METERS))
    const z = Math.max(-halfDepth * 1.1, Math.min(halfDepth * 1.1, halfDepth - p.y * STEP_METERS))
    x0 = Math.min(x0, x)
    x1 = Math.max(x1, x)
    z0 = Math.min(z0, z)
    z1 = Math.max(z1, z)
  }
  return [x0, x1].flatMap((x) => [z0, z1].flatMap((z) => [new Vector3(x, 0, z), new Vector3(x, 2.1, z)]))
}

const RAD = Math.PI / 180

/** Widest half-angles needed to hold every point, looking from `eye` at `target`. */
function spread(eye: Vector3, target: Vector3, points: Vector3[]): { across: number; up: number; down: number } {
  const f = target.clone().sub(eye).normalize()
  const r = f.clone().cross(new Vector3(0, 1, 0)).normalize()
  const u = r.clone().cross(f)
  const out = { across: 0, up: 0, down: 0 }
  for (const p of points) {
    const d = p.clone().sub(eye)
    const z = d.dot(f)
    if (z < 0.5) continue
    out.across = Math.max(out.across, Math.abs(d.dot(r)) / z)
    out.up = Math.max(out.up, d.dot(u) / z)
    out.down = Math.max(out.down, -d.dot(u) / z)
  }
  return out
}

export function presetPose(preset: Exclude<CameraPreset, 'performer' | 'free'>, show: Show, venue: Venue, aspect: number): CameraPose {
  const { spots, plan } = venue
  const points = covered(show, venue)
  const fit = (eye: Vector3, target: Vector3, least: number, most: number): number => {
    const s = spread(eye, target, points)
    const half = Math.max(s.across / aspect, s.up, s.down) * 1.05
    return Math.max(least, Math.min(most, (2 * Math.atan(half)) / RAD))
  }
  if (preset === 'top') {
    const fov = 28
    const half = Math.max(plan.halfDepth * 1.12, (plan.halfWidth * 1.08) / aspect)
    return { target: new Vector3(0, 0, 0), distance: half / Math.tan((fov / 2) * RAD), around: 0, above: Math.PI / 2 - 0.0005, fov }
  }
  if (preset === 'box') {
    // Aim a little in front of the middle so the near and far edges of the band sit evenly in the picture.
    const target = new Vector3(0, 0, plan.halfDepth * 0.16)
    return lookingFrom(spots.box, target, fit(spots.box, target, 20, 58))
  }
  if (preset === 'director') return lookingFrom(spots.director, new Vector3(0, 0.75, -plan.halfDepth * 0.25), Math.max(40, Math.min(68, 66 / Math.max(1, aspect / 1.4))))
  if (preset === 'front') return lookingFrom(spots.frontRow, new Vector3(0, 1.2, -plan.halfDepth * 0.1), Math.max(34, Math.min(60, 62 / aspect)))
  return lookingFrom(spots.sideline, new Vector3(plan.halfWidth * 0.12, 1.25, 0), Math.max(34, Math.min(58, 58 / aspect)))
}

export function blend(a: CameraPose, b: CameraPose, t: number): CameraPose {
  let turn = b.around - a.around
  turn -= Math.PI * 2 * Math.round(turn / (Math.PI * 2))
  return {
    target: a.target.clone().lerp(b.target, t),
    distance: a.distance * (b.distance / a.distance) ** t,
    around: a.around + turn * t,
    above: a.above + (b.above - a.above) * t,
    fov: a.fov + (b.fov - a.fov) * t,
  }
}
