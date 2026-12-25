import type { Uniform } from '@core/types'
import { PAINT } from './paint'
import { bend, type Ring, type Sculptor, type V3 } from './mesh'

/**
 * Everything is modelled standing at attention at 1.75 m, feet on y = 0, looking along +z. The performer's left is
 * +x. Limbs hang straight down so a bone's rest direction is always -y.
 */
export const BONE = {
  hips: 0, chest: 1, head: 2,
  thighL: 3, shinL: 4, footL: 5, thighR: 6, shinR: 7, footR: 8,
  upperL: 9, foreL: 10, upperR: 11, foreR: 12,
  held: 13, held2: 14,
} as const
export const BONES = 15

export const BODY = {
  hipX: 0.092, hipY: 0.93, kneeY: 0.49, ankleY: 0.085,
  shoulderX: 0.205, shoulderY: 1.42, elbowY: 1.135, handY: 0.865,
  neckY: 1.5, mouth: [0, 1.585, 0.112] as V3,
}

export type Wear = 'band' | 'guard' | 'lead'
export type Hat = Uniform['hatStyle'] | 'beret'

const WEAR = {
  band: { top: PAINT.jacket, trim: PAINT.trim, legs: PAINT.trousers, hand: PAINT.glove, shoe: PAINT.shoe },
  guard: { top: PAINT.guardTop, trim: PAINT.silk, legs: PAINT.guardLegs, hand: PAINT.skin, shoe: PAINT.dark },
  lead: { top: PAINT.leadTop, trim: PAINT.leadTrim, legs: PAINT.leadLegs, hand: PAINT.glove, shoe: PAINT.shoe },
} as const

export function buildBody(s: Sculptor, wear: Wear, hat: Hat): void {
  const c = WEAR[wear]
  const guard = wear === 'guard'
  s.at(0, 0, 0)
  legs(s, c.legs, c.shoe, guard ? 0.9 : 1)

  // Seat of the trousers, hidden by the jacket until a leg swings.
  s.paint(c.legs).on(BONE.hips).loft([
    { y: 0.8, rx: 0.06, rz: 0.06 },
    { y: 0.83, rx: 0.13, rz: 0.1, n: 2.3 },
    { y: 0.88, rx: 0.15, rz: 0.108, n: 2.4 },
    { y: 0.94, rx: 0.138, rz: 0.096, n: 2.3 },
    { y: 1.0, rx: 0.118, rz: 0.082, n: 2.3 },
  ], 16)

  s.paint(c.top).on(BONE.hips, BONE.chest)
  if (guard) {
    s.loft([
      { y: 0.955, rx: 0.158, rz: 0.115, n: 2.3, w: 0.4 },
      { y: 0.965, rx: 0.161, rz: 0.118, n: 2.3, w: 0.45 },
      { y: 1.03, rx: 0.14, rz: 0.102, w: 0.78 },
      { y: 1.09, rx: 0.13, rz: 0.095, w: 1 },
      { y: 1.19, rx: 0.144, rz: 0.106, w: 1, extra: true },
      { y: 1.28, rx: 0.16, rz: 0.116, z: 0.004, w: 1 },
      { y: 1.37, rx: 0.17, rz: 0.107, w: 1, extra: true },
      { y: 1.425, rx: 0.162, rz: 0.092, z: -0.004, w: 1 },
      { y: 1.465, rx: 0.118, rz: 0.074, z: -0.008, w: 1 },
      { y: 1.49, rx: 0.06, rz: 0.056, z: -0.008, w: 1 },
    ], 18)
  } else {
    s.loft([
      { y: 0.885, rx: 0.17, rz: 0.126, n: 2.4, w: 0.12 },
      { y: 0.895, rx: 0.187, rz: 0.142, n: 2.4, w: 0.15 },
      { y: 0.96, rx: 0.172, rz: 0.127, n: 2.3, w: 0.45, extra: true },
      { y: 1.04, rx: 0.154, rz: 0.111, n: 2.2, w: 0.8 },
      { y: 1.1, rx: 0.149, rz: 0.108, n: 2.2, w: 1 },
      { y: 1.2, rx: 0.164, rz: 0.118, n: 2.2, w: 1, extra: true },
      { y: 1.3, rx: 0.184, rz: 0.126, z: 0.004, n: 2.3, w: 1 },
      { y: 1.38, rx: 0.195, rz: 0.12, n: 2.4, w: 1, extra: true },
      { y: 1.432, rx: 0.186, rz: 0.104, z: -0.004, n: 2.4, w: 1 },
      { y: 1.468, rx: 0.138, rz: 0.084, z: -0.008, n: 2.2, w: 1 },
      { y: 1.492, rx: 0.07, rz: 0.064, z: -0.008, w: 1 },
    ], 20)
  }

  s.paint(PAINT.skin).on(BONE.chest, BONE.head).loft([
    { y: 1.47, rx: 0.052, rz: 0.054, z: -0.006, w: 0 },
    { y: 1.565, rx: 0.049, rz: 0.053, z: 0.002, w: 1 },
  ], 10)
  if (!guard) {
    s.paint(c.trim).on(BONE.chest).loft([
      { y: 1.482, rx: 0.068, rz: 0.066, z: -0.006 },
      { y: 1.528, rx: 0.061, rz: 0.062, z: -0.002 },
      { y: 1.529, rx: 0.052, rz: 0.053, z: -0.002 },
    ], 14)
  }

  for (const side of [1, -1]) arm(s, side, c, guard)
  head(s, hat, guard)
}

function legs(s: Sculptor, cloth: number, shoe: number, slim: number): void {
  for (const side of [1, -1]) {
    const [thigh, shin, foot] = side > 0 ? [BONE.thighL, BONE.shinL, BONE.footL] : [BONE.thighR, BONE.shinR, BONE.footR]
    const x = side * BODY.hipX
    const r = (y: number, rx: number, rz: number, w: number, z = 0, extra = false): Ring => ({ y, rx: rx * slim, rz: rz * slim, x, z, w, extra })
    s.paint(cloth)
    s.on(shin, thigh).loft([
      r(0.06, 0.055, 0.066, 0, 0.012),
      r(0.075, 0.064, 0.077, 0, 0.012),
      r(0.2, 0.06, 0.069, 0, 0.002),
      r(0.33, 0.063, 0.07, 0, -0.006, true),
      r(0.43, 0.063, 0.07, 0.12),
      r(0.49, 0.065, 0.071, 0.5),
      r(0.55, 0.07, 0.075, 0.9),
      r(0.67, 0.079, 0.086, 1, 0, true),
      r(0.78, 0.088, 0.097, 1),
    ], 12)
    s.on(thigh, BONE.hips).loft([
      r(0.78, 0.088, 0.097, 0),
      r(0.87, 0.087, 0.104, 0.35),
      r(0.94, 0.058, 0.085, 0.85),
    ], 12)
    s.paint(shoe).on(foot).loft([
      { y: 0, x, z: 0.058, rx: 0.044, rz: 0.13, n: 2.5 },
      { y: 0.022, x, z: 0.058, rx: 0.049, rz: 0.136, n: 2.5 },
      { y: 0.05, x, z: 0.04, rx: 0.044, rz: 0.112, n: 2.3, extra: true },
      { y: 0.08, x, z: 0.008, rx: 0.04, rz: 0.068 },
      { y: 0.12, x, z: -0.004, rx: 0.036, rz: 0.046 },
    ], 12)
    s.loft([{ y: 0, x, z: 0.058, rx: 0, rz: 0 }, { y: 0, x, z: 0.058, rx: 0.044, rz: 0.13, n: 2.5 }], 12)
  }
}

function arm(s: Sculptor, side: number, c: (typeof WEAR)[Wear], guard: boolean): void {
  const [upper, fore] = side > 0 ? [BONE.upperL, BONE.foreL] : [BONE.upperR, BONE.foreR]
  const x = side * BODY.shoulderX
  const k = guard ? 0.82 : 1
  const inner = x - side * 0.02
  s.paint(c.top)
  s.on(upper, BONE.chest).loft([
    { y: 1.29, x, rx: 0.052 * k, rz: 0.056 * k, w: 0 },
    { y: 1.36, x, rx: 0.058 * k, rz: 0.062 * k, w: 0 },
    { y: 1.41, x: x - side * 0.004, rx: 0.06 * k, rz: 0.064 * k, w: 0.25 },
    { y: 1.44, x: x - side * 0.012, rx: 0.05 * k, rz: 0.056 * k, w: 0.5 },
    { y: 1.462, x: inner - side * 0.01, rx: 0.026 * k, rz: 0.034 * k, w: 0.7 },
    { y: 1.467, x: inner - side * 0.01, rx: 0, rz: 0, w: 0.7 },
  ], 12)
  const sleeve = guard ? PAINT.skin : c.top
  s.paint(sleeve).on(fore, upper).loft([
    { y: 0.925, x, rx: 0.031 * k, rz: 0.035 * k, w: 0 },
    { y: 1.02, x, rx: 0.038 * k, rz: 0.042 * k, w: 0 },
    { y: 1.09, x, rx: 0.042 * k, rz: 0.046 * k, w: 0.12 },
    { y: 1.135, x, rx: 0.043 * k, rz: 0.047 * k, w: 0.5 },
    { y: 1.18, x, rx: 0.045 * k, rz: 0.049 * k, w: 0.88 },
    { y: 1.29, x, rx: 0.052 * k, rz: 0.056 * k, w: 1 },
  ], 12)
  if (!guard) {
    s.paint(c.trim).on(fore).loft([
      { y: 0.913, x, rx: 0.036, rz: 0.04 },
      { y: 0.916, x, rx: 0.042, rz: 0.046 },
      { y: 0.968, x, rx: 0.044, rz: 0.048 },
      { y: 0.97, x, rx: 0.038, rz: 0.042 },
    ], 12)
    s.paint(c.trim).on(BONE.chest, upper).loft([
      { y: 1.448, x: x - side * 0.012, rx: 0.062, rz: 0.058, w: 0.35 },
      { y: 1.462, x: x - side * 0.014, rx: 0.06, rz: 0.056, w: 0.35 },
      { y: 1.474, x: x - side * 0.022, rx: 0.036, rz: 0.036, w: 0.35 },
      { y: 1.476, x: x - side * 0.022, rx: 0, rz: 0, w: 0.35 },
    ], 12)
  }
  // A relaxed closed hand reads better from the stands than five fingers do.
  s.paint(c.hand).on(fore).loft([
    { y: 0.808, x, z: 0.012, rx: 0, rz: 0 },
    { y: 0.814, x, z: 0.012, rx: 0.016, rz: 0.024 },
    { y: 0.84, x, z: 0.01, rx: 0.022, rz: 0.034 },
    { y: 0.872, x, z: 0.004, rx: 0.023, rz: 0.036 },
    { y: 0.905, x, rx: 0.022, rz: 0.029, extra: true },
    { y: 0.935, x, rx: 0.024, rz: 0.027 },
  ], 10)
  if (s.fine) s.tube([[x - side * 0.012, 0.895, 0.03], [x - side * 0.02, 0.862, 0.045], [x - side * 0.022, 0.836, 0.042]], [0.012, 0.011, 0.007], 6, { capped: true })
}

function head(s: Sculptor, hat: Hat, guard: boolean): void {
  s.paint(PAINT.skin).on(BONE.head).loft([
    { y: 1.527, rx: 0, rz: 0, z: 0.035 },
    { y: 1.53, rx: 0.026, rz: 0.032, z: 0.04 },
    { y: 1.548, rx: 0.045, rz: 0.054, z: 0.032 },
    { y: 1.578, rx: 0.059, rz: 0.076, z: 0.019 },
    { y: 1.615, rx: 0.068, rz: 0.088, z: 0.011, extra: true },
    { y: 1.655, rx: 0.0735, rz: 0.0945, z: 0.006 },
    { y: 1.7, rx: 0.073, rz: 0.094, z: 0 },
    { y: 1.735, rx: 0.06, rz: 0.078, z: -0.004 },
    { y: 1.756, rx: 0.032, rz: 0.042, z: -0.006 },
    { y: 1.761, rx: 0, rz: 0, z: -0.006 },
  ], 16)
  if (s.fine) {
    s.loft([
      { y: 1.596, rx: 0, rz: 0, z: 0.1 },
      { y: 1.602, rx: 0.013, rz: 0.018, z: 0.1 },
      { y: 1.612, rx: 0.0125, rz: 0.02, z: 0.099 },
      { y: 1.64, rx: 0.007, rz: 0.011, z: 0.098 },
      { y: 1.66, rx: 0.004, rz: 0.004, z: 0.094 },
    ], 8)
    for (const side of [1, -1]) s.ball(side * 0.074, 1.632, -0.004, 0.01, 0.028, 0.018, 8)
  }

  s.paint(PAINT.hair)
  if (hat === 'none') {
    s.loft([
      { y: 1.575, rx: 0.05, rz: 0.05, z: -0.04 },
      { y: 1.6, rx: 0.07, rz: 0.072, z: -0.032 },
      { y: 1.65, rx: 0.08, rz: 0.084, z: -0.022 },
      { y: 1.695, rx: 0.081, rz: 0.094, z: -0.012 },
      { y: 1.735, rx: 0.07, rz: 0.09, z: -0.006 },
      { y: 1.763, rx: 0.042, rz: 0.056, z: -0.006 },
      { y: 1.771, rx: 0, rz: 0, z: -0.006 },
    ], 14)
    if (guard) s.ball(0, 1.71, -0.115, 0.044, 0.042, 0.038, 10)
    return
  }
  s.loft([
    { y: 1.572, rx: 0.044, rz: 0.044, z: -0.036 },
    { y: 1.6, rx: 0.068, rz: 0.07, z: -0.03 },
    { y: 1.66, rx: 0.078, rz: 0.08, z: -0.022 },
    { y: 1.72, rx: 0.076, rz: 0.08, z: -0.016 },
  ], 12)
  HATS[hat](s)
}

/** Half a brim: from the edge of the hat out over the eyes. */
function peak(s: Sculptor, y: number, rx: number, rz: number, z: number, reach: number, drop: number, spread = 1.25): void {
  const n = s.fine ? 12 : 5
  const row = (k: number, dy: number): V3[] =>
    Array.from({ length: n + 1 }, (_, i): V3 => {
      const a = (i / n - 0.5) * 2 * spread
      const out = reach * Math.cos((a / spread) * (Math.PI / 2)) ** 0.7 * k
      return [Math.sin(a) * (rx + out * 0.55), y - drop * k + dy, z + Math.cos(a) * (rz + out)]
    })
  s.skin([row(1, 0), row(0, 0.004)], false)
  s.skin([row(0, -0.004), row(1, -0.003)], false)
}

const HATS: Record<Exclude<Hat, 'none'>, (s: Sculptor) => void> = {
  shako(s) {
    s.paint(PAINT.hat).loft([
      { y: 1.688, rx: 0.084, rz: 0.104, z: -0.002 },
      { y: 1.7, rx: 0.087, rz: 0.107, z: -0.002 },
      { y: 1.8, rx: 0.09, rz: 0.107, z: -0.002, extra: true },
      { y: 1.888, rx: 0.098, rz: 0.112, z: 0.002 },
      { y: 1.896, rx: 0.092, rz: 0.106, z: 0.002 },
      { y: 1.897, rx: 0, rz: 0, z: 0.002 },
    ], 18)
    peak(s, 1.7, 0.086, 0.106, -0.002, 0.052, 0.03)
    s.paint(PAINT.trim)
    s.loft([{ y: 1.702, rx: 0.0885, rz: 0.1085, z: -0.002 }, { y: 1.726, rx: 0.0895, rz: 0.1092, z: -0.002 }], 18)
    s.loft([{ y: 1.868, rx: 0.0985, rz: 0.1125, z: 0.001 }, { y: 1.8895, rx: 0.1, rz: 0.114, z: 0.002 }], 18)
    s.paint(PAINT.brass).ball(0, 1.8, 0.106, 0.03, 0.036, 0.012, 10)
    if (s.fine) {
      const chin: V3[] = []
      for (let i = 0; i <= 10; i++) {
        const a = (i / 10 - 0.5) * Math.PI
        chin.push([Math.sin(a) * 0.079, 1.69 - Math.cos(a) * 0.162, 0.004 + Math.cos(a) * 0.05])
      }
      s.tube(chin, 0.0035, 5)
    }
    s.paint(PAINT.plume).loft([
      { y: 1.862, rx: 0.008, rz: 0.008, z: 0.103 },
      { y: 1.885, rx: 0.02, rz: 0.018, z: 0.106 },
      { y: 1.95, rx: 0.03, rz: 0.026, z: 0.108 },
      { y: 2.04, rx: 0.036, rz: 0.031, z: 0.11 },
      { y: 2.1, rx: 0.031, rz: 0.028, z: 0.112 },
      { y: 2.13, rx: 0.014, rz: 0.013, z: 0.113 },
      { y: 2.136, rx: 0, rz: 0, z: 0.113 },
    ], 10)
  },
  aussie(s) {
    s.paint(PAINT.hat).loft([
      { y: 1.695, rx: 0.085, rz: 0.106, z: -0.002 },
      { y: 1.74, rx: 0.083, rz: 0.104, z: -0.002 },
      { y: 1.8, rx: 0.076, rz: 0.098, z: -0.002 },
      { y: 1.822, rx: 0.056, rz: 0.076, z: -0.002 },
      { y: 1.816, rx: 0, rz: 0, z: -0.002 },
    ], 18)
    // One side of the brim is pinned up against the crown.
    const n = s.fine ? 24 : 10
    const row = (k: number, dy: number): V3[] =>
      Array.from({ length: n }, (_, i): V3 => {
        const a = (i / n) * Math.PI * 2
        const up = Math.max(0, Math.cos(a - Math.PI / 2)) ** 2
        const out = 0.082 * k
        return [Math.sin(a) * (0.084 + out * (1 - up * 0.85)), 1.702 + dy + up * k * 0.095 - k * (1 - up) * 0.006, -0.002 + Math.cos(a) * (0.105 + out * 0.86)]
      })
    s.skin([row(1, 0), row(0, 0)], true)
    s.skin([row(0, -0.005), row(1, -0.003)], true)
    s.paint(PAINT.trim).loft([{ y: 1.706, rx: 0.087, rz: 0.1085, z: -0.002 }, { y: 1.736, rx: 0.0855, rz: 0.1065, z: -0.002 }], 18)
    s.paint(PAINT.plume).tube(bend([[0.085, 1.75, 0.075], [0.115, 1.83, 0.02], [0.105, 1.85, -0.08], [0.07, 1.79, -0.17]], s.fine ? 4 : 2),
      s.fine ? [0.008, 0.018, 0.026, 0.031, 0.035, 0.037, 0.038, 0.037, 0.034, 0.03, 0.024, 0.016, 0.004] : [0.01, 0.026, 0.035, 0.038, 0.034, 0.022, 0.005], 8)
  },
  cap(s) {
    s.paint(PAINT.hat).loft([
      { y: 1.69, rx: 0.083, rz: 0.104, z: -0.002 },
      { y: 1.73, rx: 0.083, rz: 0.103, z: -0.002 },
      { y: 1.77, rx: 0.068, rz: 0.086, z: -0.006 },
      { y: 1.793, rx: 0.036, rz: 0.046, z: -0.008 },
      { y: 1.798, rx: 0, rz: 0, z: -0.008 },
    ], 18)
    peak(s, 1.697, 0.078, 0.1, -0.002, 0.074, 0.012, 1.05)
    s.paint(PAINT.trim).ball(0, 1.74, 0.098, 0.022, 0.018, 0.008, 8)
  },
  beret(s) {
    s.paint(PAINT.hat).loft([
      { y: 1.702, rx: 0.08, rz: 0.1, z: -0.002 },
      { y: 1.722, rx: 0.086, rz: 0.106, z: -0.002 },
      { y: 1.75, rx: 0.102, rz: 0.114, x: -0.012, z: -0.004 },
      { y: 1.778, rx: 0.084, rz: 0.094, x: -0.016, z: -0.006 },
      { y: 1.788, rx: 0, rz: 0, x: -0.016, z: -0.006 },
    ], 16)
    s.paint(PAINT.trim).loft([{ y: 1.7, rx: 0.0815, rz: 0.1015, z: -0.002 }, { y: 1.716, rx: 0.0835, rz: 0.1035, z: -0.002 }], 16)
  },
}
