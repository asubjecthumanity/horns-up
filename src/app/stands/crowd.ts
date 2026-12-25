import { Color, InstancedMesh, Matrix4, MeshLambertMaterial, Vector3, type Object3D } from 'three'
import { Sculptor } from './mesh'

export interface Seat { x: number; y: number; z: number; /** Radians, 0 looks along +z. */ facing: number }

/** Coats and shirts seen from far away, kept dull so the band is the brightest thing in the picture. */
const COATS = ['#26282c', '#33363c', '#4b4e53', '#66635e', '#3b3532', '#54433f', '#343b37', '#74706a', '#3c4250', '#8b877f']
const FACES = ['#c79a7a', '#a97a58', '#7c5438', '#d6ad8e', '#5a3d2a']

/** People in the seats: two very simple shapes each, scattered in clumps the way a crowd sits. */
export class Crowd {
  readonly parts: InstancedMesh[]
  private materials: MeshLambertMaterial[]

  constructor(parent: Object3D, seats: Seat[], full: number, jacket: Color) {
    let seed = 11
    const random = (): number => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff)
    const taken = seats.filter((s) => {
      const clump = 0.5 + 0.5 * Math.sin(s.x * 0.35 + s.y * 1.3) * Math.cos(s.x * 0.13 - s.y * 0.7)
      return random() < full * (0.45 + 0.9 * clump)
    })
    // Shuffled, so showing only the first few still scatters them over the whole stand.
    for (let i = taken.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1))
      ;[taken[i], taken[j]] = [taken[j]!, taken[i]!]
    }
    const body = new Sculptor('mid').loft([
      { y: 0, rx: 0.17, rz: 0.13, z: 0.03 }, { y: 0.16, rx: 0.2, rz: 0.17, z: 0.05 }, { y: 0.4, rx: 0.2, rz: 0.12 }, { y: 0.54, rx: 0.07, rz: 0.06 },
    ], 12).box(0.32, 0.13, 0.36, 0, 0.05, 0.26).box(0.3, 0.42, 0.12, 0, -0.18, 0.4).finish()
    const head = new Sculptor('mid').ball(0, 0.68, 0.02, 0.09, 0.115, 0.1, 12).finish()
    this.materials = [new MeshLambertMaterial(), new MeshLambertMaterial()]
    this.parts = [new InstancedMesh(body, this.materials[0]!, taken.length), new InstancedMesh(head, this.materials[1]!, taken.length)]
    const m = new Matrix4()
    const c = new Color()
    const size = new Vector3()
    taken.forEach((s, i) => {
      const k = 0.92 + random() * 0.16
      m.makeRotationY(s.facing + (random() - 0.5) * 0.7).scale(size.setScalar(k)).setPosition(s.x + (random() - 0.5) * 0.12, s.y, s.z)
      for (const p of this.parts) p.setMatrixAt(i, m)
      // About one in six wears the school's colour.
      if (random() < 0.16) c.copy(jacket).lerp(GREY, 0.78)
      else c.set(COATS[Math.floor(random() * COATS.length)]!)
      this.parts[0]!.setColorAt(i, c)
      this.parts[1]!.setColorAt(i, c.set(random() < 0.3 ? COATS[Math.floor(random() * 5)]! : FACES[Math.floor(random() * FACES.length)]!))
    })
    for (const p of this.parts) {
      p.computeBoundingSphere()
      parent.add(p)
    }
  }

  /** `share` is how much of the crowd has turned up. */
  set(brightness: number, share: number): void {
    for (const m of this.materials) m.color.setScalar(brightness)
    for (const p of this.parts) p.count = Math.round(p.instanceMatrix.count * share)
  }

  dispose(): void {
    for (const p of this.parts) {
      p.geometry.dispose()
      p.dispose()
    }
    for (const m of this.materials) m.dispose()
  }
}
const GREY = new Color('#4a4c50')
