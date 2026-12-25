import { Euler, Matrix4, Quaternion, Vector3 } from 'three'
import type { Equipment } from '@core/types'
import { BONE, BODY, type Hat } from './figure'
import { PAINT } from './paint'
import { bend, type Sculptor, type V3 } from './mesh'

/** Where the hands and the thing in them are, in the upper body's own space. The arms are solved from this. */
export interface Carry {
  handL: Vector3
  handR: Vector3
  /** Which way each elbow points. */
  elbowL: Vector3
  elbowR: Vector3
  held: Matrix4
  held2: Matrix4
  /** Speed of the flag's tip in metres per count, so the silk can trail behind it. */
  sway: Vector3
}

export const newCarry = (): Carry => ({
  handL: new Vector3(), handR: new Vector3(), elbowL: new Vector3(), elbowR: new Vector3(), held: new Matrix4(), held2: new Matrix4(), sway: new Vector3(),
})

export interface Gear {
  /** Replaces the uniform hat when the instrument is in the way of it. */
  hat?: Hat
  silk?: boolean
  build: (s: Sculptor) => void
  /** `up` runs from 0, at rest before the show, to 1, playing. */
  carry: (out: Carry, count: number, up: number) => void
}

const v = (p: V3): Vector3 => new Vector3(p[0], p[1], p[2])
const quat = (pitch: number, yaw: number, roll: number): Quaternion =>
  new Quaternion().setFromEuler(new Euler((pitch * Math.PI) / 180, (yaw * Math.PI) / 180, (roll * Math.PI) / 180, 'YXZ'))
const ease = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t))
const mod = (a: number, n: number): number => ((a % n) + n) % n
const ONE = new Vector3(1, 1, 1)
const tmpP = new Vector3()
const tmpQ = new Quaternion()
const X = new Vector3()
const Y = new Vector3()
const Z = new Vector3()

/** z runs along `dir`. */
function aim(out: Matrix4, from: Vector3, dir: Vector3): void {
  Z.copy(dir).normalize()
  X.set(0, 1, 0).cross(Z).normalize()
  Y.crossVectors(Z, X)
  out.makeBasis(X, Y, Z).setPosition(from)
}

/** y runs along `dir`, for poles, rifles and blades. */
function plant(out: Matrix4, from: Vector3, dir: Vector3): void {
  Y.copy(dir).normalize()
  Z.set(0, 0, 1).addScaledVector(Y, -Y.z).normalize()
  X.crossVectors(Y, Z)
  out.makeBasis(X, Y, Z).setPosition(from)
}

interface Hold { at: V3; pitch?: number; yaw?: number; roll?: number }

/** Anything blown: one hold for playing, one for standing by, and where the hands go on the instrument. */
function wind(up: Hold, down: Hold, left: V3, right: V3, opts: { elbowL?: V3; elbowR?: V3; slide?: boolean } = {}): Gear['carry'] {
  const [upAt, downAt] = [v(up.at), v(down.at)]
  const upQ = quat(up.pitch ?? 0, up.yaw ?? 0, up.roll ?? 0)
  const downQ = quat(down.pitch ?? 0, down.yaw ?? 0, down.roll ?? 0)
  const [l, r] = [v(left), v(right)]
  const [el, er] = [v(opts.elbowL ?? [0.75, -0.8, -0.1]), v(opts.elbowR ?? [-0.75, -0.8, -0.1])]
  return (out, count, t) => {
    out.held.compose(tmpP.lerpVectors(downAt, upAt, t), tmpQ.slerpQuaternions(downQ, upQ, t), ONE)
    out.held2.copy(out.held)
    if (opts.slide) {
      const beat = Math.floor(count)
      const from = SLIDE[mod(beat - 1, SLIDE.length)]!
      const to = SLIDE[mod(beat, SLIDE.length)]!
      const out2 = (from + (to - from) * ease((count - beat) / 0.3)) * t
      out.held2.multiply(M.makeTranslation(0, 0, out2))
    }
    out.handL.copy(l).applyMatrix4(out.held)
    out.handR.copy(r).applyMatrix4(out.held2)
    out.elbowL.copy(el)
    out.elbowR.copy(er)
  }
}
const M = new Matrix4()
const SLIDE = [0.06, 0.2, 0.12, 0.3, 0.02, 0.18, 0.26, 0.1]

/** Guard work is a loop of held shapes with an easy sweep between them, two counts each. */
interface Shape { l: V3; r: V3 }
function shapes(rest: Shape, loop: Shape[], reach: number): (l: Vector3, r: Vector3, count: number, up: number) => void {
  const a = new Vector3()
  const b = new Vector3()
  return (l, r, count, up) => {
    const at = mod(count, loop.length * 4)
    const i = Math.floor(at / 4)
    const from = loop[i]!
    const to = loop[(i + 1) % loop.length]!
    const t = ease((at - i * 4 - 1.6) / 2.4)
    l.set(...from.l).lerp(a.set(...to.l), t)
    r.set(...from.r).lerp(b.set(...to.r), t)
    l.lerp(a.set(...rest.l), 1 - up)
    r.lerp(b.set(...rest.r), 1 - up)
    // Hands keep their distance along the pole while it turns.
    r.sub(l).setLength(reach).add(l)
  }
}

const FLAG = shapes(
  { l: [-0.1, 1.0, 0.24], r: [-0.17, 1.5, 0.2] },
  [
    { l: [-0.06, 1.06, 0.28], r: [-0.16, 1.55, 0.3] },
    { l: [0.16, 1.16, 0.28], r: [-0.2, 1.52, 0.34] },
    { l: [0.02, 1.12, 0.3], r: [0.04, 1.62, 0.32] },
    { l: [-0.16, 1.18, 0.28], r: [0.2, 1.5, 0.36] },
  ],
  0.5,
)
const RIFLE = shapes(
  { l: [-0.13, 0.98, 0.2], r: [-0.18, 1.36, 0.16] },
  [
    { l: [0.12, 1.08, 0.3], r: [-0.14, 1.36, 0.32] },
    { l: [0.19, 1.3, 0.36], r: [-0.19, 1.32, 0.36] },
    { l: [-0.02, 1.06, 0.32], r: [-0.04, 1.44, 0.34] },
    { l: [-0.12, 1.12, 0.3], r: [0.15, 1.38, 0.34] },
  ],
  0.38,
)

/** Two-handed drumming: the right stick lands on the count, the left on the "and". */
function drumming(right: V3, rightTip: V3, left: V3, leftTip: V3, lift: V3, wander = 0): Gear['carry'] {
  const tip = new Vector3()
  const swing = v(lift)
  const one = (hand: Vector3, held: Matrix4, at: V3, to: V3, side: number, phase: number, up: number): void => {
    const h = Math.abs(Math.sin(Math.PI * phase)) * up
    const drift = wander * Math.sin(phase * Math.PI * 0.5) * up
    hand.set(at[0] + drift + swing.x * side * h * 0.45, at[1] + swing.y * h * 0.45, at[2] + swing.z * h)
    tip.set(to[0] + drift + swing.x * side * h, to[1] + swing.y * h, to[2] + swing.z * h)
    aim(held, hand, tip.sub(hand))
  }
  return (out, count, up) => {
    one(out.handR, out.held2, right, rightTip, -1, count, up)
    one(out.handL, out.held, left, leftTip, 1, count + 0.5, up)
    out.elbowL.set(0.55, -0.7, -0.6)
    out.elbowR.set(-0.55, -0.7, -0.6)
  }
}

// ───────────────────────── Shapes

/** A bell: narrow pipe opening late and fast, with a rolled lip and a dark throat. */
function bell(s: Sculptor, from: number, to: number, pipe: number, mouth: number): void {
  const steps = s.fine ? 9 : 4
  const out: [number, number][] = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    out.push([from + (to - from) * (1 - (1 - t) ** 1.6), pipe + (mouth - pipe) * (0.22 * t + 0.78 * t ** 4.2)])
  }
  s.spin(out, 20)
  const inside = out.slice(-Math.max(3, steps - 3)).map(([z, r]): [number, number] => [z - 0.002, r * 0.96]).reverse()
  s.spin([[to, mouth], ...inside, [inside.at(-1)![0], 0]], 20)
}

function valves(s: Sculptor, x: number, y: number, z: number, h: number, r: number): void {
  if (s.fine) for (let i = -1; i <= 1; i++) s.tube([[x, y - h / 2, z + i * r * 2.15], [x, y + h / 2, z + i * r * 2.15]], r, 8, { capped: true })
  else s.box(r * 2, h, r * 6, x, y, z)
}

const buildTrumpet = (s: Sculptor): void => {
  s.at(0, 0, 0).paint(PAINT.brass).on(BONE.held)
  s.tube([[0, 0, 0], [0, 0, 0.03], [0, 0, 0.36]], [0.011, 0.006, 0.0065], 6)
  if (s.fine) {
    s.tube(bend([[0, 0, 0.36], [0, -0.012, 0.395], [0, -0.05, 0.4], [0, -0.075, 0.36], [0, -0.078, 0.25]], 3), 0.0068, 6)
    s.tube(bend([[0.018, 0.004, 0.1], [0.016, -0.03, 0.06], [0.012, -0.07, 0.085], [0, -0.078, 0.2]], 3), 0.0068, 6)
  }
  valves(s, 0.004, -0.035, 0.225, 0.13, 0.0125)
  s.at(0.018, 0.004, 0)
  bell(s, 0.09, 0.505, 0.0075, 0.066)
}

const buildMellophone = (s: Sculptor): void => {
  s.at(0, 0, 0).paint(PAINT.brass).on(BONE.held)
  s.tube([[0, 0, 0], [0, 0, 0.03], [0, 0, 0.26]], [0.012, 0.007, 0.008], 6)
  const loop: V3[] = []
  const n = s.fine ? 14 : 7
  for (let i = 0; i <= n; i++) loop.push([0.012, -0.055 + Math.cos((i / n) * Math.PI * 2) * 0.062, 0.2 + Math.sin((i / n) * Math.PI * 2) * 0.1])
  s.tube(loop, 0.011, 6, { closed: true })
  valves(s, -0.004, -0.05, 0.2, 0.14, 0.015)
  s.at(0.03, 0.006, 0)
  bell(s, 0.08, 0.455, 0.012, 0.13)
}

const buildBaritone = (s: Sculptor): void => {
  s.at(0, 0, 0).paint(PAINT.brass).on(BONE.held)
  s.tube([[0, 0, 0], [0, 0, 0.04], [0, -0.01, 0.4]], [0.014, 0.009, 0.012], 6)
  s.tube(bend([[0, -0.01, 0.4], [0, -0.05, 0.45], [0, -0.12, 0.42], [0, -0.135, 0.3], [0, -0.135, 0.14], [0.02, -0.09, 0.08], [0.04, -0.02, 0.12]], s.fine ? 3 : 1), 0.019, 7)
  valves(s, -0.01, -0.075, 0.27, 0.19, 0.02)
  s.at(0.045, 0.0, 0)
  bell(s, 0.1, 0.63, 0.021, 0.135)
}

const buildTuba = (s: Sculptor): void => {
  s.at(0, 0, 0).paint(PAINT.brass).on(BONE.held)
  s.tube(bend([[0, 0, 0], [0.02, -0.005, 0.1], [0.1, 0.0, 0.2], [0.17, 0.02, 0.16]], 3), 0.011, 6)
  s.tube(bend([[0.21, -0.03, 0.3], [0.21, -0.05, 0.05], [0.21, -0.03, -0.26], [0.21, 0.05, -0.36], [0.21, 0.15, -0.3], [0.21, 0.17, -0.1], [0.21, 0.16, 0.05]], s.fine ? 4 : 2),
    s.fine ? Array.from({ length: 25 }, (_, i) => 0.028 + i * 0.0014) : Array.from({ length: 13 }, (_, i) => 0.028 + i * 0.0028), 9)
  valves(s, 0.17, -0.06, 0.24, 0.2, 0.024)
  s.at(0.21, 0.16, 0)
  bell(s, 0, 0.62, 0.062, 0.235)
}

const buildTrombone = (s: Sculptor): void => {
  s.at(0, 0, 0).paint(PAINT.brass).on(BONE.held)
  s.tube([[0, 0, 0], [0, 0, 0.03], [0, 0, 0.6]], [0.013, 0.006, 0.006], 6)
  s.tube([[0, -0.085, 0.02], [0, -0.085, 0.6]], 0.006, 6)
  s.tube([[0, 0, 0.09], [0, -0.085, 0.09]], 0.007, 5)
  s.tube(bend([[0, -0.085, 0.03], [0.05, -0.08, -0.02], [0.1, -0.05, -0.08], [0.105, -0.045, -0.24], [0.105, -0.01, -0.3], [0.105, 0.05, -0.28], [0.105, 0.06, -0.18]], s.fine ? 3 : 2), 0.0095, 7)
  s.at(0.105, 0.06, 0)
  bell(s, -0.18, 0.42, 0.011, 0.108)
  s.at(0, 0, 0).on(BONE.held2)
  s.tube([[0, 0, 0.13], [0, 0, 0.74]], 0.0088, 6)
  s.tube([[0, -0.085, 0.13], [0, -0.085, 0.74]], 0.0088, 6)
  s.tube(bend([[0, 0, 0.74], [0, -0.015, 0.78], [0, -0.07, 0.78], [0, -0.085, 0.74]], s.fine ? 3 : 1), 0.0088, 6)
  s.tube([[0, 0, 0.15], [0, -0.085, 0.15]], 0.007, 5)
}

const buildSousaphone = (s: Sculptor): void => {
  s.at(0, 0, 0).paint(PAINT.brass).on(BONE.chest)
  // The coil: over the left shoulder, under the right arm.
  const n = s.fine ? 30 : 14
  const coil: V3[] = []
  const thick: number[] = []
  for (let i = 0; i <= n; i++) {
    const t = i / n
    const a = -0.35 + t * (Math.PI * 2 + 0.2)
    const [c, d] = [Math.cos(a), -Math.sin(a)]
    coil.push([c * 0.265, 1.225 + c * 0.355, d * 0.31 + 0.02])
    thick.push(0.026 + t * 0.026)
  }
  s.tube(coil, thick, 10)
  // A second, thinner wrap in front carries the valves.
  s.tube(bend([[-0.02, 1.2, 0.33], [-0.16, 1.05, 0.3], [-0.2, 0.96, 0.16], [-0.1, 1.02, 0.34], [0.06, 1.24, 0.38], [0.14, 1.4, 0.3]], s.fine ? 4 : 2), 0.017, 7)
  valves(s, -0.07, 1.2, 0.36, 0.17, 0.021)
  s.tube(bend([[0.12, 1.4, 0.32], [0.1, 1.5, 0.29], [0.04, 1.57, 0.2], [0, 1.585, 0.115]], 3), 0.01, 6)
  const end = coil.at(-1)!
  s.tube(bend([end, [0.27, 1.72, -0.14], [0.24, 1.9, -0.2], [0.18, 2.06, -0.17], [0.13, 2.13, -0.05]], s.fine ? 4 : 2),
    s.fine ? Array.from({ length: 17 }, (_, i) => 0.052 + i * 0.0018) : Array.from({ length: 9 }, (_, i) => 0.052 + i * 0.0036), 11)
  s.place.makeRotationX(0.12).setPosition(0.13, 2.13, -0.06)
  bell(s, 0, 0.3, 0.08, 0.33)
  s.at(0, 0, 0)
}

const buildFlute = (s: Sculptor): void => {
  s.at(0, 0, 0).paint(PAINT.silver).on(BONE.held)
  s.tube([[0.07, 0, 0], [-0.6, 0, 0]], 0.0105, 7, { capped: true })
  if (s.fine) {
    s.ball(0, 0.004, 0.006, 0.02, 0.008, 0.012, 6)
    for (let i = 0; i < 9; i++) s.ball(-0.17 - i * 0.042, 0.01, 0.002, 0.012, 0.005, 0.012, 6)
  }
}

const buildClarinet = (s: Sculptor): void => {
  s.at(0, 0, 0).paint(PAINT.wood).on(BONE.held)
  s.tube([[0, 0, 0], [0, 0, 0.05], [0, 0, 0.09], [0, 0, 0.55], [0, 0, 0.6], [0, 0, 0.66]], [0.006, 0.011, 0.0145, 0.0145, 0.019, 0.036], 9)
  s.paint(PAINT.silver)
  if (s.fine) {
    for (const z of [0.09, 0.17, 0.36, 0.55]) s.tube([[0, 0, z], [0, 0, z + 0.008]], 0.0162, 9)
    for (let i = 0; i < 8; i++) s.ball(0, 0.015, 0.2 + i * 0.042, 0.007, 0.004, 0.008, 6)
  }
  s.tube([[0, 0, 0.653], [0, 0, 0.664]], 0.037, 9)
}

const buildSax = (s: Sculptor): void => {
  s.at(0, 0, 0).paint(PAINT.dark).on(BONE.held).tube([[0, 0, 0], [0, 0.006, 0.05]], [0.008, 0.012], 6)
  s.paint(PAINT.brass)
  s.tube(bend([[0, 0.006, 0.045], [0, 0.03, 0.09], [0, 0.0, 0.14], [0, -0.12, 0.13], [0, -0.32, 0.1], [0, -0.5, 0.075], [0, -0.575, 0.11], [0, -0.53, 0.175], [0, -0.4, 0.2], [0, -0.27, 0.22]], s.fine ? 3 : 1),
    s.fine ? Array.from({ length: 28 }, (_, i) => 0.011 + (i / 27) ** 1.5 * 0.036) : Array.from({ length: 10 }, (_, i) => 0.011 + (i / 9) ** 1.5 * 0.036), 9)
  s.place.makeRotationX(-Math.PI / 2 + 0.3).setPosition(0, -0.27, 0.22)
  bell(s, 0, 0.09, 0.046, 0.078)
  s.at(0, 0, 0)
  if (s.fine) {
    s.tube([[0.024, -0.14, 0.13], [0.03, -0.46, 0.09]], 0.004, 5)
    for (let i = 0; i < 6; i++) s.ball(0, -0.17 - i * 0.055, 0.148 - i * 0.008, 0.013, 0.013, 0.006, 6)
  }
}

/** One upright drum: painted shell, chrome hoops, pale head. */
function drum(s: Sculptor, x: number, top: number, z: number, r: number, h: number, sides = 20): void {
  s.at(x, top, z)
  s.paint(PAINT.shell).loft([{ y: -h, rx: r * 0.94, rz: r * 0.94 }, { y: -0.004, rx: r * 0.97, rz: r * 0.97 }], sides)
  s.paint(PAINT.silver).loft([{ y: -0.028, rx: r * 1.02, rz: r * 1.02 }, { y: 0.004, rx: r * 1.03, rz: r * 1.03 }, { y: 0.004, rx: r * 0.97, rz: r * 0.97 }], sides)
  s.loft([{ y: -h - 0.004, rx: r * 0.98, rz: r * 0.98 }, { y: -h + 0.022, rx: r, rz: r }], sides)
  if (s.fine) for (let i = 0; i < 10; i++) {
    const a = ((i + 0.5) / 10) * Math.PI * 2
    s.tube([[Math.sin(a) * r * 1.02, -h + 0.01, Math.cos(a) * r * 1.02], [Math.sin(a) * r * 1.02, -0.01, Math.cos(a) * r * 1.02]], 0.0045, 4)
  }
  s.paint(PAINT.head).loft([{ y: -0.002, rx: r * 0.985, rz: r * 0.985 }, { y: -0.002, rx: 0, rz: 0 }], sides)
  s.at(0, 0, 0)
}

function harness(s: Sculptor, z: number, y: number): void {
  s.at(0, 0, 0).paint(PAINT.dark).on(BONE.chest)
  for (const side of [1, -1]) s.tube(bend([[side * 0.12, 1.46, 0.02], [side * 0.115, 1.38, 0.125], [side * 0.1, 1.2, 0.13], [side * 0.07, y + 0.05, 0.15], [side * 0.07, y, z]], s.fine ? 3 : 1), 0.012, 5)
}

function sticks(s: Sculptor, length: number, ball = 0): void {
  s.at(0, 0, 0)
  for (const bone of [BONE.held, BONE.held2]) {
    s.paint(ball ? PAINT.dark : PAINT.white).on(bone).tube([[0, 0, -0.07], [0, 0, length]], [0.009, ball ? 0.009 : 0.006], 5, { capped: true })
    if (ball) s.paint(PAINT.white).ball(0, 0, length, ball, ball, ball * 0.8, 8)
  }
}

const buildSnare = (s: Sculptor): void => {
  s.on(BONE.chest)
  drum(s, 0, 1.03, 0.36, 0.178, 0.29, 24)
  s.paint(PAINT.shellTrim).at(0, 1.03, 0.36).loft([{ y: -0.17, rx: 0.1745, rz: 0.1745 }, { y: -0.12, rx: 0.175, rz: 0.175 }], 24)
  harness(s, 0.2, 0.92)
  sticks(s, 0.32)
}

const TENORS: [number, number, number][] = [[0.375, 0.24, 0.165], [0.135, 0.4, 0.15], [-0.135, 0.4, 0.14], [-0.36, 0.24, 0.155]]
const buildTenors = (s: Sculptor): void => {
  s.on(BONE.chest)
  for (const [x, z, r] of TENORS) drum(s, x, 1.02, z, r, 0.25, 18)
  drum(s, 0, 1.03, 0.215, 0.085, 0.16, 14)
  harness(s, 0.27, 0.94)
  sticks(s, 0.31, 0.02)
}

const buildBass = (s: Sculptor): void => {
  const [r, w] = [0.34, 0.36]
  s.place.makeRotationY(Math.PI / 2).setPosition(0, 1.08, 0.46)
  s.on(BONE.chest).paint(PAINT.shellTrim).spin([[-w / 2, r * 0.97], [w / 2, r * 0.97]], 26)
  s.paint(PAINT.silver)
  for (const side of [1, -1]) s.spin([[side * (w / 2 - 0.0) - 0.018, r * 1.01], [side * (w / 2) + 0.018, r * 1.02]], 26)
  s.paint(PAINT.head)
  s.spin([[w / 2 + 0.006, r * 0.99], [w / 2 + 0.006, 0]], 26)
  s.spin([[-w / 2 - 0.006, 0], [-w / 2 - 0.006, r * 0.99]], 26)
  harness(s, 0.2, 1.05)
  sticks(s, 0.26, 0.045)
}

const buildCymbals = (s: Sculptor): void => {
  s.at(0, 0, 0)
  for (const bone of [BONE.held, BONE.held2]) {
    s.on(bone).paint(PAINT.bronze)
    s.spin([[0.004, 0.235], [0.018, 0.12], [0.022, 0.062], [0.045, 0.036], [0.05, 0]], 26)
    s.spin([[0.046, 0], [0.041, 0.034], [0.018, 0.06], [0.014, 0.12], [0, 0.235]], 26)
  }
}

export const SILK = { height: 0.92, fly: 1.32, bottom: 0.82 }
const buildFlag = (s: Sculptor): void => {
  s.at(0, 0, 0).paint(PAINT.pole).on(BONE.held).tube([[0, -0.2, 0], [0, 1.74, 0]], 0.0125, 7, { capped: true })
  s.paint(PAINT.white).ball(0, 1.75, 0, 0.02, 0.022, 0.02, 8).ball(0, -0.2, 0, 0.018, 0.02, 0.018, 8)
  // u runs out along the silk and v up the pole, both 0 to 1; the shader stretches and waves it.
  const cols = s.fine ? 22 : 9
  const rows = s.fine ? 8 : 3
  const front: V3[][] = []
  for (let r = 0; r <= rows; r++) front.push(Array.from({ length: cols + 1 }, (_, c): V3 => [c / cols, r / rows, 0]))
  s.paint(PAINT.silk).on(BONE.held2).skin(front, false).skin([...front].reverse(), false)
}

const buildRifle = (s: Sculptor): void => {
  s.at(0, 0, 0).paint(PAINT.white).on(BONE.held)
  s.loft([
    { y: -0.3, rx: 0, rz: 0, z: -0.035, n: 3 },
    { y: -0.3, rx: 0.018, rz: 0.06, z: -0.035, n: 3 },
    { y: -0.16, rx: 0.019, rz: 0.046, z: -0.018, n: 3 },
    { y: -0.06, rx: 0.017, rz: 0.026, z: 0, n: 3 },
    { y: 0.03, rx: 0.02, rz: 0.03, z: 0.004, n: 3 },
    { y: 0.4, rx: 0.019, rz: 0.026, z: 0.004, n: 3 },
    { y: 0.48, rx: 0.015, rz: 0.018, z: 0.004, n: 3 },
    { y: 0.485, rx: 0, rz: 0, z: 0.004, n: 3 },
  ], 10)
  s.paint(PAINT.silver).tube([[0, 0.4, 0.012], [0, 0.68, 0.012]], 0.011, 7, { capped: true })
  s.ball(0.02, 0.06, 0.012, 0.012, 0.03, 0.012, 6)
  s.paint(PAINT.dark).tube(bend([[0, -0.2, 0.03], [0, -0.05, 0.075], [0, 0.2, 0.075], [0, 0.38, 0.034]], s.fine ? 4 : 1), 0.007, 5, { flat: 0.4 })
}

const buildSabre = (s: Sculptor): void => {
  s.at(0, 0, 0).paint(PAINT.dark).on(BONE.held).tube([[0, -0.08, 0], [0, 0.06, 0]], 0.014, 7, { capped: true })
  s.paint(PAINT.brass).tube(bend([[0, -0.08, 0.01], [0, -0.05, 0.055], [0, 0.03, 0.06], [0, 0.07, 0.02]], 3), 0.0065, 6)
  s.loft([{ y: 0.062, rx: 0, rz: 0 }, { y: 0.064, rx: 0.024, rz: 0.04 }, { y: 0.072, rx: 0.022, rz: 0.036 }, { y: 0.076, rx: 0, rz: 0 }], 10)
  s.paint(PAINT.silver).tube([[0, 0.07, 0], [0, 0.35, -0.012], [0, 0.65, -0.004], [0, 0.86, 0.02], [0, 0.93, 0.034]], [0.02, 0.02, 0.018, 0.014, 0.002], 6, { flat: 0.24 })
}

const buildMace = (s: Sculptor): void => {
  s.at(0, 0, 0).paint(PAINT.dark).on(BONE.held).tube([[0, -0.98, 0], [0, 0.3, 0]], [0.011, 0.015], 8)
  s.paint(PAINT.brass).ball(0, 0.38, 0, 0.062, 0.07, 0.062, 14)
  s.loft([{ y: 0.26, rx: 0.018, rz: 0.018 }, { y: 0.29, rx: 0.03, rz: 0.03 }, { y: 0.33, rx: 0.034, rz: 0.034 }], 12)
  s.tube([[0, -1.04, 0], [0, -0.96, 0], [0, -0.86, 0]], [0.004, 0.017, 0.014], 8, { capped: true })
  const cord: V3[] = []
  const n = s.fine ? 60 : 16
  for (let i = 0; i <= n; i++) {
    const t = i / n
    cord.push([Math.sin(t * 26) * 0.0165, 0.24 - t * 1.04, Math.cos(t * 26) * 0.0165])
  }
  s.paint(PAINT.leadTop).tube(cord, 0.005, 4)
}

// ───────────────────────── What each one is and how it is carried

const sides = (out: Carry): void => {
  out.handL.set(0.235, 0.875, 0.03)
  out.handR.set(-0.235, 0.875, 0.03)
  out.elbowL.set(0.5, 0, -1)
  out.elbowR.set(-0.5, 0, -1)
}

const flagAt = (l: Vector3, r: Vector3, tip: Vector3): Vector3 => tip.copy(r).sub(l).setLength(1.6).add(l)
const tipA = new Vector3()
const lookBack = { l: new Vector3(), r: new Vector3() }
const blade = new Vector3()

export const GEAR: Record<Equipment, Gear> = {
  trumpet: { build: buildTrumpet, carry: wind({ at: BODY.mouth, pitch: -9 }, { at: [0, 1.5, 0.27], pitch: 84 }, [0.045, -0.045, 0.215], [-0.045, 0.0, 0.225]) },
  mellophone: { build: buildMellophone, carry: wind({ at: BODY.mouth, pitch: -9 }, { at: [0, 1.48, 0.29], pitch: 84 }, [0.055, -0.06, 0.19], [-0.05, -0.02, 0.2]) },
  baritone: { build: buildBaritone, carry: wind({ at: BODY.mouth, pitch: -7 }, { at: [0, 1.5, 0.3], pitch: 82 }, [0.075, -0.12, 0.24], [-0.055, -0.03, 0.27]) },
  tuba: { build: buildTuba, hat: 'beret', carry: wind({ at: BODY.mouth, pitch: -5 }, { at: [0, 1.53, 0.12], pitch: 6 }, [0.17, -0.1, 0.36], [0.1, -0.09, 0.27]) },
  trombone: { build: buildTrombone, carry: wind({ at: BODY.mouth, pitch: -6 }, { at: [0.02, 1.5, 0.27], pitch: 86 }, [0.015, -0.04, 0.09], [-0.015, -0.045, 0.16], { slide: true }) },
  sousaphone: {
    build: buildSousaphone,
    hat: 'beret',
    carry: (out) => {
      out.handR.set(-0.1, 1.26, 0.38)
      out.handL.set(0.215, 1.38, 0.3)
      out.elbowL.set(0.8, -0.8, 0)
      out.elbowR.set(-0.9, -0.6, -0.1)
    },
  },
  flute: {
    build: buildFlute,
    carry: wind({ at: [0.02, 1.582, 0.122], roll: 8, yaw: -8 }, { at: [-0.02, 1.36, 0.24], roll: 62, yaw: -10 }, [-0.16, -0.01, 0.015], [-0.36, -0.012, 0.01], { elbowL: [0.7, -0.8, 0.2], elbowR: [-0.8, -0.7, -0.1] }),
  },
  clarinet: { build: buildClarinet, carry: wind({ at: BODY.mouth, pitch: 40 }, { at: [0, 1.42, 0.24], pitch: 80 }, [0.012, 0.008, 0.25], [-0.012, 0.008, 0.42]) },
  sax: { build: buildSax, carry: wind({ at: BODY.mouth, roll: -16, pitch: -8 }, { at: [-0.01, 1.47, 0.16], roll: -26, pitch: 4 }, [0.03, -0.17, 0.14], [-0.03, -0.4, 0.115]) },
  snare: { build: buildSnare, carry: drumming([-0.17, 1.12, 0.22], [-0.04, 1.036, 0.42], [0.17, 1.12, 0.22], [0.05, 1.036, 0.42], [0, 0.17, 0]) },
  tenors: { build: buildTenors, carry: drumming([-0.2, 1.12, 0.2], [-0.14, 1.03, 0.42], [0.2, 1.12, 0.2], [0.14, 1.03, 0.42], [0, 0.17, 0], 0.12) },
  bass: { build: buildBass, carry: drumming([-0.36, 1.12, 0.26], [-0.2, 1.1, 0.46], [0.36, 1.12, 0.26], [0.2, 1.1, 0.46], [0.2, 0.05, -0.05]) },
  cymbals: {
    build: buildCymbals,
    carry: (out, count, up) => {
      const open = 0.045 + up * 0.17 * Math.sin((mod(count, 2) / 2) * Math.PI) ** 0.8
      const slide = up * 0.06 * Math.sin(mod(count, 2) * Math.PI)
      const y = 1.02 + up * 0.32
      out.handL.set(open + 0.06, y + slide, 0.36)
      out.handR.set(-open - 0.06, y - slide, 0.36)
      out.held.makeRotationY(Math.PI / 2).setPosition(open, y + slide, 0.36)
      out.held2.makeRotationY(-Math.PI / 2).setPosition(-open, y - slide, 0.36)
      out.elbowL.set(0.9, -0.5, -0.1)
      out.elbowR.set(-0.9, -0.5, -0.1)
    },
  },
  flag: {
    build: buildFlag,
    silk: true,
    carry: (out, count, up) => {
      FLAG(out.handL, out.handR, count, up)
      FLAG(lookBack.l, lookBack.r, count - 0.2, up)
      flagAt(out.handL, out.handR, out.sway).sub(flagAt(lookBack.l, lookBack.r, tipA)).divideScalar(0.2)
      blade.subVectors(out.handR, out.handL)
      plant(out.held, out.handL, blade)
      out.elbowL.set(0.8, -0.7, -0.1)
      out.elbowR.set(-0.8, -0.7, -0.1)
    },
  },
  rifle: {
    build: buildRifle,
    carry: (out, count, up) => {
      RIFLE(out.handL, out.handR, count, up)
      blade.subVectors(out.handR, out.handL)
      plant(out.held, out.handL, blade)
      out.elbowL.set(0.8, -0.7, -0.1)
      out.elbowR.set(-0.8, -0.7, -0.1)
    },
  },
  sabre: {
    build: buildSabre,
    carry: (out, count, up) => {
      const w = up * Math.sin((count / 8) * Math.PI)
      out.handR.set(-0.3 - w * 0.08, 1.12 + up * 0.18, 0.24 + up * 0.06)
      blade.set(-0.1 - w * 0.75, 1, 0.12 + up * 0.2)
      plant(out.held, out.handR, blade)
      out.handL.set(0.24 + up * 0.26, 0.88 + up * (0.36 - w * 0.16), 0.04 + up * 0.1)
      out.elbowL.set(0.4, -0.6, -0.8)
      out.elbowR.set(-0.8, -0.7, -0.2)
    },
  },
  mace: {
    build: buildMace,
    carry: (out, count, up) => {
      const pump = up * (0.5 - 0.5 * Math.cos(count * Math.PI))
      out.handR.set(-0.3, 1.16 + pump * 0.12, 0.26)
      blade.set(-0.14, 1, 0.02 + pump * 0.12)
      plant(out.held, out.handR, blade)
      out.handL.set(0.19, 1.0, 0.1)
      out.elbowL.set(1, 0.1, -0.5)
      out.elbowR.set(-0.8, -0.8, -0.2)
    },
  },
  none: { build: () => {}, carry: sides },
}

/** The four-beat pattern a drum major gives from the podium: down, in, out, up. */
const PATTERN: V3[] = [[0.17, 1.12, 0.36], [0.05, 1.2, 0.38], [0.36, 1.22, 0.34], [0.18, 1.52, 0.34]]
export const CONDUCTOR: Gear = {
  build: () => {},
  carry: (out, count, up) => {
    sides(out)
    const at = mod(count, 4)
    const i = Math.floor(at)
    const [a, b] = [PATTERN[i]!, PATTERN[(i + 1) % 4]!]
    const t = ease(at - i)
    // A small rebound off every beat keeps the hands from sliding in straight lines.
    const bounce = Math.sin(Math.PI * (at - i)) * 0.07
    const p = tmpP.set(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + bounce, a[2] + (b[2] - a[2]) * t)
    out.handL.lerp(p, up)
    out.handR.lerp(p.setX(-p.x), up)
    out.elbowL.lerp(X.set(0.9, -0.5, -0.2), up)
    out.elbowR.lerp(X.set(-0.9, -0.5, -0.2), up)
  },
}
