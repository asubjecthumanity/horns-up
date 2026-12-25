import {
  BackSide, Color, CylinderGeometry, DirectionalLight, Fog, FrontSide, HemisphereLight, Mesh, MeshBasicMaterial, NeutralToneMapping, PCFShadowMap, PMREMGenerator, PerspectiveCamera,
  Scene, SphereGeometry, SRGBColorSpace, Vector3, WebGLRenderer, type WebGLRenderTarget,
} from 'three'
import type { Media, PerformerId, Show } from '@core/types'
import { STEP_METERS } from '@core/geometry'
import { compileShow, type Compiled } from '@core/motion'
import { blend, eyeOf, lookingFrom, presetPose, type CameraPose, type CameraPreset } from './cameras'
import { Gym } from './gym'
import { Marks } from './marks'
import { Scenery } from './scenery'
import { Stadium } from './stadium'
import { Troupe } from './troupe'
import type { Light, Mood, Venue } from './venue'

export type { CameraPose, CameraPreset, Mood }

export interface StandsOptions {
  /**
   * For saving pictures and video: every `render()` is exact and nothing is drawn in between. Cameras cut instead of
   * gliding.
   */
  preserveDrawingBuffer?: boolean
}

const RAD = Math.PI / 180
/** White shows on grass, tarp and wood in either light. */
const CHOSEN = new Color('#ffffff')
/** Milliseconds a picture may take before playback looks rough on a 60 Hz screen, and how many to average over. */
const SMOOTH = 19.5
const SAMPLE = 45
const ROUGHEST = 0.75
const GLIDE = 900
const EYE = 1.64
/** How tall a performer has to be on screen, in pixels, to be drawn more carefully. */
const NEAR_FROM = 90
const MID_FROM = 44

/** The show in 3D. Knows nothing about React or the store: hand it a show and a count and it draws. */
export class StandsEngine {
  /** Called after someone moves the camera by hand, so the interface can show that it left its preset. */
  onCameraMoved: (() => void) | null = null

  private renderer: WebGLRenderer
  private scene = new Scene()
  private camera = new PerspectiveCamera(40, 1, 0.1, 1200)
  private key = new DirectionalLight()
  private fills = [new DirectionalLight(), new DirectionalLight(), new DirectionalLight()]
  private sky = new HemisphereLight()
  private troupe = new Troupe(this.scene)
  private marks = new Marks()
  private scenery = new Scenery(() => this.invalidate())
  private venue: Venue | null = null
  private light: Light | null = null
  private reflections = new Map<Mood, WebGLRenderTarget>()

  private show: Show | null = null
  private compiled: Compiled | null = null
  private frame = new Float64Array(0)
  private count = 0
  private colors: Color[] = []
  private selection = new Set<number>()
  private dots = false
  private mood: Mood = 'night'

  private preset: CameraPreset = 'box'
  private pose: CameraPose = { target: new Vector3(), distance: 70, around: 0, above: 0.3, fov: 40 }
  private glide: { from: CameraPose; started: number } | null = null
  private eyes = { index: -1, turn: 0, tilt: -0.06 }

  private readonly exact: boolean
  private ticket = 0
  private size = { width: 1, height: 1, ratio: 1 }
  /** Finest pixel ratio this computer has shown it can keep up with. */
  private finest = 2
  private pace = { last: 0, sum: 0, n: 0, before: 0, settled: false }
  private lost = false

  constructor(private canvas: HTMLCanvasElement | OffscreenCanvas, options: StandsOptions = {}) {
    this.exact = !!options.preserveDrawingBuffer
    this.renderer = new WebGLRenderer({ canvas: canvas as HTMLCanvasElement, antialias: true, preserveDrawingBuffer: this.exact, powerPreference: 'high-performance' })
    this.renderer.toneMapping = NeutralToneMapping
    this.renderer.outputColorSpace = SRGBColorSpace
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = PCFShadowMap
    this.key.castShadow = true
    this.key.shadow.bias = -0.0006
    this.key.shadow.normalBias = 0.035
    this.scene.add(this.key, this.key.target, ...this.fills, this.sky, this.marks.mesh, this.scenery.group)
    canvas.addEventListener('webglcontextlost', this.onLost)
    canvas.addEventListener('webglcontextrestored', this.onRestored)
  }

  // ───────────────────────── The show

  setShow(show: Show, media: Media): void {
    const old = this.show
    this.show = show
    this.compiled = compileShow(show)
    const samePlace = old && this.venue && old.field === show.field && old.ensemble === show.ensemble && (show.ensemble || old.title === show.title)
    if (!samePlace || (old.uniform !== show.uniform && !this.venue!.wear(show.uniform))) this.buildVenue(show)
    if (!old || old.uniform !== show.uniform) this.troupe.setUniform(show)
    if (!old || old.performers !== show.performers || old.sections !== show.sections || old.uniform.hatStyle !== show.uniform.hatStyle || old.field !== show.field) {
      const first = show.sets[0]?.positions ?? {}
      this.troupe.setPeople(show, this.compiled, (i) => {
        const p = first[show.performers[i]!.id]
        return !!p && this.onPodium(p.x * STEP_METERS, (show.field.depth / 2 - p.y) * STEP_METERS) > 0.5
      })
      const colorOf = new Map(show.sections.map((s) => [s.id, new Color(s.color)]))
      this.colors = show.performers.map((p) => colorOf.get(p.sectionId) ?? new Color('#808080'))
    } else if (old.sets !== show.sets) this.troupe.poser?.follow(this.compiled)
    this.scenery.set(show, media)
    this.setFrame(this.compiled.frame(Math.min(this.count, this.compiled.total)), Math.min(this.count, this.compiled.total))
  }

  /**
   * Everyone's x, y, facing at `count`, in performer order, straight from `compileShow(show).frame(count)`. Steps are
   * worked out from the show itself, so there is nothing else to pass.
   */
  setFrame(frame: Float64Array, count: number): void {
    if (this.frame.length !== frame.length) this.frame = new Float64Array(frame.length)
    this.frame.set(frame)
    this.count = count
    this.invalidate()
  }

  setSelection(ids: readonly PerformerId[]): void {
    const index = this.compiled?.indexOf
    this.selection = new Set(ids.map((id) => index?.get(id) ?? -1).filter((i) => i >= 0))
    this.invalidate()
  }

  setShowDots(on: boolean): void {
    this.dots = on
    this.invalidate()
  }

  setMood(mood: Mood): void {
    if (mood === this.mood && this.light) return
    this.mood = mood
    this.applyMood()
    this.invalidate()
  }

  /** Resolves once every prop picture is on its prop. Wait for it before saving a still or a video. */
  ready(): Promise<void> {
    return this.scenery.ready
  }

  // ───────────────────────── The camera

  /** Goes to a named spot, or anywhere at all. 'free' stays exactly where the camera is now. */
  setCamera(to: CameraPreset | CameraPose, performer?: PerformerId): void {
    const from = this.currentPose()
    if (typeof to !== 'string') {
      this.preset = 'free'
      this.pose = to
    } else {
      if (to === 'free') this.pose = from
      this.preset = to
      if (to === 'performer') {
        const index = performer === undefined ? -1 : (this.compiled?.indexOf.get(performer) ?? -1)
        this.eyes = { index: index >= 0 ? index : Math.max(0, this.eyes.index), turn: 0, tilt: -0.06 }
      }
    }
    const still = this.exact || to === 'free' || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)
    this.glide = still || !this.show ? null : { from, started: performance.now() }
    this.invalidate()
  }

  getCamera(): CameraPose {
    return this.currentPose()
  }

  /** Drag: swings around the field, or turns the head when looking out of a performer's eyes. Pixels. */
  orbit(dx: number, dy: number): void {
    if (this.preset === 'performer') {
      const perPixel = (this.camera.fov * RAD) / this.size.height
      this.eyes.turn = Math.max(-2.4, Math.min(2.4, this.eyes.turn + dx * perPixel))
      this.eyes.tilt = Math.max(-1.1, Math.min(0.9, this.eyes.tilt + dy * perPixel))
      this.invalidate()
      return
    }
    this.takeOver((p) => {
      p.around -= (dx / this.size.height) * 2.6
      p.above = Math.max(0.02, Math.min(Math.PI / 2 - 0.0005, p.above + (dy / this.size.height) * 1.8))
    })
  }

  /** Right-drag: slides along the ground under the pointer. Pixels. */
  pan(dx: number, dy: number): void {
    this.takeOver((p) => {
      const perPixel = (2 * p.distance * Math.tan((p.fov / 2) * RAD)) / this.size.height
      const [s, c] = [Math.sin(p.around), Math.cos(p.around)]
      const away = dy * perPixel / Math.max(0.25, Math.sin(p.above))
      p.target.x += -dx * perPixel * c - away * s
      p.target.z += dx * perPixel * s - away * c
      const plan = this.venue!.plan
      p.target.x = Math.max(-plan.halfLength * 1.3, Math.min(plan.halfLength * 1.3, p.target.x))
      p.target.z = Math.max(-plan.halfDepth * 2, Math.min(plan.halfDepth * 2, p.target.z))
    })
  }

  /** Wheel or pinch. Above 1 moves closer. */
  dolly(factor: number): void {
    this.takeOver((p) => void (p.distance = Math.max(2, Math.min(190, p.distance / factor))))
  }

  private takeOver(change: (p: CameraPose) => void): void {
    if (!this.show) return
    const p = this.currentPose()
    p.target = p.target.clone()
    this.glide = null
    this.pose = p
    change(p)
    this.preset = 'free'
    this.onCameraMoved?.()
    this.invalidate()
  }

  private settledPose(): CameraPose {
    if (this.preset === 'free' || !this.show || !this.venue) return { ...this.pose }
    if (this.preset === 'performer') return this.eyesPose()
    return presetPose(this.preset, this.show, this.venue, this.size.width / this.size.height)
  }

  private currentPose(): CameraPose {
    const to = this.settledPose()
    if (!this.glide) return to
    const t = (performance.now() - this.glide.started) / GLIDE
    if (t >= 1) {
      this.glide = null
      return to
    }
    return blend(this.glide.from, to, t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
  }

  private eyesPose(): CameraPose {
    const i = this.eyes.index
    const f = (this.frame[i * 3 + 2] ?? 0) * RAD
    const at = this.where(i)
    const eye = new Vector3(at.x + Math.sin(f) * 0.14, at.y + EYE, at.z + Math.cos(f) * 0.14)
    const yaw = f + this.eyes.turn
    const t = this.eyes.tilt
    return lookingFrom(eye, new Vector3(Math.sin(yaw) * Math.cos(t), Math.sin(t), Math.cos(yaw) * Math.cos(t)).multiplyScalar(6).add(eye), 64)
  }

  // ───────────────────────── Drawing

  /** Fits the canvas to its place on the page, or to exact pixels when given a size. */
  resize(width?: number, height?: number): void {
    const el = this.canvas
    const css = 'clientWidth' in el
    const w = width ?? (css ? el.clientWidth : el.width)
    const h = height ?? (css ? el.clientHeight : el.height)
    if (w < 1 || h < 1) return
    const ratio = width === undefined && css ? Math.min(devicePixelRatio, this.finest) : 1
    this.size = { width: w, height: h, ratio }
    this.renderer.setPixelRatio(ratio)
    this.renderer.setSize(w, h, false)
    this.invalidate()
  }

  /**
   * Call on every count while the show plays. When pictures come too slowly it gives up a little sharpness at a time,
   * and stops as soon as that does not help: then the screen itself is slow, not the drawing.
   */
  keepPace(now: number): void {
    const p = this.pace
    const took = now - p.last
    p.last = now
    // A long gap is a pause or a busy window, not a slow picture.
    if (p.settled || took > 250) return
    p.sum += took
    if (++p.n < SAMPLE) return
    const average = p.sum / p.n
    p.sum = p.n = 0
    if (average <= SMOOTH) return
    const helped = !p.before || average < p.before * 0.94
    p.before = average
    p.settled = !helped || this.size.ratio <= ROUGHEST
    this.finest = helped ? Math.max(ROUGHEST, this.size.ratio - 0.25) : Math.min(2, this.size.ratio + 0.25)
    this.resize()
  }

  render(): void {
    if (!this.show || !this.venue || !this.light || this.lost) return
    this.draw(this.size.width, this.size.height, this.size.ratio)
    if (this.glide) this.invalidate()
  }

  /** The view as a PNG at any size, framed for that shape. */
  async renderStill(width: number, height: number): Promise<Blob> {
    await this.ready()
    const { size, canvas, renderer } = this
    this.glide = null
    this.size = { width, height, ratio: 1 }
    renderer.setPixelRatio(1)
    renderer.setSize(width, height, false)
    this.draw(width, height, 1)
    // The browser copies the picture before this returns, so the screen can go straight back to its own size.
    const picture = 'convertToBlob' in canvas
      ? canvas.convertToBlob({ type: 'image/png' })
      : new Promise<Blob>((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error('The picture could not be made. Try a smaller size.'))), 'image/png'))
    this.size = size
    renderer.setPixelRatio(size.ratio)
    renderer.setSize(size.width, size.height, false)
    this.draw(size.width, size.height, size.ratio)
    return picture
  }

  /** The performer under a point on the page, or null. */
  pick(clientX: number, clientY: number): PerformerId | null {
    if (!this.show || !('getBoundingClientRect' in this.canvas)) return null
    const box = this.canvas.getBoundingClientRect()
    const x = ((clientX - box.left) / box.width) * 2 - 1
    const y = 1 - ((clientY - box.top) / box.height) * 2
    const eye = this.camera.position
    const dir = new Vector3(x, y, 0.5).unproject(this.camera).sub(eye).normalize()
    const perPixel = (2 * Math.tan((this.camera.fov / 2) * RAD)) / box.height
    let best = Infinity
    let hit = -1
    const people = this.show.performers.length
    for (let i = 0; i < people; i++) {
      if (this.preset === 'performer' && i === this.eyes.index) continue
      const at = this.where(i)
      // Distance from the ray to a standing post, with a few pixels of forgiveness for people far away.
      const [ox, oz] = [at.x - eye.x, at.z - eye.z]
      const flat = dir.x * dir.x + dir.z * dir.z
      const t = flat > 1e-9 ? (ox * dir.x + oz * dir.z) / flat : (at.y - eye.y) / dir.y
      if (t < 0.3) continue
      const height = eye.y + dir.y * t - at.y
      const over = height < 0 ? -height : height > 1.95 ? height - 1.95 : 0
      const miss = Math.hypot(ox - dir.x * t, oz - dir.z * t, over)
      if (miss < Math.max(0.36, perPixel * t * 7) && t + miss * 4 < best) {
        best = t + miss * 4
        hit = i
      }
    }
    return hit >= 0 ? this.show.performers[hit]!.id : null
  }

  /** Numbers for judging speed: what the last picture cost to describe. */
  get cost(): { calls: number; triangles: number } {
    const { calls, triangles } = this.renderer.info.render
    return { calls, triangles }
  }

  dispose(): void {
    if (this.ticket) cancelAnimationFrame(this.ticket)
    this.lost = true
    this.canvas.removeEventListener('webglcontextlost', this.onLost)
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored)
    this.troupe.dispose()
    this.marks.dispose()
    this.scenery.dispose()
    this.venue?.dispose()
    for (const t of this.reflections.values()) t.dispose()
    this.key.shadow.dispose()
    this.renderer.dispose()
    // Browsers keep only a few of these alive, and the view opens a new one each time it is shown.
    this.renderer.forceContextLoss()
  }

  // ───────────────────────── Inside

  private invalidate(): void {
    if (this.exact || this.ticket) return
    this.ticket = requestAnimationFrame(() => {
      this.ticket = 0
      this.render()
    })
  }

  private onLost = (e: Event): void => {
    e.preventDefault()
    this.lost = true
  }

  private onRestored = (): void => {
    this.lost = false
    if (this.show) this.buildVenue(this.show)
    this.invalidate()
  }

  private buildVenue(show: Show): void {
    if (this.venue) {
      this.scene.remove(this.venue.group)
      this.venue.dispose()
    }
    for (const t of this.reflections.values()) t.dispose()
    this.reflections.clear()
    this.venue = show.field.kind === 'floor' ? new Gym(show, this.renderer) : new Stadium(show, this.renderer)
    this.scene.add(this.venue.group)
    this.applyMood()
  }

  private applyMood(): void {
    if (!this.venue) return
    const light = (this.light = this.venue.setMood(this.mood))
    this.key.color.set(light.key.color)
    this.key.intensity = light.key.power
    this.key.shadow.radius = light.key.softness
    this.fills.forEach((lamp, i) => {
      const f = light.fills[i]
      lamp.visible = !!f
      if (!f) return
      lamp.color.set(f.color)
      lamp.intensity = f.power
      lamp.position.copy(f.from).normalize()
    })
    this.sky.color.set(light.sky.up)
    this.sky.groundColor.set(light.sky.down)
    this.sky.intensity = light.sky.power
    this.scene.fog = light.fog ? new Fog(light.fog.color, light.fog.near, light.fog.far) : null
    this.scene.background = new Color(light.background)
    this.renderer.toneMappingExposure = light.exposure
    this.troupe.glow.value = light.silkGlow
    let env = this.reflections.get(this.mood)
    if (!env) {
      env = surroundings(this.renderer, light)
      this.reflections.set(this.mood, env)
    }
    this.scene.environment = env.texture
    this.scene.environmentIntensity = light.reflections
  }

  /** 1 well inside the podium's platform, falling to 0 just off its edge. */
  private onPodium(x: number, z: number): number {
    const p = this.venue?.podium
    if (!p) return 0
    const inside = p.half - Math.max(Math.abs(x - p.x), Math.abs(z - p.z))
    const t = Math.max(0, Math.min(1, inside / 0.6 + 1))
    return t * t * (3 - 2 * t)
  }

  private ground = (x: number, z: number): number =>
    Math.max(this.onPodium(x, z) * (this.venue?.podium?.height ?? 0), this.scenery.heightAt(x, z))

  private where(i: number): { x: number; y: number; z: number } {
    const x = (this.frame[i * 3] ?? 0) * STEP_METERS
    const z = (this.show!.field.depth / 2 - (this.frame[i * 3 + 1] ?? 0)) * STEP_METERS
    return { x, y: this.ground(x, z), z }
  }

  private draw(width: number, height: number, ratio: number): void {
    const { show, compiled, venue, camera } = this
    if (!show || !compiled || !venue) return
    this.scenery.update(show, compiled, this.count)

    const pose = this.currentPose()
    eyeOf(pose, camera.position)
    camera.fov = pose.fov
    camera.aspect = width / height
    camera.near = this.preset === 'performer' ? 0.05 : 0.2
    camera.updateProjectionMatrix()
    camera.lookAt(pose.target)
    camera.updateMatrixWorld()

    const hidden = this.preset === 'performer' && !this.glide ? this.eyes.index : -1
    this.troupe.poser?.pose(this.frame, this.count, this.ground)
    const pixels = (1.75 * height * ratio) / (2 * Math.tan((pose.fov / 2) * RAD))
    this.troupe.update(this.count, (i) => {
      const x = this.frame[i * 3]! * STEP_METERS - camera.position.x
      const z = (show.field.depth / 2 - this.frame[i * 3 + 1]!) * STEP_METERS - camera.position.z
      const tall = pixels / Math.hypot(x, z, camera.position.y - 1)
      return tall > NEAR_FROM ? 'near' : tall > MID_FROM ? 'mid' : 'far'
    }, hidden)
    this.layMarks(show, hidden)
    this.aimShadows(pose)
    this.renderer.render(this.scene, camera)
  }

  private layMarks(show: Show, hidden: number): void {
    const { marks, light } = this
    const n = show.performers.length
    marks.begin(n * (3 + light!.fans.length))
    const spots = show.performers.map((_, i) => this.where(i))
    const standing = (i: number): boolean => !this.troupe.isVacant(i)
    // From straight above, overlapping shadows would hide the picture.
    const slant = 1 - 0.9 * Math.max(0, Math.min(1, (this.camera.position.y / Math.max(1, this.camera.position.length()) - 0.6) / 0.35))
    for (const f of light!.fans) spots.forEach((p, i) => standing(i) && marks.fan(p.x, p.y, p.z, f.x, f.z, f.length, f.dark * slant))
    spots.forEach((p, i) => standing(i) && marks.shoes(p.x, p.y, p.z, light!.contact))
    // Dots and rings stay easy to see from far away without swallowing a neighbour up close.
    const perPixel = (2 * this.camera.position.length() * Math.tan((this.camera.fov / 2) * RAD)) / this.size.height
    const dot = Math.max(0.46, Math.min(0.82, perPixel * 5))
    if (this.dots) spots.forEach((p, i) => marks.dot(p.x, p.y, p.z, this.colors[i]!, dot))
    const size = Math.max(0.62, Math.min(0.84, perPixel * 8))
    for (const i of this.selection) if (i !== hidden) marks.ring(spots[i]!.x, spots[i]!.y + 0.004, spots[i]!.z, CHOSEN, size)
    marks.end()
  }

  /** One shadow map has to be sharp at the front rail and still cover the field, so it follows what the camera can see. */
  private aimShadows(pose: CameraPose): void {
    const { plan } = this.venue!
    const low = pose.distance < 40 && this.camera.position.y < 6
    const eye = this.camera.position
    const cx = low ? Math.max(-plan.halfLength, Math.min(plan.halfLength, eye.x * 0.35 + pose.target.x * 0.65)) : 0
    const cz = low ? pose.target.z * 0.7 + eye.z * 0.3 : 0
    const halfX = low ? Math.min(plan.halfLength + 3, 34) : plan.halfLength + 3
    const halfZ = low ? Math.min(plan.halfDepth + 4, 27) : plan.halfDepth + 5
    const dir = this.light!.key.from.clone().normalize()
    const { shadow } = this.key
    this.key.target.position.set(cx, 0, cz)
    this.key.position.copy(this.key.target.position).addScaledVector(dir, 130)
    this.key.target.updateMatrixWorld()

    // Box around the covered ground, seen from the light.
    const right = new Vector3(0, 1, 0).cross(dir).normalize()
    const up = dir.clone().cross(right)
    let [w, h] = [0, 0]
    for (const x of [-halfX, halfX]) for (const z of [-halfZ, halfZ]) for (const y of [0, 3]) {
      const p = new Vector3(x, y, z)
      w = Math.max(w, Math.abs(p.dot(right)))
      h = Math.max(h, Math.abs(p.dot(up)))
    }
    const c = shadow.camera
    if (c.right !== w || c.top !== h) {
      c.left = -w
      c.right = w
      c.top = h
      c.bottom = -h
      c.near = 20
      c.far = 240
      c.updateProjectionMatrix()
      const [mw, mh] = w > h ? [3072, 2048] : [2048, 3072]
      if (shadow.mapSize.x !== mw || shadow.mapSize.y !== mh) {
        shadow.mapSize.set(mw, mh)
        shadow.map?.dispose()
        shadow.map = null
      }
    }
  }
}

/** What brass and sequins see: sky above, ground below, and the lamps themselves. */
function surroundings(renderer: WebGLRenderer, light: Light): WebGLRenderTarget {
  const scene = new Scene()
  const ball = new SphereGeometry(1, 16, 8)
  const add = (radius: number, at: Vector3, color: Color, inside = false): void => {
    const m = new Mesh(ball, new MeshBasicMaterial({ color, side: inside ? BackSide : FrontSide }))
    m.scale.setScalar(radius)
    m.position.copy(at)
    scene.add(m)
  }
  const up = new Color(light.sky.up).multiplyScalar(0.35 + light.sky.power * 0.45)
  const down = new Color(light.sky.down).multiplyScalar(0.2 + light.sky.power * 0.3)
  add(50, new Vector3(), up.clone().multiplyScalar(0.85), true)
  // Bright at the horizon, dark just under it: that edge sliding over a curve is what makes metal read as metal.
  const glow = up.clone().lerp(new Color(light.key.color), 0.5).multiplyScalar(1.5)
  const horizon = new Mesh(new CylinderGeometry(44, 44, 9, 24, 1, true).translate(0, 3, 0), new MeshBasicMaterial({ color: glow, side: BackSide }))
  scene.add(horizon)
  add(40, new Vector3(0, -41.5, 0), down.lerp(new Color('#1c1812'), 0.4))
  for (const l of [light.key, ...light.fills]) add(3.4, l.from.clone().normalize().multiplyScalar(36), new Color(l.color).multiplyScalar(9 * l.power))
  const maker = new PMREMGenerator(renderer)
  const target = maker.fromScene(scene, 0.02)
  maker.dispose()
  ball.dispose()
  horizon.geometry.dispose()
  scene.traverse((o) => o instanceof Mesh && (o.material as MeshBasicMaterial).dispose())
  return target
}
