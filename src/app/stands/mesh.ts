import { BufferAttribute, BufferGeometry, Matrix4, Vector3 } from 'three'

export type V3 = readonly [number, number, number]

/** A cross-section seen from above. `n` squares it off: 2 is an ellipse, 4 is nearly a box. */
export interface Ring {
  y: number
  rx: number
  rz: number
  x?: number
  z?: number
  n?: number
  /** How far this ring has gone over to the second bone, 0 to 1. */
  w?: number
  /** Left out of the simpler versions. */
  extra?: boolean
}

/** How close something is meant to be seen from. */
export type Detail = 'near' | 'mid' | 'far'

const TAU = Math.PI * 2
const squircle = (v: number, n: number): number => Math.sign(v) * Math.abs(v) ** (2 / n)

/**
 * Builds a shape out of patches of smooth skin. Every vertex remembers a colour slot and up to two bones, so a
 * whole performer, instrument included, is one mesh and one draw call.
 */
export class Sculptor {
  /** Where the next patches go. */
  readonly place = new Matrix4()
  private positions: number[] = []
  private normals: number[] = []
  private rig: number[] = []
  private indices: number[] = []
  private slot = 0
  private bones: [number, number] = [0, 0]

  /** Small extras are only worth drawing up close. */
  readonly fine: boolean

  constructor(readonly detail: Detail) {
    this.fine = detail === 'near'
  }

  paint(slot: number): this {
    this.slot = slot
    return this
  }

  /** Rings blend from bone a (w = 0) to bone b (w = 1). */
  on(a: number, b = a): this {
    this.bones = [a, b]
    return this
  }

  at(x: number, y: number, z: number): this {
    this.place.makeTranslation(x, y, z)
    return this
  }

  /** Sides of a round thing: fewer when it will only be seen from far away. */
  sides(fine: number): number {
    if (this.fine) return fine
    return this.detail === 'mid' ? Math.max(4, Math.round(fine * 0.45)) : Math.max(fine > 9 ? 4 : 3, Math.round(fine * 0.3))
  }

  /**
   * Skin over a grid of points. Rows go "up" and columns run anticlockwise seen from the top, which puts the
   * outside on the outside.
   */
  skin(rows: V3[][], wrap: boolean, weights?: (row: number) => number): this {
    const cols = rows[0]!.length
    const base = this.positions.length / 3
    const count = rows.length * cols
    const pts: Vector3[] = []
    for (const row of rows) for (const c of row) pts.push(new Vector3(c[0], c[1], c[2]).applyMatrix4(this.place))
    const normals = pts.map(() => new Vector3())
    const ab = new Vector3()
    const ac = new Vector3()
    const tri = (a: number, b: number, c: number): void => {
      ab.subVectors(pts[b]!, pts[a]!)
      ac.subVectors(pts[c]!, pts[a]!)
      ab.cross(ac)
      if (ab.lengthSq() < 1e-18) return
      this.indices.push(base + a, base + b, base + c)
      normals[a]!.add(ab)
      normals[b]!.add(ab)
      normals[c]!.add(ab)
    }
    for (let r = 0; r + 1 < rows.length; r++) {
      for (let c = 0; c < (wrap ? cols : cols - 1); c++) {
        const d = (c + 1) % cols
        tri(r * cols + c, r * cols + d, (r + 1) * cols + d)
        tri(r * cols + c, (r + 1) * cols + d, (r + 1) * cols + c)
      }
    }
    // A ring pinched to a point is one point: give it one normal or it shows a star of creases.
    for (let r = 0; r < rows.length; r++) {
      const first = pts[r * cols]!
      if (cols < 2 || first.distanceToSquared(pts[r * cols + 1]!) > 1e-12 || first.distanceToSquared(pts[r * cols + (cols >> 1)]!) > 1e-12) continue
      const sum = new Vector3()
      for (let c = 0; c < cols; c++) sum.add(normals[r * cols + c]!)
      for (let c = 0; c < cols; c++) normals[r * cols + c]!.copy(sum)
    }
    for (let i = 0; i < count; i++) {
      const n = normals[i]!.normalize()
      const p = pts[i]!
      this.positions.push(p.x, p.y, p.z)
      this.normals.push(n.x, n.y, n.z)
      this.rig.push(this.bones[0], this.bones[1], (weights?.(Math.floor(i / cols)) ?? 0) * 255, this.slot)
    }
    return this
  }

  /** A body part: rings stacked from the bottom up. */
  loft(rings: Ring[], fineSides = 14): this {
    const list = this.fine ? rings : rings.filter((r) => !r.extra)
    const n = this.sides(fineSides)
    const rows = list.map((r) =>
      Array.from({ length: n }, (_, i): V3 => {
        const a = (i / n) * TAU
        const k = r.n ?? 2
        return [(r.x ?? 0) + squircle(Math.sin(a), k) * r.rx, r.y, (r.z ?? 0) + squircle(Math.cos(a), k) * r.rz]
      }),
    )
    return this.skin(rows, true, (row) => list[row]!.w ?? 0)
  }

  /** A pipe along a path. `flat` squashes it across. */
  tube(path: V3[], radius: number | number[], fineSides = 8, opts: { flat?: number; capped?: boolean; closed?: boolean } = {}): this {
    const n = this.sides(fineSides)
    const pts = path.map((p) => new Vector3(p[0], p[1], p[2]))
    const last = pts.length - 1
    const r = (i: number): number => (typeof radius === 'number' ? radius : radius[i]!)
    const rows: V3[][] = []
    const u = new Vector3()
    const v = new Vector3()
    const dir = new Vector3()
    // Carry the frame along the path instead of rebuilding it, so the pipe never twists.
    pts.forEach((p, i) => {
      const before = opts.closed && i === 0 ? pts[last - 1]! : pts[Math.max(0, i - 1)]!
      const after = opts.closed && i === last ? pts[1]! : pts[Math.min(last, i + 1)]!
      dir.subVectors(after, before).normalize()
      if (i === 0) u.set(Math.abs(dir.x) < 0.9 ? 1 : 0, Math.abs(dir.x) < 0.9 ? 0 : 1, 0)
      u.addScaledVector(dir, -u.dot(dir)).normalize()
      v.crossVectors(u, dir)
      const row: V3[] = []
      for (let k = 0; k < n; k++) {
        const a = (k / n) * TAU
        const s = Math.sin(a) * r(i)
        const c = Math.cos(a) * r(i) * (opts.flat ?? 1)
        row.push([p.x + u.x * s + v.x * c, p.y + u.y * s + v.y * c, p.z + u.z * s + v.z * c])
      }
      rows.push(row)
    })
    this.skin(rows, true)
    if (opts.capped) {
      const dot = (p: Vector3): V3[] => Array.from({ length: n }, (): V3 => [p.x, p.y, p.z])
      this.skin([dot(pts[0]!), rows[0]!], true)
      this.skin([rows[last]!, dot(pts[last]!)], true)
    }
    return this
  }

  /** Spun around the z axis: bells, cymbals, drums on their side. Profile is [z, radius] from the back forward. */
  spin(profile: [number, number][], fineSides = 18): this {
    const n = this.sides(fineSides)
    return this.skin(
      profile.map(([z, r]) =>
        Array.from({ length: n }, (_, i): V3 => {
          const a = (i / n) * TAU
          return [Math.cos(a) * r, Math.sin(a) * r, z]
        }),
      ),
      true,
    )
  }

  box(w: number, h: number, d: number, x = 0, y = 0, z = 0): this {
    const [a, b, c] = [w / 2, h / 2, d / 2]
    const face = (o: V3, u: V3, v: V3): void => {
      const at = (s: number, t: number): V3 => [x + o[0] + u[0] * s + v[0] * t, y + o[1] + u[1] * s + v[1] * t, z + o[2] + u[2] * s + v[2] * t]
      this.skin([[at(-1, -1), at(1, -1)], [at(-1, 1), at(1, 1)]], false)
    }
    face([0, 0, c], [a, 0, 0], [0, b, 0])
    face([0, 0, -c], [-a, 0, 0], [0, b, 0])
    face([a, 0, 0], [0, 0, -c], [0, b, 0])
    face([-a, 0, 0], [0, 0, c], [0, b, 0])
    face([0, b, 0], [a, 0, 0], [0, 0, -c])
    face([0, -b, 0], [a, 0, 0], [0, 0, c])
    return this
  }

  ball(x: number, y: number, z: number, rx: number, ry = rx, rz = rx, fineSides = 12): this {
    const steps = { near: 8, mid: 4, far: 3 }[this.detail]
    const rings: Ring[] = []
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI
      rings.push({ y: y - Math.cos(a) * ry, rx: Math.sin(a) * rx, rz: Math.sin(a) * rz, x, z })
    }
    return this.loft(rings, fineSides)
  }

  finish(): BufferGeometry {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3))
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.normals), 3))
    g.setAttribute('aRig', new BufferAttribute(new Uint8Array(this.rig), 4))
    g.setIndex(this.indices)
    return g
  }

  /** For things that never move: the slots become plain vertex colours. */
  finishColored(colors: readonly { r: number; g: number; b: number }[]): BufferGeometry {
    const g = this.finish()
    const slots = this.rig
    const rgb = new Float32Array(this.positions.length)
    for (let i = 0; i < rgb.length / 3; i++) {
      const c = colors[slots[i * 4 + 3]!]!
      rgb[i * 3] = c.r
      rgb[i * 3 + 1] = c.g
      rgb[i * 3 + 2] = c.b
    }
    g.deleteAttribute('aRig')
    g.setAttribute('color', new BufferAttribute(rgb, 3))
    return g
  }
}

/** A path through the points, rounded, for pipes that bend. */
export function bend(points: V3[], steps: number): V3[] {
  const out: V3[] = []
  const at = (i: number): V3 => points[Math.max(0, Math.min(points.length - 1, i))]!
  for (let i = 0; i + 1 < points.length; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)]
    for (let k = 0; k < steps; k++) {
      const t = k / steps
      const f = (j: 0 | 1 | 2): number =>
        0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t)
      out.push([f(0), f(1), f(2)])
    }
  }
  out.push(at(points.length - 1))
  return out
}
