import {
  AdditiveBlending, BackSide, CanvasTexture, Color, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial,
  PlaneGeometry, SRGBColorSpace, Sprite, SpriteMaterial, Vector3, type BufferGeometry, type Texture, type WebGLRenderer,
} from 'three'
import type { Show, Uniform } from '@core/types'
import { Crowd, type Seat } from './crowd'
import { Ground, ovalAround, planOf, type Oval, type Plan } from './ground'
import { Sculptor, type V3 } from './mesh'
import { cloth } from './paint'
import { Sky, type Light, type Mood, type Podium, type Spots, type Venue } from './venue'

const C = { concrete: 0, plank: 1, rail: 2, wall: 3, glass: 4, post: 5, deck: 6, pole: 7, lamp: 8 }
const COLORS = ['#8d9093', '#a9adb1', '#6f7479', '#c3c0b8', '#2a323b', '#e8c53a', '#4b5157', '#9aa0a6', '#d7d9db'].map((c) => new Color(c))

interface Bleachers { z: number; y: number; rows: number; width: number; rise: number; run: number; side: 1 | -1 }

/** Steps, planks and end walls. `side` 1 is the home side, looking toward the field from +z. */
function bleachers(s: Sculptor, b: Bleachers, seats: Seat[]): void {
  const half = b.width / 2
  const d = b.side
  const profile: V3[] = [[0, 0, 0]]
  for (let r = 0; r < b.rows; r++) {
    profile.push([0, b.y + r * b.rise, r * b.run], [0, b.y + r * b.rise, (r + 1) * b.run])
  }
  const back = b.rows * b.run
  const top = b.y + (b.rows - 1) * b.rise
  const put = (x: number, y: number, z: number): V3 => [x * d, y, b.z * d + z * d]
  s.paint(C.concrete)
  for (let i = 1; i < profile.length; i++) {
    const [p, q] = [profile[i - 1]!, profile[i]!]
    s.skin([[put(-half, p[1], p[2]), put(half, p[1], p[2])], [put(-half, q[1], q[2]), put(half, q[1], q[2])]].map((row) => row.reverse()), false)
  }
  s.paint(C.wall).skin([[put(-half, 0, back), put(half, 0, back)], [put(-half, top + 1.1, back), put(half, top + 1.1, back)]], false)
  for (const e of [-1, 1]) {
    for (let r = 0; r < b.rows; r++) {
      const y = b.y + r * b.rise
      const quad = [[put(e * half, 0, r * b.run), put(e * half, 0, (r + 1) * b.run)], [put(e * half, y, r * b.run), put(e * half, y, (r + 1) * b.run)]]
      s.skin(e > 0 ? quad.map((row) => [...row].reverse()) : quad, false)
    }
  }
  const aisle = 11.5
  const at = (x: number): number => Math.abs(((x + aisle / 2 + aisle * 50) % aisle) - aisle / 2)
  const blocks = Math.floor(half / aisle)
  for (let r = 0; r < b.rows; r++) {
    const y = b.y + r * b.rise
    s.paint(C.plank)
    for (let k = -blocks - 1; k <= blocks; k++) {
      const from = Math.max(-half + 0.3, k * aisle + 0.65)
      const to = Math.min(half - 0.3, (k + 1) * aisle - 0.65)
      if (to - from > 1) s.box(to - from, 0.05, 0.27, ((from + to) / 2) * d, y + 0.43, (b.z + (r + 0.62) * b.run) * d)
    }
    for (let x = -half + 0.6; x < half - 0.5; x += 0.56) if (at(x) > 0.95) seats.push({ x: x * d, y: y + 0.45, z: (b.z + (r + 0.62) * b.run) * d, facing: d > 0 ? Math.PI : 0 })
  }
  s.paint(C.rail)
  const rail = (y: number): void => void s.box(b.width, 0.05, 0.05, 0, y, (b.z - 0.05) * d)
  rail(b.y + 1.0)
  rail(b.y + 0.5)
  for (let x = -half; x <= half + 0.01; x += b.width / Math.round(b.width / 2.4)) s.box(0.05, 1.05, 0.05, x, b.y + 0.5, (b.z - 0.05) * d)
  s.box(b.width, 0.05, 0.05, 0, top + 1.15, (b.z + back) * d)
}

function goalPosts(s: Sculptor, plan: Plan): void {
  s.paint(C.post)
  for (const side of [-1, 1]) {
    const x = side * plan.halfLength
    s.tube([[x + side * 1.4, 0, 0], [x + side * 1.4, 2.1, 0], [x + side * 1.15, 2.75, 0], [x + side * 0.4, 3.05, 0], [x, 3.05, 0]], 0.09, 12)
    s.tube([[x, 3.05, -3.55], [x, 3.05, 3.55]], 0.06, 10, { capped: true })
    for (const z of [-3.55, 3.55]) s.tube([[x, 3.0, z], [x, 9.15, z]], 0.05, 10, { capped: true })
  }
}

function podium(s: Sculptor, p: Podium): void {
  const h = p.height
  s.at(p.x, 0, p.z)
  s.paint(C.deck).box(p.half * 2, 0.07, p.half * 2, 0, h - 0.035, 0)
  s.paint(C.rail)
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    s.box(0.05, h, 0.05, x * (p.half - 0.04), h / 2, z * (p.half - 0.04))
    s.box(0.035, 0.95, 0.035, x * (p.half - 0.04), h + 0.47, z * (p.half - 0.04))
  }
  for (const x of [-1, 1]) {
    s.box(0.035, 0.035, p.half * 2, x * (p.half - 0.04), h + 0.95, 0)
    s.box(0.035, 0.035, p.half * 2, x * (p.half - 0.04), h * 0.5, 0)
  }
  s.box(p.half * 2, 0.035, 0.035, 0, h * 0.5, -p.half + 0.04)
  s.box(p.half * 2, 0.035, 0.035, 0, h * 0.5, p.half - 0.04)
  s.paint(C.deck)
  for (let i = 1; i <= 3; i++) s.box(0.7, 0.05, 0.24, 0, (h * i) / 4, p.half + 0.95 - i * 0.24)
  s.at(0, 0, 0)
}

function pressBox(s: Sculptor, y: number, z: number, width: number): { windows: BufferGeometry } {
  const [h, d] = [3.1, 3.6]
  s.paint(C.wall).box(width, h, d, 0, y + h / 2, z)
  s.paint(C.deck).box(width + 0.7, 0.18, d + 0.9, 0, y + h + 0.09, z - 0.1)
  s.paint(C.rail).box(width + 0.5, 0.05, 0.05, 0, y + h + 1.2, z - d / 2 - 0.4)
  for (let x = -width / 2; x <= width / 2 + 0.01; x += width / 12) {
    s.box(0.05, 1.1, 0.05, x, y + h + 0.7, z - d / 2 - 0.4)
    s.paint(C.wall).box(0.16, 1.3, 0.1, x, y + 1.75, z - d / 2 - 0.03).paint(C.rail)
  }
  const windows = new PlaneGeometry(width - 0.4, 1.15).rotateY(Math.PI).translate(0, y + 1.75, z - d / 2 - 0.02)
  return { windows }
}

interface Tower { x: number; z: number; height: number }

/** Two overlapping rows of treetops on a clear strip, drawn once and wrapped around the horizon. */
function treeline(front: string, back: string, haze: string): Texture {
  const [w, h] = [4096, 256]
  const canvas = new OffscreenCanvas(w, h)
  const g = canvas.getContext('2d')!
  let seed = 5
  const random = (): number => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff)
  const row = (color: string, base: number, tall: number, size: number, step: number): void => {
    for (let x = -40; x < w + 40; x += step * (0.6 + random() * 0.8)) {
      const lift = Math.sin((x / w) * Math.PI * 6 + base) * 0.18 + Math.sin((x / w) * Math.PI * 22) * 0.1
      const top = h - base - tall * (0.62 + lift + random() * 0.42)
      const c = new Color(color)
      c.offsetHSL(0, 0, (random() - 0.5) * 0.035)
      g.fillStyle = `#${c.getHexString()}`
      const r = size * (0.7 + random() * 0.7)
      // Each crown is a heap of overlapping puffs, drawn at both edges so the strip wraps without a seam. The strip is
      // stretched sideways when it goes round the field, so the puffs are drawn tall.
      const tallness = 2.5
      const puffs = Array.from({ length: 16 }, () => {
        const v = random()
        return { x: (random() - 0.5) * r * (0.7 + v * 1.3), y: v * r * tallness * 1.5, r: r * (0.24 + random() * 0.24) }
      })
      for (const wrap of [-w, 0, w]) {
        for (const p of puffs) {
          g.beginPath()
          g.ellipse(x + wrap + p.x, top + p.y, p.r, p.r * tallness, 0, 0, Math.PI * 2)
          g.fill()
        }
        g.fillRect(x + wrap - r * 0.95, top + r * tallness * 1.1, r * 1.9, h)
      }
    }
  }
  row(back, 26, 118, 20, 12)
  row(front, 0, 96, 17, 10)
  const mist = g.createLinearGradient(0, 40, 0, h)
  mist.addColorStop(0, `${haze}00`)
  mist.addColorStop(1, `${haze}cc`)
  g.globalCompositeOperation = 'source-atop'
  g.fillStyle = mist
  g.fillRect(0, 0, w, h)
  const t = new CanvasTexture(canvas)
  t.colorSpace = SRGBColorSpace
  t.anisotropy = 4
  return t
}

function glowTexture(): Texture {
  const canvas = new OffscreenCanvas(128, 128)
  const g = canvas.getContext('2d')!
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  r.addColorStop(0, 'rgba(255,255,255,1)')
  r.addColorStop(0.08, 'rgba(255,255,255,0.55)')
  r.addColorStop(0.25, 'rgba(235,243,255,0.16)')
  r.addColorStop(0.6, 'rgba(220,235,255,0.035)')
  r.addColorStop(1, 'rgba(220,235,255,0)')
  g.fillStyle = r
  g.fillRect(0, 0, 128, 128)
  const t = new CanvasTexture(canvas)
  t.colorSpace = SRGBColorSpace
  return t
}

const TREES: Record<Mood, [string, string, string]> = {
  night: ['#0c1013', '#12171c', '#1c222b'],
  afternoon: ['#46582f', '#6b7a4e', '#d9c79a'],
}

/** A school stadium: track, home stands with a press box, a low visitors' side, four light poles and a line of trees. */
export class Stadium implements Venue {
  readonly group = new Group()
  readonly plan: Plan
  readonly podium: Podium
  readonly spots: Spots
  private ground: Ground
  private sky: Sky
  private oval: Oval
  private frame: Mesh<BufferGeometry, MeshLambertMaterial>
  private fixtures: Mesh<BufferGeometry, MeshLambertMaterial>
  private crowds: Crowd[]
  private windows: Mesh<BufferGeometry, MeshBasicMaterial>
  private lamps: InstancedMesh<CylinderGeometry, MeshBasicMaterial>
  private halos: Sprite[] = []
  private trees: Mesh<CylinderGeometry, MeshBasicMaterial>
  private treeArt: Record<Mood, Texture>
  private glow = glowTexture()
  private towers: Tower[]

  constructor(show: Show, renderer: WebGLRenderer) {
    this.plan = planOf(show.field)
    this.oval = ovalAround(this.plan)
    const { plan, oval } = this
    const jacket = cloth(show.uniform.jacket)
    this.ground = new Ground(show, plan, oval, jacket, renderer.capabilities.maxTextureSize, renderer.capabilities.getMaxAnisotropy())
    this.sky = new Sky(this.ground.grain)
    this.podium = { x: 0, z: plan.halfDepth + 2.9, half: 0.95, height: 1.35 }

    const s = new Sculptor('near')
    const near = oval.radius + oval.width + 2.6
    const home: Bleachers = { z: near, y: 1.25, rows: 30, width: Math.max(78, plan.halfWidth * 1.75), rise: 0.47, run: 0.8, side: 1 }
    const away: Bleachers = { z: near + 1, y: 0.7, rows: 9, width: 52, rise: 0.36, run: 0.74, side: -1 }
    const homeSeats: Seat[] = []
    const awaySeats: Seat[] = []
    bleachers(s, home, homeSeats)
    bleachers(s, away, awaySeats)
    // Only what stands among the performers throws a shadow; the poles and stands would stripe the whole field.
    const small = new Sculptor('near')
    goalPosts(small, plan)
    podium(small, this.podium)
    const top = home.y + home.rows * home.rise
    const boxZ = home.z + home.rows * home.run + 2
    const { windows } = pressBox(s, top - 0.4, boxZ, 30)

    const px = Math.max(50, plan.halfLength * 0.94)
    this.towers = [
      { x: -px, z: near + 22, height: 31 }, { x: px, z: near + 22, height: 31 },
      { x: -px, z: -near - 9.5, height: 28 }, { x: px, z: -near - 9.5, height: 28 },
    ]
    const lampAt: Matrix4[] = []
    for (const t of this.towers) {
      s.at(0, 0, 0).paint(C.pole).tube([[t.x, 0, t.z], [t.x, t.height + 1.6, t.z]], [0.42, 0.2], 10)
      const aim = new Matrix4().lookAt(new Vector3(0, 0, t.z * 0.1), new Vector3(t.x, t.height, t.z), new Vector3(0, 1, 0))
      const frame = new Matrix4().makeRotationY(Math.atan2(-t.x, -t.z * 0.9)).setPosition(t.x, t.height, t.z)
      s.place.copy(frame)
      for (let r = 0; r < 3; r++) s.paint(C.rail).box(6.4, 0.12, 0.12, 0, r * 1.05 - 0.6, 0.3)
      for (let r = 0; r < 3; r++) for (let k = 0; k < 7; k++) {
        const at = new Vector3((k - 3) * 0.95, r * 1.05 - 0.55, 0.62).applyMatrix4(frame)
        lampAt.push(aim.clone().setPosition(at))
        s.place.copy(aim).setPosition(at)
        s.paint(C.deck).spin([[0.36, 0.1], [0.3, 0.3], [-0.02, 0.41]], 12)
      }
    }
    s.at(0, 0, 0)
    this.frame = new Mesh(s.finishColored(COLORS), new MeshLambertMaterial({ vertexColors: true }))
    this.frame.receiveShadow = true
    this.fixtures = new Mesh(small.finishColored(COLORS), new MeshLambertMaterial({ vertexColors: true }))
    this.fixtures.receiveShadow = this.fixtures.castShadow = true
    this.windows = new Mesh(windows, new MeshBasicMaterial())

    // lookAt points -z at its target the way a camera does, so the lit face of each lamp is on -z.
    this.lamps = new InstancedMesh(new CylinderGeometry(0.38, 0.38, 0.03, 14).rotateX(Math.PI / 2), new MeshBasicMaterial(), lampAt.length)
    lampAt.forEach((m, i) => this.lamps.setMatrixAt(i, m))
    this.lamps.computeBoundingSphere()
    for (const t of this.towers) for (const [size, strength] of [[15, 0.85], [58, 0.3]] as const) {
      const halo = new Sprite(new SpriteMaterial({ map: this.glow, blending: AdditiveBlending, depthWrite: false, transparent: true, opacity: strength, fog: false }))
      halo.scale.setScalar(size)
      halo.position.set(t.x * 0.985, t.height + 0.5, t.z * 0.985)
      this.halos.push(halo)
    }

    this.crowds = [new Crowd(this.group, homeSeats, 0.6, jacket), new Crowd(this.group, awaySeats, 0.34, jacket)]

    this.treeArt = { night: treeline(...TREES.night), afternoon: treeline(...TREES.afternoon) }
    const far = oval.straight + oval.radius + 62
    this.trees = new Mesh(new CylinderGeometry(far, far, 21, 72, 1, true).translate(0, 9.4, 0), new MeshBasicMaterial({ transparent: true, side: BackSide, fog: false, depthWrite: false }))
    this.trees.renderOrder = 3

    this.group.add(this.ground.mesh, this.sky.mesh, this.frame, this.fixtures, this.windows, this.lamps, this.trees, ...this.halos)

    this.spots = {
      box: new Vector3(0, top + 5.2, boxZ - 1.4),
      frontRow: new Vector3(-7, home.y + 1.75, near + 1.2),
      sideline: new Vector3(-plan.halfWidth * 0.42, 1.75, plan.halfDepth + 2),
      director: new Vector3(0, this.podium.height + 1.68, this.podium.z),
    }
  }

  wear(uniform: Uniform): boolean {
    this.ground.setJacket(cloth(uniform.jacket))
    return true
  }

  setMood(mood: Mood): Light {
    const night = mood === 'night'
    this.trees.material.map = this.treeArt[mood]
    this.trees.material.needsUpdate = true
    for (const h of this.halos) h.visible = night
    this.lamps.material.color.set(night ? '#ffffff' : '#c9d0d6').multiplyScalar(night ? 6 : 0.8)
    this.windows.material.color.set(night ? '#ffdfa8' : '#5d6f7c').multiplyScalar(night ? 0.75 : 0.7)
    this.frame.material.color.setScalar(night ? 0.26 : 0.92)
    this.fixtures.material.color.setScalar(night ? 0.8 : 1)
    for (const c of this.crowds) c.set(night ? 0.3 : 0.9, night ? 1 : 0.09)

    if (night) {
      this.ground.setMood({ turf: '#506947', turfLight: '#5d7850', rough: '#363f2f', track: '#7d5347', apron: '#5f6163', white: '#f2f3ee', dark: 1 })
      this.sky.set({ low: '#3a4152', mid: '#1c212d', high: '#0d1018', sun: null, sunColor: '#000000', stars: 0.8, clouds: 0 })
      const from = (t: Tower): Vector3 => new Vector3(t.x, t.height, t.z)
      const [a, b, c, d] = this.towers.map(from) as [Vector3, Vector3, Vector3, Vector3]
      const fan = (t: Tower, dark: number): Light['fans'][number] => {
        const run = Math.hypot(t.x, t.z)
        return { x: -t.x / run, z: -t.z / run, length: (1.85 * run) / t.height, dark }
      }
      return {
        key: { from: a, color: '#f4f7ff', power: 2.5, softness: 2.2 },
        fills: [{ from: b, color: '#eef4ff', power: 1.35 }, { from: c, color: '#dfeaff', power: 0.9 }, { from: d, color: '#dfeaff', power: 0.9 }],
        sky: { up: '#8d97a8', down: '#3d463a', power: 0.6 },
        reflections: 0.75,
        exposure: 1.22,
        fog: { color: '#1f2531', near: 90, far: 330 },
        background: '#0d1018',
        fans: [fan(this.towers[1]!, 0.26), fan(this.towers[2]!, 0.17), fan(this.towers[3]!, 0.17)],
        contact: 0.5,
        silkGlow: 0.12,
      }
    }
    const sun = new Vector3(-0.62, 0.42, 0.52)
    this.ground.setMood({ turf: '#5f7f48', turfLight: '#728f55', rough: '#85905c', track: '#a8674f', apron: '#a9a49a', white: '#fbf8ee', dark: 0 })
    this.sky.set({ low: '#f3dcb4', mid: '#b9cfdc', high: '#5b8fc0', sun, sunColor: '#ffcf8a', stars: 0, clouds: 0.55 })
    return {
      key: { from: sun, color: '#ffdcae', power: 3.5, softness: 1.6 },
      fills: [{ from: new Vector3(0.6, 0.5, -0.6), color: '#a9c8ec', power: 0.35 }],
      sky: { up: '#bcd6f2', down: '#7f8a55', power: 1.15 },
      reflections: 0.8,
      exposure: 0.82,
      fog: { color: '#e6d5b4', near: 110, far: 520 },
      background: '#b9cfdc',
      fans: [],
      contact: 0.42,
      silkGlow: 0.22,
    }
  }

  dispose(): void {
    this.ground.dispose()
    this.sky.dispose()
    for (const c of this.crowds) c.dispose()
    for (const m of [this.frame, this.fixtures, this.windows, this.lamps, this.trees]) {
      m.geometry.dispose()
      m.material.dispose()
    }
    this.lamps.dispose()
    for (const h of this.halos) h.material.dispose()
    for (const t of Object.values(this.treeArt)) t.dispose()
    this.glow.dispose()
  }
}
