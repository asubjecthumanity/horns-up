import { Vector3, type Color } from 'three'
import { STEP_METERS } from '@core/geometry'
import type { Compiled } from '@core/motion'
import { BODY, BONE, BONES } from './figure'
import { newCarry, SILK, type Carry, type Gear } from './gear'

/** What makes one performer different from the next. */
export interface Person {
  gear: Gear
  scale: number
  skin: Color
  hair: Color
  /** A little of nobody standing exactly alike, in radians. */
  turn: number
}

/** Each performer is one row of the rig texture: three texels per bone, then skin and hair. */
export const RIG_WIDTH = 48
const RAD = Math.PI / 180
const THIGH = BODY.hipY - BODY.kneeY
const SHIN = BODY.kneeY - BODY.ankleY
const LEG = THIGH + SHIN
const UPPER = BODY.shoulderY - BODY.elbowY
const FORE = BODY.elbowY - BODY.handY

const wrap = (a: number): number => {
  const r = (a + Math.PI) % (Math.PI * 2)
  return (r < 0 ? r + Math.PI * 2 : r) - Math.PI
}
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
const smooth = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t))

/**
 * How far the toe is up (degrees) through one stride of a roll step. 0 to 1 the foot is on the ground, heel first
 * and rolling through; 1 to 2 it swings to the next count.
 */
const ROLL: [number, number][] = [[0, 20], [0.22, 0], [0.58, 0], [1, -34], [1.3, -30], [1.75, 14], [2, 20]]
function roll(phase: number): number {
  for (let i = 1; i < ROLL.length; i++) {
    const [t1, a1] = ROLL[i]!
    const [t0, a0] = ROLL[i - 1]!
    if (phase <= t1) return lerp(a0, a1, smooth((phase - t0) / (t1 - t0)))
  }
  return 20
}

/** Where a foot comes down on one count, for everybody. World metres and radians. */
interface Landing {
  at: Float64Array
  x: Float64Array
  z: Float64Array
  yaw: Float64Array
  /** 1 when that step travels backwards. */
  back: Float64Array
}

/**
 * Turns "everyone's spot at this count" into bodies. Feet are planted where the drill itself puts them, half a
 * stride ahead of the body, so nobody ever skates, whatever the path.
 */
export class Poser {
  readonly data: Float32Array
  private landings: Landing[]
  private loadedAt = NaN
  private kits: { gear: Gear; carry: Carry; arms: Float64Array }[]
  private kitOf: number[]
  private scratch: Float64Array
  private chest = new Float64Array(12)

  constructor(private compiled: Compiled, readonly people: Person[], private depth: number) {
    const n = people.length
    this.data = new Float32Array(Math.max(1, n) * RIG_WIDTH * 4)
    this.landings = Array.from({ length: 5 }, () => ({
      at: new Float64Array(n * 3), x: new Float64Array(n), z: new Float64Array(n), yaw: new Float64Array(n), back: new Float64Array(n),
    }))
    this.scratch = new Float64Array(n * 3)
    const gears = [...new Set(people.map((p) => p.gear))]
    this.kits = gears.map((gear) => ({ gear, carry: newCarry(), arms: new Float64Array(6 * 12) }))
    this.kitOf = people.map((p) => gears.indexOf(p.gear))
    people.forEach((p, i) => {
      const o = (i * RIG_WIDTH + BONES * 3) * 4
      this.data.set([p.skin.r, p.skin.g, p.skin.b, 0, p.hair.r, p.hair.g, p.hair.b, 0], o)
    })
  }

  /** The drill changed but the people did not. */
  follow(compiled: Compiled): void {
    this.compiled = compiled
    this.loadedAt = NaN
  }

  private land(out: Landing, count: number, before: Float64Array): void {
    const { compiled, scratch } = this
    const clamp = (c: number): number => Math.max(0, Math.min(compiled.total, c))
    compiled.frame(clamp(count), out.at)
    compiled.frame(clamp(count + 0.5), scratch)
    const { at } = out
    for (let i = 0; i < out.x.length; i++) {
      const k = i * 3
      const facing = at[k + 2]! * RAD
      const moved = Math.hypot(at[k]! - before[k]!, at[k + 1]! - before[k + 1]!)
      let [x, y, yaw, back] = [at[k]!, at[k + 1]!, facing, 0]
      if (moved > 0.02) {
        x = scratch[k]!
        y = scratch[k + 1]!
        // Forwards and slides point the feet along the path; past that people march backwards.
        const heading = Math.atan2(x - before[k]!, -(y - before[k + 1]!))
        let turn = wrap(heading - facing)
        if (Math.abs(turn) > 100 * RAD) {
          turn = wrap(turn + Math.PI)
          back = 1
        }
        yaw = facing + turn * smooth(moved / 0.25)
      }
      out.x[i] = x * STEP_METERS
      out.z[i] = (this.depth / 2 - y) * STEP_METERS
      out.yaw[i] = yaw
      out.back[i] = back
    }
  }

  private load(n: number): void {
    if (this.loadedAt === n) return
    const lead = new Float64Array(this.people.length * 3)
    this.compiled.frame(Math.max(0, Math.min(this.compiled.total, n - 3)), lead)
    let before: Float64Array = lead
    this.landings.forEach((l, j) => {
      this.land(l, n - 2 + j, before)
      before = l.at
    })
    this.loadedAt = n
  }

  /** `frame` is x, y, facing for everyone at `count`; `ground` gives the height of whatever is underfoot. */
  pose(frame: Float64Array, count: number, ground: (x: number, z: number) => number): void {
    const n = Math.floor(count + 1e-9)
    const u = Math.max(0, count - n)
    this.load(n)
    const up = smooth(count / 1.5)
    for (const kit of this.kits) {
      kit.gear.carry(kit.carry, count, up)
      solveArms(kit.carry, kit.arms)
    }
    const { data, chest } = this
    const [two, one, now, next, after] = this.landings as [Landing, Landing, Landing, Landing, Landing]
    // Left foot comes down on odd counts.
    const leftDown = n % 2 !== 0

    for (let i = 0; i < this.people.length; i++) {
      const person = this.people[i]!
      const s = person.scale
      const base = i * RIG_WIDTH * 4
      const x = frame[i * 3]! * STEP_METERS
      const z = (this.depth / 2 - frame[i * 3 + 1]!) * STEP_METERS
      const facing = frame[i * 3 + 2]! * RAD
      const floor = ground(x, z)

      const inStride = Math.hypot(now.x[i]! - two.x[i]!, now.z[i]! - two.z[i]!)
      const outStride = Math.hypot(after.x[i]! - now.x[i]!, after.z[i]! - now.z[i]!)
      const swingStride = Math.hypot(next.x[i]! - one.x[i]!, next.z[i]! - one.z[i]!)
      const swingTurn = wrap(next.yaw[i]! - one.yaw[i]!)
      const down = { x: now.x[i]!, z: now.z[i]!, yaw: now.yaw[i]!, lift: 0, tilt: tilt(u, lerp(inStride, outStride, u), now.back[i]!) }
      const e = smooth(u)
      const step = Math.min(1, swingStride / 0.6 + Math.abs(swingTurn) * 0.4)
      const swing = {
        x: lerp(one.x[i]!, next.x[i]!, e),
        z: lerp(one.z[i]!, next.z[i]!, e),
        yaw: one.yaw[i]! + swingTurn * e,
        lift: Math.sin(Math.PI * u) * 0.055 * step,
        tilt: tilt(1 + u, swingStride, lerp(one.back[i]!, next.back[i]!, u)),
      }

      // At the widest part of the stride the hips drop to what both legs can reach; in between they rise over the
      // straight leg, but not all the way, because a band glides instead of bouncing.
      const open = Math.min(RUN * s, lerp(gap(now, one, i), gap(next, now, i), u) / 2)
      const reach = Math.sqrt(Math.max(0.09, (LEG * s * 0.997) ** 2 - open * open))
      const under = Math.min(open, Math.hypot(down.x - x, down.z - z))
      const over = Math.sqrt((LEG * s * 0.999) ** 2 - under * under)
      const hipY = Math.min(BODY.hipY * s - 0.0006, lerp(reach, over, 0.78) + (BODY.ankleY + Math.min(0.03, under * 0.09)) * s)
      const twist = (wrap(down.yaw - facing) + wrap(swing.yaw - facing)) / 2
      const hipYaw = facing + twist * 0.55
      setTurn(data, base + BONE.hips * 12, hipYaw, s, x, floor + hipY - BODY.hipY * s, z)

      // Speed eases across each count, so the body leans into a step-off instead of snapping.
      const a = u < 0.5 ? 0.5 + u : u - 0.5
      const [p, q, r] = u < 0.5 ? [one, now, next] : [now, next, after]
      const vx = lerp(q.at[i * 3]! - p.at[i * 3]!, r.at[i * 3]! - q.at[i * 3]!, a) * STEP_METERS
      const vz = -lerp(q.at[i * 3 + 1]! - p.at[i * 3 + 1]!, r.at[i * 3 + 1]! - q.at[i * 3 + 1]!, a) * STEP_METERS
      const lean = 0.045 * Math.min(1, Math.hypot(vx, vz) / 0.6) * lerp(1, -0.4, lerp(now.back[i]!, next.back[i]!, u))
      setLean(chest, facing + person.turn, lean, s, x, floor + hipY + (1 - BODY.hipY) * s, z, 1)
      data.set(chest, base + BONE.chest * 12)
      const neckX = x + Math.sin(facing) * lean * 0.5 * s
      const neckZ = z + Math.cos(facing) * lean * 0.5 * s
      setLean(HEAD, facing + person.turn * 2, lean * 0.4, s, neckX, floor + hipY + (BODY.neckY - BODY.hipY) * s, neckZ, BODY.neckY)
      data.set(HEAD, base + BONE.head * 12)

      keepUnder(down, x, z, RUN * s)
      keepUnder(swing, x, z, RUN * s)
      leg(data, base, 1, leftDown ? down : swing, hipYaw, x, floor + hipY, z, floor, s)
      leg(data, base, -1, leftDown ? swing : down, hipYaw, x, floor + hipY, z, floor, s)

      const kit = this.kits[this.kitOf[i]!]!
      for (let b = 0; b < 6; b++) multiply(data, base + (BONE.upperL + b) * 12, chest, kit.arms, b * 12)
      if (kit.gear.silk) drape(data, base, chest, kit.carry.sway, vx, vz)
    }
  }
}

const HEAD = new Float64Array(12)

/** Past this reach people run: the feet stay under them and leave the ground instead of doing the splits. */
const RUN = 0.41
function keepUnder(foot: Foot, x: number, z: number, reach: number): void {
  const [dx, dz] = [foot.x - x, foot.z - z]
  const d = Math.hypot(dx, dz)
  if (d <= reach) return
  foot.x = x + (dx / d) * reach
  foot.z = z + (dz / d) * reach
  foot.lift += Math.min(0.16, (d - reach) * 0.45)
}

const gap = (a: Landing, b: Landing, i: number): number => Math.hypot(a.x[i]! - b.x[i]!, a.z[i]! - b.z[i]!)

function tilt(phase: number, stride: number, back: number): number {
  const amount = Math.min(1, stride / 1.0)
  // Backwards marching stays up on the platforms of the feet.
  const backwards = -(20 + 9 * Math.cos(Math.PI * phase))
  return lerp(roll(phase), backwards, back) * amount * RAD
}

// Matrices are 3 rows of 4, written straight into the rig texture.

function setTurn(out: Float32Array | Float64Array, o: number, yaw: number, s: number, x: number, y: number, z: number): void {
  const c = Math.cos(yaw) * s
  const n = Math.sin(yaw) * s
  out[o] = c; out[o + 1] = 0; out[o + 2] = n; out[o + 3] = x
  out[o + 4] = 0; out[o + 5] = s; out[o + 6] = 0; out[o + 7] = y
  out[o + 8] = -n; out[o + 9] = 0; out[o + 10] = c; out[o + 11] = z
}

/** Turned to `yaw`, tipped forward by `lean` about a point `pivot` up the body, which lands on x, y, z. */
function setLean(out: Float64Array, yaw: number, lean: number, s: number, x: number, y: number, z: number, pivot: number): void {
  const [cy, sy, cl, sl] = [Math.cos(yaw), Math.sin(yaw), Math.cos(lean), Math.sin(lean)]
  out[0] = cy * s; out[1] = sy * sl * s; out[2] = sy * cl * s; out[3] = x - out[1]! * pivot
  out[4] = 0; out[5] = cl * s; out[6] = -sl * s; out[7] = y - out[5]! * pivot
  out[8] = -sy * s; out[9] = cy * sl * s; out[10] = cy * cl * s; out[11] = z - out[9]! * pivot
}

function multiply(out: Float32Array, o: number, a: Float64Array, b: Float64Array, p: number): void {
  for (let r = 0; r < 12; r += 4) {
    const [m0, m1, m2, m3] = [a[r]!, a[r + 1]!, a[r + 2]!, a[r + 3]!]
    out[o + r] = m0 * b[p]! + m1 * b[p + 4]! + m2 * b[p + 8]!
    out[o + r + 1] = m0 * b[p + 1]! + m1 * b[p + 5]! + m2 * b[p + 9]!
    out[o + r + 2] = m0 * b[p + 2]! + m1 * b[p + 6]! + m2 * b[p + 10]!
    out[o + r + 3] = m0 * b[p + 3]! + m1 * b[p + 7]! + m2 * b[p + 11]! + m3
  }
}

/**
 * A limb bone from joint `a` toward `b`, hinged about `n`. Modelled hanging down from `rest`, so its own "up"
 * points back along the bone.
 */
function setBone(out: Float32Array | Float64Array, o: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, nx: number, ny: number, nz: number, rx: number, ry: number, s: number): void {
  let [yx, yy, yz] = [ax - bx, ay - by, az - bz]
  const l = Math.hypot(yx, yy, yz) || 1
  yx /= l; yy /= l; yz /= l
  const zx = ny * yz - nz * yy
  const zy = nz * yx - nx * yz
  const zz = nx * yy - ny * yx
  out[o] = nx * s; out[o + 1] = yx * s; out[o + 2] = zx * s; out[o + 3] = ax - (nx * rx + yx * ry) * s
  out[o + 4] = ny * s; out[o + 5] = yy * s; out[o + 6] = zy * s; out[o + 7] = ay - (ny * rx + yy * ry) * s
  out[o + 8] = nz * s; out[o + 9] = yz * s; out[o + 10] = zz * s; out[o + 11] = az - (nz * rx + yz * ry) * s
}

interface Foot { x: number; z: number; yaw: number; lift: number; tilt: number }

function leg(out: Float32Array, base: number, side: 1 | -1, foot: Foot, hipYaw: number, x: number, hipY: number, z: number, floor: number, s: number): void {
  const [thigh, shin, ankle] = side > 0 ? [BONE.thighL, BONE.shinL, BONE.footL] : [BONE.thighR, BONE.shinR, BONE.footR]
  const hx = x + Math.cos(hipYaw) * BODY.hipX * s * side
  const hz = z - Math.sin(hipYaw) * BODY.hipX * s * side
  const [cf, sf] = [Math.cos(foot.yaw), Math.sin(foot.yaw)]
  const [ct, st] = [Math.cos(foot.tilt), Math.sin(foot.tilt)]

  // Toe up rolls on the heel, heel up rolls on the ball of the foot.
  const pivot = (foot.tilt > 0 ? -0.06 : 0.12) * s
  const lift = BODY.ankleY * s * ct - pivot * st
  const along = pivot - BODY.ankleY * s * st - pivot * ct
  const track = BODY.hipX * 0.82 * s * side
  let ax = foot.x + cf * track + sf * along
  let ay = floor + foot.lift * s + lift
  let az = foot.z - sf * track + cf * along

  let [dx, dy, dz] = [ax - hx, ay - hipY, az - hz]
  let d = Math.hypot(dx, dy, dz)
  const most = LEG * s * 0.9995
  if (d > most) {
    const k = most / d
    dx *= k; dy *= k; dz *= k
    d = most
    ax = hx + dx; ay = hipY + dy; az = hz + dz
  }
  const [ux, uy, uz] = [dx / d, dy / d, dz / d]
  const knee = foot.yaw * 0.6 + (foot.yaw + wrap(hipYaw - foot.yaw)) * 0.4
  const [px, pz] = [Math.sin(knee), Math.cos(knee)]
  const l1 = THIGH * s
  const l2 = SHIN * s
  const a = (l1 * l1 + d * d - l2 * l2) / (2 * d)
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a))
  // Hinge axis: across the leg, square to both the leg and the way the knee points.
  let [nx, ny, nz] = [-pz * uy, pz * ux - px * uz, px * uy]
  const nl = Math.hypot(nx, ny, nz) || 1
  nx /= nl; ny /= nl; nz /= nl
  const [fx, fy, fz] = [uy * nz - uz * ny, uz * nx - ux * nz, ux * ny - uy * nx]
  const kx = hx + ux * a + fx * h
  const ky = hipY + uy * a + fy * h
  const kz = hz + uz * a + fz * h

  setBone(out, base + thigh * 12, hx, hipY, hz, kx, ky, kz, nx, ny, nz, side * BODY.hipX, BODY.hipY, s)
  setBone(out, base + shin * 12, kx, ky, kz, ax, ay, az, nx, ny, nz, side * BODY.hipX, BODY.kneeY, s)

  const o = base + ankle * 12
  const [rx, ry] = [side * BODY.hipX, BODY.ankleY]
  out[o] = cf * s; out[o + 1] = -sf * st * s; out[o + 2] = sf * ct * s; out[o + 3] = ax - (cf * rx - sf * st * ry) * s
  out[o + 4] = 0; out[o + 5] = ct * s; out[o + 6] = st * s; out[o + 7] = ay - ct * ry * s
  out[o + 8] = -sf * s; out[o + 9] = -cf * st * s; out[o + 10] = cf * ct * s; out[o + 11] = az - (-sf * rx - cf * st * ry) * s
}

const D = new Vector3()
const N = new Vector3()
const F = new Vector3()
const K = new Vector3()

function solveArms(c: Carry, out: Float64Array): void {
  for (const side of [1, -1]) {
    const hand = side > 0 ? c.handL : c.handR
    const pole = side > 0 ? c.elbowL : c.elbowR
    const [sx, sy] = [side * BODY.shoulderX, BODY.shoulderY]
    D.set(hand.x - sx, hand.y - sy, hand.z)
    const d = Math.min(D.length(), (UPPER + FORE) * 0.9995)
    D.normalize()
    N.crossVectors(D, pole).normalize()
    F.crossVectors(N, D)
    const a = (UPPER * UPPER + d * d - FORE * FORE) / (2 * d)
    const h = Math.sqrt(Math.max(0, UPPER * UPPER - a * a))
    K.set(sx, sy, 0).addScaledVector(D, a).addScaledVector(F, h)
    const o = side > 0 ? 0 : 24
    setBone(out, o, sx, sy, 0, K.x, K.y, K.z, N.x, N.y, N.z, sx, BODY.shoulderY, 1)
    setBone(out, o + 12, K.x, K.y, K.z, sx + D.x * d, sy + D.y * d, D.z * d, N.x, N.y, N.z, sx, BODY.elbowY, 1)
  }
  for (const [i, m] of [c.held, c.held2].entries()) {
    const e = m.elements
    for (let r = 0; r < 3; r++) for (let k = 0; k < 4; k++) out[48 + i * 12 + r * 4 + k] = e[k * 4 + r]!
  }
}

/** The silk streams from the pole: away from the way it is moving, down with its weight, and out on a light breeze. */
function drape(out: Float32Array, base: number, chest: Float64Array, sway: Vector3, vx: number, vz: number): void {
  const pole = base + BONE.held * 12
  const o = base + BONE.held2 * 12
  const tx = chest[0]! * sway.x + chest[1]! * sway.y + chest[2]! * sway.z + vx
  const ty = chest[4]! * sway.x + chest[5]! * sway.y + chest[6]! * sway.z
  const tz = chest[8]! * sway.x + chest[9]! * sway.y + chest[10]! * sway.z + vz
  D.set(0.62 - tx * 1.3, -0.3 - ty * 1.3, 0.12 - tz * 1.3).normalize()
  N.set(out[pole + 1]!, out[pole + 5]!, out[pole + 9]!)
  const s = N.length()
  N.divideScalar(s)
  // Cloth can shear along the pole but never folds flat onto it.
  D.addScaledVector(N, -0.62 * D.dot(N)).normalize()
  F.crossVectors(D, N).normalize()
  D.multiplyScalar(SILK.fly * s)
  for (let r = 0; r < 3; r++) {
    const axis = N.getComponent(r)
    out[o + r * 4] = D.getComponent(r)
    out[o + r * 4 + 1] = axis * SILK.height * s
    out[o + r * 4 + 2] = F.getComponent(r) * s
    out[o + r * 4 + 3] = out[pole + r * 4 + 3]! + axis * SILK.bottom * s
  }
}
