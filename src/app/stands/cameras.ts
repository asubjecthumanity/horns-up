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

const reachCache = new WeakMap<Show['sets'], Vector3[]>()

/**
 * Head and foot of everyone in every set, so a camera framed once stays right to the last picture. People parked off
 * the field do not count.
 */
function everyone(show: Show, venue: Venue): Vector3[] {
  const known = reachCache.get(show.sets)
  if (known) return known
  const { halfWidth, halfDepth } = venue.plan
  const out: Vector3[] = []
  for (const x of [-0.42, 0.42]) for (const z of [-0.5, 0.5]) out.push(new Vector3(x * halfWidth, 0, z * halfDepth))
  for (const set of show.sets) for (const p of Object.values(set.positions)) {
    const [x, z] = [p.x * STEP_METERS, halfDepth - p.y * STEP_METERS]
    if (Math.abs(x) <= halfWidth && Math.abs(z) <= halfDepth) out.push(new Vector3(x, 0, z), new Vector3(x, 2.1, z))
  }
  reachCache.set(show.sets, out)
  return out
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
  if (preset === 'top') {
    const fov = 28
    const half = Math.max(plan.halfDepth * 1.12, (plan.halfWidth * 1.08) / aspect)
    return { target: new Vector3(0, 0, 0), distance: half / Math.tan((fov / 2) * RAD), around: 0, above: Math.PI / 2 - 0.0005, fov }
  }
  if (preset === 'box') {
    const points = everyone(show, venue)
    // Centre the picture on the band from front rank to back, then open the lens until everybody fits.
    let aim = new Vector3(0, 0, 0)
    let s = spread(spots.box, aim, points)
    for (let i = 0; i < 3; i++) {
      const tilt = Math.asin(spots.box.y / spots.box.distanceTo(aim)) + (Math.atan(s.down) - Math.atan(s.up)) / 2
      aim = new Vector3(0, 0, spots.box.z - spots.box.y / Math.tan(tilt))
      s = spread(spots.box, aim, points)
    }
    const half = Math.max(s.across / aspect, s.up * 1.3, s.down * 1.3) * 1.09
    const fov = Math.max(14, Math.min(60, (2 * Math.atan(half)) / RAD))
    // The band sits a little low in the frame: more sky and lights, less empty track.
    const tilt = Math.max(0.05, Math.asin(spots.box.y / spots.box.distanceTo(aim)) - fov * RAD * 0.075)
    return lookingFrom(spots.box, new Vector3(0, 0, spots.box.z - spots.box.y / Math.tan(tilt)), fov)
  }
  if (preset === 'director') return lookingFrom(spots.director, new Vector3(0, 0.75, -plan.halfDepth * 0.25), Math.max(40, Math.min(68, 66 / Math.max(1, aspect / 1.4))))
  if (preset === 'front') return lookingFrom(spots.frontRow, new Vector3(0, 1.5, 0), Math.max(26, Math.min(60, 50 / aspect)))
  return lookingFrom(spots.sideline, new Vector3(plan.halfWidth * 0.02, 1.7, 0), Math.max(30, Math.min(58, 54 / aspect)))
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
