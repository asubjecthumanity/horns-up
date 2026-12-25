import { Color } from 'three'
import type { Uniform } from '@core/types'

/** What each patch of a performer is made of. The number travels with every vertex. */
export const PAINT = {
  jacket: 0, trim: 1, trousers: 2, shoe: 3, glove: 4, skin: 5, hair: 6, hat: 7, plume: 8,
  brass: 9, silver: 10, wood: 11, shell: 12, head: 13, silk: 14, pole: 15,
  guardTop: 16, guardLegs: 17, white: 18, dark: 19, leadTop: 20, leadTrim: 21, leadLegs: 22, shellTrim: 23, bronze: 24,
} as const

export const PAINTS = 25

/** Roughness and metalness for each paint, in PAINT order. */
export const FINISH: [number, number][] = [
  [0.78, 0], [0.55, 0.1], [0.82, 0], [0.4, 0], [0.8, 0], [0.62, 0], [0.7, 0], [0.6, 0], [0.95, 0],
  [0.2, 1], [0.18, 1], [0.38, 0], [0.3, 0], [0.55, 0], [0.85, 0], [0.35, 0.6],
  [0.72, 0], [0.8, 0], [0.45, 0], [0.7, 0], [0.75, 0], [0.55, 0.1], [0.8, 0], [0.35, 0.2], [0.28, 1],
]

/**
 * Pure black swallows every fold and pure white burns out under stadium lights. Cloth keeps its hue and gives up
 * the last few percent at each end.
 */
export function cloth(css: string, low = 0.018, high = 0.8): Color {
  const c = new Color(css)
  const hsl = { h: 0, s: 0, l: 0 }
  c.getHSL(hsl)
  const top = Math.max(c.r, c.g, c.b)
  if (top > high) c.multiplyScalar(high / top)
  c.r += low * (1 - c.r)
  c.g += low * (1 - c.g)
  c.b += low * (1 - c.b)
  return c
}

export function paintsFor(u: Uniform): Color[] {
  const jacket = cloth(u.jacket)
  const accent = cloth(u.accent)
  const guard = cloth(u.guard)
  const out: Color[] = []
  const set = (slot: number, c: Color): void => void (out[slot] = c)
  set(PAINT.jacket, jacket)
  set(PAINT.trim, accent)
  set(PAINT.trousers, cloth(u.trousers))
  set(PAINT.shoe, cloth('#1b1c20'))
  set(PAINT.glove, cloth('#f3f3ef'))
  set(PAINT.skin, new Color('#ffffff'))
  set(PAINT.hair, new Color('#ffffff'))
  set(PAINT.hat, cloth(u.hat))
  set(PAINT.plume, cloth(u.plume, 0.018, 0.9))
  set(PAINT.brass, new Color('#f7c463'))
  set(PAINT.silver, new Color('#dfe3e8'))
  set(PAINT.wood, cloth('#191512'))
  set(PAINT.shell, cloth('#eceeee'))
  set(PAINT.head, cloth('#f2f1ea'))
  set(PAINT.silk, cloth(u.silk))
  set(PAINT.pole, cloth('#c9ccd0'))
  set(PAINT.guardTop, guard)
  set(PAINT.guardLegs, guard.clone().multiplyScalar(0.42).add(new Color(0.008, 0.008, 0.01)))
  set(PAINT.white, cloth('#f4f4f1'))
  set(PAINT.dark, cloth('#26282c'))
  set(PAINT.leadTop, accent)
  set(PAINT.leadTrim, jacket)
  set(PAINT.leadLegs, cloth(u.trousers))
  set(PAINT.shellTrim, jacket)
  set(PAINT.bronze, new Color('#dca94c'))
  return out
}

/** Skin and hair vary from person to person; uniforms do not. */
export const SKIN = ['#f0c8a8', '#e0ac85', '#c98f66', '#a56e48', '#7d4e32', '#553423'].map((c) => new Color(c))
export const HAIR = ['#1a1512', '#2b1d14', '#4a2f1c', '#7a5530', '#15110f', '#a9803f'].map((c) => new Color(c))
