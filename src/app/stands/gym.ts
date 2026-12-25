import {
  CanvasTexture, Color, Group, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, MeshLambertMaterial, MeshStandardMaterial, PlaneGeometry,
  SRGBColorSpace, Vector3, type BufferGeometry, type WebGLRenderer,
} from 'three'
import type { Show } from '@core/types'
import { STEP_METERS } from '@core/geometry'
import { Crowd, type Seat } from './crowd'
import { planOf, type Plan } from './ground'
import { Sculptor } from './mesh'
import { cloth } from './paint'
import type { Light, Mood, Spots, Venue } from './venue'

const C = { wall: 0, pad: 1, truss: 2, seat: 3, step: 4, rail: 5, backboard: 6, rim: 7, banner: 8, bannerTrim: 9 }
const COLORS = ['#b9b6ae', '#3a4552', '#4d5257', '#7b6a55', '#6f6a62', '#8f9498', '#e9ecee', '#d2602a'].map((c) => new Color(c))

const DUST = new Color('#5b5a58')

interface Hall { halfX: number; front: number; back: number; height: number }

/** Maple boards, court lines, and the show's own floor laid over the top. */
function paintFloor(show: Show, plan: Plan, hall: Hall, maxSize: number): OffscreenCanvas {
  const [wide, deep] = [hall.halfX * 2, hall.front + hall.back]
  const scale = Math.min(maxSize, 4096) / wide
  const canvas = new OffscreenCanvas(Math.round(wide * scale), Math.round(deep * scale))
  const g = canvas.getContext('2d', { alpha: false })!
  g.fillStyle = '#a88a62'
  g.fillRect(0, 0, canvas.width, canvas.height)
  g.setTransform(scale, 0, 0, scale, canvas.width / 2, hall.back * scale)
  let seed = 3
  const random = (): number => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff)
  const board = 0.11
  for (let y = -hall.back; y < hall.front; y += board) {
    let x = -hall.halfX - random() * 2
    while (x < hall.halfX) {
      const length = 1 + random() * 2.2
      const l = 0.5 + (random() - 0.5) * 0.09
      g.fillStyle = `hsl(${32 + random() * 5} 31% ${l * 104}%)`
      g.fillRect(x, y, length - 0.008, board - 0.006)
      x += length
    }
  }
  const { uniform } = show
  g.lineWidth = 0.055
  g.strokeStyle = '#f4f1e6'
  const [cx, cy] = [14.33, 7.62]
  g.strokeRect(-cx, -cy, cx * 2, cy * 2)
  const line = (x1: number, y1: number, x2: number, y2: number): void => {
    g.beginPath()
    g.moveTo(x1, y1)
    g.lineTo(x2, y2)
    g.stroke()
  }
  line(0, -cy, 0, cy)

  // The floor cloth: a quiet dark ground with the uniform's colours swept across it.
  const [w, d] = [plan.halfWidth, plan.halfDepth]
  g.save()
  g.beginPath()
  g.rect(-w, -d, w * 2, d * 2)
  g.clip()
  g.fillStyle = '#30353c'
  g.fillRect(-w, -d, w * 2, d * 2)
  const sweep = (color: string, alpha: number, lift: number, thick: number): void => {
    g.globalAlpha = alpha
    g.fillStyle = color
    g.beginPath()
    g.moveTo(-w, d * (0.75 - lift))
    g.bezierCurveTo(-w * 0.3, d * (0.7 - lift), w * 0.1, -d * (0.2 + lift), w, -d * (0.55 + lift))
    g.lineTo(w, -d * (0.55 + lift) + d * thick)
    g.bezierCurveTo(w * 0.15, d * (thick - 0.1 - lift), -w * 0.25, d * (0.75 - lift + thick * 0.5), -w, d * (0.75 - lift) + d * thick)
    g.fill()
  }
  sweep(uniform.jacket, 0.55, 0.1, 0.55)
  sweep(uniform.guard, 0.4, 0.45, 0.24)
  sweep(uniform.accent, 0.5, 0.24, 0.05)
  g.globalAlpha = 1
  g.restore()
  g.lineWidth = 0.06
  g.strokeStyle = '#f0eee6'
  g.strokeRect(-w + 0.2, -d + 0.2, w * 2 - 0.4, d * 2 - 0.4)
  // Reference ticks every eight steps, front and back, the way indoor floors are taped.
  const eight = 8 * STEP_METERS
  for (let k = -Math.floor(w / eight); k <= w / eight; k++) for (const s of [-1, 1]) line(k * eight, s * (d - 0.2), k * eight, s * (d - (k === 0 ? 0.8 : 0.5)))
  return canvas
}

/** A basketball hall with the baskets swung up: the home of indoor shows. */
export class Gym implements Venue {
  readonly group = new Group()
  readonly plan: Plan
  readonly podium = null
  readonly spots: Spots
  private floor: Mesh<PlaneGeometry, MeshStandardMaterial>
  private frame: Mesh<BufferGeometry, MeshLambertMaterial>
  private lamps: Mesh<BufferGeometry, MeshBasicMaterial>
  private windows: Mesh<BufferGeometry, MeshBasicMaterial>
  private crowd: Crowd

  constructor(show: Show, renderer: WebGLRenderer) {
    this.plan = planOf(show.field)
    const { plan } = this
    const rows = 12
    const [rise, run] = [0.42, 0.78]
    const seatFrom = plan.halfDepth + 3.4
    const hall: Hall = { halfX: Math.max(23, plan.halfWidth + 7), front: seatFrom + rows * run + 2.2, back: plan.halfDepth + 7, height: Math.max(12.5, plan.halfWidth * 0.55) }

    const art = new CanvasTexture(paintFloor(show, plan, hall, renderer.capabilities.maxTextureSize))
    art.colorSpace = SRGBColorSpace
    art.minFilter = LinearMipmapLinearFilter
    art.anisotropy = renderer.capabilities.getMaxAnisotropy()
    this.floor = new Mesh(
      new PlaneGeometry(hall.halfX * 2, hall.front + hall.back).rotateX(-Math.PI / 2).translate(0, 0, (hall.front - hall.back) / 2),
      new MeshStandardMaterial({ map: art, roughness: 0.55, metalness: 0 }),
    )
    this.floor.receiveShadow = true
    this.floor.renderOrder = 1

    const s = new Sculptor('near')
    const deep = hall.front + hall.back
    const mid = (hall.front - hall.back) / 2
    // Walls face inward: thin slabs just outside the floor.
    s.paint(C.wall)
    s.box(hall.halfX * 2 + 1, hall.height, 0.4, 0, hall.height / 2, -hall.back - 0.2)
    s.box(hall.halfX * 2 + 1, hall.height, 0.4, 0, hall.height / 2, hall.front + 0.2)
    for (const e of [-1, 1]) s.box(0.4, hall.height, deep, e * (hall.halfX + 0.2), hall.height / 2, mid)
    s.paint(C.pad)
    s.box(hall.halfX * 2, 2.1, 0.12, 0, 1.15, -hall.back + 0.06)
    for (const e of [-1, 1]) s.box(0.12, 2.1, deep, e * (hall.halfX - 0.06), 1.15, mid)
    s.paint(C.truss).box(hall.halfX * 2 + 1, 0.3, deep + 1, 0, hall.height + 0.15, mid)
    for (let z = -hall.back + 2.5; z < hall.front; z += 4.6) {
      s.box(hall.halfX * 2, 0.16, 0.16, 0, hall.height - 0.35, z)
      s.box(hall.halfX * 2, 0.12, 0.12, 0, hall.height - 1.5, z)
      for (let x = -hall.halfX; x < hall.halfX; x += 2.3) {
        s.tube([[x, hall.height - 0.35, z], [x + 1.15, hall.height - 1.5, z], [x + 2.3, hall.height - 0.35, z]], 0.045, 8)
      }
    }
    const seats: Seat[] = []
    const half = Math.min(hall.halfX - 2.5, plan.halfWidth + 3)
    for (let r = 0; r < rows; r++) {
      const [y, z] = [0.35 + r * rise, seatFrom + (r + 0.5) * run]
      s.paint(C.step).box(half * 2, y, run, 0, y / 2, z)
      s.paint(C.seat)
      for (let k = -2; k < 2; k++) s.box(half / 2 - 1.1, 0.06, 0.28, (k + 0.5) * (half / 2), y + 0.42, z + 0.1)
      for (let x = -half + 0.8; x < half - 0.6; x += 0.56) {
        const inBlock = Math.abs((((x / (half / 2)) % 1) + 1) % 1 - 0.5) < 0.42
        if (inBlock) seats.push({ x, y: y + 0.44, z: z + 0.1, facing: Math.PI })
      }
    }
    s.paint(C.rail).box(half * 2, 0.05, 0.05, 0, 1.25, seatFrom - 0.05)
    for (let x = -half; x <= half + 0.01; x += half / 8) s.box(0.05, 1.25, 0.05, x, 0.62, seatFrom - 0.05)
    for (const e of [-1, 1]) {
      const x = e * (hall.halfX - 2.4)
      s.paint(C.backboard).box(0.06, 1.07, 1.83, x, 6.6, 0)
      s.paint(C.rim).tube([[x - e * 0.15, 6.2, -0.22], [x - e * 0.6, 6.2, -0.2], [x - e * 0.62, 6.2, 0.2], [x - e * 0.15, 6.2, 0.22]], 0.02, 8)
      s.paint(C.truss).tube([[x + e * 0.05, 6.6, 0], [x + e * 1.4, hall.height - 1.4, 0]], 0.07, 8)
    }
    // Banners from past seasons, high on the far wall.
    for (let i = 0; i < 9; i++) {
      const x = (i - 4) * Math.min(3.4, (hall.halfX * 2 - 6) / 9)
      s.paint(i % 3 === 1 ? C.bannerTrim : C.banner).box(1.5, 2.3, 0.03, x, hall.height - 5.4, -hall.back + 0.1)
      s.paint(i % 3 === 1 ? C.banner : C.bannerTrim).box(1.5, 0.16, 0.04, x, hall.height - 6.35, -hall.back + 0.1).box(0.9, 0.5, 0.04, x, hall.height - 5.1, -hall.back + 0.1)
    }
    const cloths = [show.uniform.jacket, show.uniform.accent].map((c) => cloth(c).lerp(DUST, 0.35))
    this.frame = new Mesh(s.finishColored([...COLORS, ...cloths]), new MeshLambertMaterial({ vertexColors: true }))
    this.frame.receiveShadow = true

    const l = new Sculptor('near')
    for (let z = -hall.back + 4.8; z < hall.front - 2; z += 4.6) for (let x = -hall.halfX + 5; x <= hall.halfX - 4; x += (hall.halfX * 2 - 10) / 5) l.box(1.5, 0.08, 0.5, x, hall.height - 1.75, z)
    this.lamps = new Mesh(l.finish(), new MeshBasicMaterial({ fog: false }))
    const w = new Sculptor('near')
    for (let x = -hall.halfX + 3; x < hall.halfX - 3; x += 5.2) w.box(4.2, 1.5, 0.1, x + 1.6, hall.height - 3.1, -hall.back + 0.03)
    this.windows = new Mesh(w.finish(), new MeshBasicMaterial({ fog: false }))

    this.crowd = new Crowd(this.group, seats, 0.62, cloth(show.uniform.jacket))
    this.group.add(this.floor, this.frame, this.lamps, this.windows)

    const top = 0.35 + rows * rise
    this.spots = {
      box: new Vector3(0, top + 4.4, hall.front - 1.1),
      frontRow: new Vector3(-3.2, 1.6, seatFrom + 0.4),
      sideline: new Vector3(-plan.halfWidth * 0.8, 1.7, plan.halfDepth + 2.4),
      // Up a stepladder, to see over the drum major.
      director: new Vector3(0, 3.5, plan.halfDepth + 3),
    }
  }

  wear(): boolean {
    // The floor cloth is printed in the school's colours.
    return false
  }

  setMood(mood: Mood): Light {
    const night = mood === 'night'
    this.lamps.material.color.set(night ? '#fff4e2' : '#eef2f4').multiplyScalar(night ? 3.2 : 1.3)
    this.windows.material.color.set(night ? '#0d1420' : '#e9f2fa').multiplyScalar(night ? 1 : 2.1)
    this.frame.material.color.setScalar(night ? 0.36 : 0.95)
    this.crowd.set(night ? 0.14 : 0.7, night ? 1 : 0.1)
    return {
      key: { from: new Vector3(-0.32, 1, 0.5), color: night ? '#fff0dc' : '#fffaf0', power: night ? 2.7 : 1.9, softness: 4 },
      fills: night
        ? [{ from: new Vector3(0.6, 0.8, 0.45), color: '#ffe9cf', power: 1.0 }, { from: new Vector3(0, 0.7, -0.8), color: '#cfdcff', power: 0.7 }]
        : [{ from: new Vector3(0, 0.55, -1), color: '#dbe9f7', power: 1.5 }],
      sky: { up: night ? '#8f8a80' : '#d9dfe4', down: '#6b5236', power: night ? 0.45 : 1.15 },
      reflections: night ? 0.55 : 0.85,
      exposure: night ? 0.95 : 0.9,
      fog: null,
      background: '#0c0d10',
      fans: [{ x: -0.4, z: -0.3, length: 0.75, dark: 0.2 }, { x: 0.1, z: 0.6, length: 0.7, dark: 0.14 }],
      contact: 0.5,
      silkGlow: 0.26,
    }
  }

  dispose(): void {
    this.crowd.dispose()
    this.floor.material.map?.dispose()
    for (const m of [this.floor, this.frame, this.lamps, this.windows]) {
      m.geometry.dispose()
      m.material.dispose()
    }
  }
}
