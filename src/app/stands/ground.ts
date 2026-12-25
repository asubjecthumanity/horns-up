import {
  CanvasTexture, Color, DataTexture, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshLambertMaterial, PlaneGeometry, RepeatWrapping,
  RGBAFormat, RGFormat, UnsignedByteType, Vector2, Vector3, Vector4, type Texture,
} from 'three'
import type { FieldSpec, Show } from '@core/types'
import { yardLines } from '@core/field'
import { STEP_METERS } from '@core/geometry'

const FOOT = 0.3048
const YARD = 0.9144

/** Field measurements in metres, centred on the middle of the field. */
export interface Plan {
  /** Middle to goal line. */
  halfWidth: number
  halfDepth: number
  endZone: number
  /** Middle to the end line. */
  halfLength: number
}

export const planOf = (field: FieldSpec): Plan => {
  const halfWidth = (field.width / 2) * STEP_METERS
  const endZone = field.endZone * STEP_METERS
  return { halfWidth, endZone, halfDepth: (field.depth / 2) * STEP_METERS, halfLength: halfWidth + endZone }
}

/** The oval is a standard 400 m track unless the field needs a bigger one. */
export interface Oval { straight: number; radius: number; width: number }
export function ovalAround(plan: Plan): Oval {
  const radius = Math.max(36.5, plan.halfDepth + 9)
  const reach = Math.sqrt(Math.max(0, (radius - 3.5) ** 2 - plan.halfDepth ** 2))
  return { radius, straight: Math.max(42.2, plan.halfLength - reach), width: 9.76 }
}

/** Repeating grain. Red is fine blades, green is broad wear, blue is something in between. */
export function grainTexture(): DataTexture {
  const n = 256
  let seed = 7
  const random = (): number => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff)
  const layer = (cells: number): Float32Array => {
    const grid = Float32Array.from({ length: cells * cells }, random)
    const out = new Float32Array(n * n)
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const [fx, fy] = [(x / n) * cells, (y / n) * cells]
      const [ix, iy] = [Math.floor(fx), Math.floor(fy)]
      const s = (t: number): number => t * t * (3 - 2 * t)
      const [u, v] = [s(fx - ix), s(fy - iy)]
      const at = (a: number, b: number): number => grid[(b % cells) * cells + (a % cells)]!
      out[y * n + x] = (at(ix, iy) * (1 - u) + at(ix + 1, iy) * u) * (1 - v) + (at(ix, iy + 1) * (1 - u) + at(ix + 1, iy + 1) * u) * v
    }
    return out
  }
  const [a, b, c, d, e, f] = [layer(256), layer(128), layer(64), layer(6), layer(12), layer(24)]
  const data = new Uint8Array(n * n * 4)
  for (let i = 0; i < n * n; i++) {
    data[i * 4] = 255 * (a[i]! * 0.55 + b[i]! * 0.45)
    data[i * 4 + 1] = 255 * (d[i]! * 0.5 + e[i]! * 0.3 + f[i]! * 0.2)
    data[i * 4 + 2] = 255 * (c[i]! * 0.5 + f[i]! * 0.5)
    data[i * 4 + 3] = 255
  }
  const t = new DataTexture(data, n, n, RGBAFormat, UnsignedByteType)
  t.wrapS = t.wrapT = RepeatWrapping
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  t.generateMipmaps = true
  t.anisotropy = 8
  t.needsUpdate = true
  return t
}

/** Block numerals the way field stencils cut them, on a 4 wide by 6 tall grid. */
const DIGITS: Record<string, [number, number][][]> = {
  0: [[[1.2, 0.5], [2.8, 0.5], [3.5, 1.2], [3.5, 4.8], [2.8, 5.5], [1.2, 5.5], [0.5, 4.8], [0.5, 1.2], [1.2, 0.5], [2, 0.5]]],
  1: [[[1.0, 1.45], [2.05, 0.5], [2.05, 5.5]], [[0.9, 5.5], [3.2, 5.5]]],
  2: [[[0.5, 1.6], [0.5, 1.2], [1.2, 0.5], [2.8, 0.5], [3.5, 1.2], [3.5, 2.4], [0.55, 5.2], [0.55, 5.5], [3.9, 5.5]]],
  3: [[[0.5, 1.5], [0.5, 1.2], [1.2, 0.5], [2.8, 0.5], [3.5, 1.2], [3.5, 2.3], [2.9, 2.95], [3.5, 3.6], [3.5, 4.8], [2.8, 5.5], [1.2, 5.5], [0.5, 4.8], [0.5, 4.5]], [[1.5, 2.95], [2.9, 2.95]]],
  4: [[[2.8, 6], [2.8, 0.7], [0.5, 3.6], [0.5, 4.2], [4, 4.2]]],
  5: [[[3.8, 0.5], [0.6, 0.5], [0.6, 2.75], [2.8, 2.5], [3.5, 3.2], [3.5, 4.8], [2.8, 5.5], [1.2, 5.5], [0.5, 4.8], [0.5, 4.5]]],
}

type Pen = OffscreenCanvasRenderingContext2D

function numeral(g: Pen, digit: string, cx: number, cy: number, upsideDown: boolean): void {
  g.save()
  g.translate(cx, cy)
  g.scale(upsideDown ? -FOOT : FOOT, upsideDown ? -FOOT : FOOT)
  g.translate(-2, -3)
  g.lineWidth = 0.95
  g.lineJoin = 'miter'
  for (const line of DIGITS[digit] ?? []) {
    g.beginPath()
    line.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
    g.stroke()
  }
  g.restore()
}

/**
 * Everything painted on a football field, drawn to scale. Red holds white paint and green holds the end-zone
 * colour, so the uniform can change without redrawing it.
 */
function paintField(show: Show, plan: Plan, border: number, maxSize: number): OffscreenCanvas {
  const { field } = show
  const wide = (plan.halfLength + border) * 2
  const deep = (plan.halfDepth + border) * 2
  const scale = Math.min(maxSize, 8192) / wide
  const canvas = new OffscreenCanvas(Math.round(wide * scale), Math.round(deep * scale))
  const g = canvas.getContext('2d', { alpha: false })!
  g.fillRect(0, 0, canvas.width, canvas.height)
  // From here on: metres, x right, y toward the audience.
  g.setTransform(scale, 0, 0, scale, canvas.width / 2, canvas.height / 2)
  const [goal, end, side] = [plan.halfWidth, plan.halfLength, plan.halfDepth]
  const white = '#ff0000'

  g.fillStyle = '#00ff00'
  for (const s of [-1, 1]) g.fillRect(s > 0 ? goal : -end, -side, plan.endZone, side * 2)

  g.fillStyle = white
  const strip = (x: number, y: number, w: number, h: number): void => g.fillRect(x - w / 2, y - h / 2, w, h)
  const edge = 0.9
  strip(0, -side - edge / 2, end * 2 + edge * 2, edge)
  strip(0, side + edge / 2, end * 2 + edge * 2, edge)
  strip(-end - edge / 2, 0, edge, side * 2 + edge * 2)
  strip(end + edge / 2, 0, edge, side * 2 + edge * 2)

  const line = 4 * 0.0254
  const lines = yardLines(field)
  for (const { x, yard } of lines) strip(x * STEP_METERS, 0, yard === 0 ? line * 2 : line, side * 2)
  if (Math.abs(lines.at(-1)!.x - field.width / 2) > 0.01) for (const s of [-1, 1]) strip(s * goal, 0, line * 2, side * 2)

  const rows = field.hashes.map((h) => side - h.y * STEP_METERS)
  for (const { x } of lines) for (const y of rows) if (Math.abs(x * STEP_METERS) < goal - 0.1) strip(x * STEP_METERS, y, 2 * FOOT, line)
  for (let k = -Math.floor(goal / YARD); k <= goal / YARD; k++) {
    if (k % 5 === 0) continue
    for (const y of rows) strip(k * YARD, y, line, 2 * FOOT)
    for (const s of [-1, 1]) strip(k * YARD, s * (side - 0.42), line, 2 * FOOT)
  }

  if (field.numbers) {
    g.strokeStyle = white
    const inset = 24 * FOOT
    for (const { x, yard } of lines) {
      if (yard <= 0 || yard % 10 || yard > 59) continue
      const at = x * STEP_METERS
      const [tens, ones] = String(yard)
      for (const back of [false, true]) {
        const y = back ? -side + inset : side - inset
        const dir = back ? -1 : 1
        numeral(g, tens!, at - dir * 2.9 * FOOT, y, back)
        numeral(g, ones!, at + dir * 2.9 * FOOT, y, back)
        if (x === 0) continue
        // The arrow points at the nearer goal line.
        const out = Math.sign(x)
        g.beginPath()
        g.moveTo(at + out * 7.4 * FOOT, y - dir * 1.6 * FOOT)
        g.lineTo(at + out * 5.6 * FOOT, y - dir * 2.3 * FOOT)
        g.lineTo(at + out * 5.6 * FOOT, y - dir * 0.9 * FOOT)
        g.fill()
      }
    }
  }

  const name = (show.ensemble || show.title).toUpperCase()
  if (plan.endZone > 3 && name) {
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    const size = plan.endZone * 0.62
    g.font = `800 ${size}px "Avenir Next Condensed", "Arial Narrow", "Arial", sans-serif`
    g.letterSpacing = `${size * 0.12}px`
    const fit = Math.min(1.25, (side * 2 * 0.88) / g.measureText(name).width)
    for (const s of [-1, 1]) {
      g.save()
      g.translate(s * (goal + plan.endZone / 2), 0)
      g.rotate((s * Math.PI) / 2)
      g.scale(fit, Math.min(1, fit * 1.35))
      g.fillText(name, size * 0.06, size * 0.05)
      g.restore()
    }
  }
  return canvas
}

const GROUND = /* glsl */ `
in vec3 vGround;
uniform sampler2D uMarks;
uniform sampler2D uGrain;
uniform vec4 uRect;
uniform vec4 uPlan;
uniform vec3 uOval;
uniform vec3 uJacketPaint;
uniform vec3 uTurf;
uniform vec3 uTurfLight;
uniform vec3 uRough;
uniform vec3 uTrackColor;
uniform vec3 uApron;
uniform vec3 uPaintWhite;
uniform vec4 uPools[6];
uniform float uDark;

// How much of a pixel e metres wide is covered by a painted line d metres away.
float cover(float d, float halfWidth, float e) {
  return clamp((halfWidth - abs(d)) / e + 0.5, 0.0, 1.0) * min(1.0, 2.0 * halfWidth / e + 0.15);
}

vec3 groundColor(vec2 p) {
  vec3 fine = texture2D(uGrain, p * 0.71).rgb;
  vec3 broad = texture2D(uGrain, p * 0.021 + 0.37).rgb;
  float fade = clamp(length(fwidth(p)) * 5.0, 0.0, 1.0);
  float blade = mix(fine.r, 0.5, fade);

  vec2 past = vec2(max(abs(p.x) - uOval.x, 0.0), p.y);
  float ring = length(past) - uOval.y;
  float px = fwidth(ring) + 1e-4;

  // Five-yard mowing, light and dark.
  float band = p.x / 4.572;
  float saw = abs(fract(band * 0.5) - 0.5) * 2.0 - 0.5;
  float light = clamp(saw / (fwidth(band) + 0.004) + 0.5, 0.0, 1.0);
  float inField = step(abs(p.x), uPlan.x + uPlan.w) * step(abs(p.y), uPlan.y);
  vec3 turf = mix(uTurf, uTurfLight, mix(0.35, light, inField));
  turf *= 0.80 + 0.26 * blade + 0.16 * (broad.g - 0.5) + 0.12 * (broad.b - 0.5);

  vec2 uv = p / (uRect.xy * 2.0) * vec2(1.0, -1.0) + 0.5;
  vec2 m = texture2D(uMarks, uv).rg;
  float texels = length(fwidth(uv) * uRect.zw);
  if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) {
    // Close up, paint sits on the blades and frays with them. Far away the texture's own averaging is right.
    float near = 1.0 - clamp(texels * 1.2, 0.0, 1.0);
    vec2 frayed = smoothstep(0.32, 0.68, m + (blade - 0.5) * 0.5);
    m = mix(m, frayed, near);
    turf = mix(turf, uJacketPaint * (0.78 + 0.3 * blade), m.g * 0.94);
    turf = mix(turf, uPaintWhite * (0.86 + 0.2 * blade), m.r * 0.95);
  }

  vec3 c = turf;
  float inTrack = clamp(ring / px + 0.5, 0.0, 1.0);
  if (inTrack > 0.0) {
    vec3 track = uTrackColor * (0.9 + 0.2 * blade + 0.1 * (broad.b - 0.5));
    float lane = mod(ring + 0.61, 1.22) - 0.61;
    float onTrack = step(ring, uOval.z + 0.05);
    track = mix(track, uPaintWhite * 0.8, cover(lane, 0.028, px) * onTrack * 0.7);
    c = mix(c, track, inTrack);
    float outside = clamp((ring - uOval.z) / px + 0.5, 0.0, 1.0);
    float apron = 1.0 - smoothstep(5.0, 6.0, ring - uOval.z);
    vec3 beyond = mix(uRough * (0.75 + 0.3 * blade + 0.5 * (broad.g - 0.5)), uApron * (0.92 + 0.12 * fine.b), apron);
    c = mix(c, beyond, outside);
  }

  if (uDark > 0.0) {
    float pool = 0.0;
    for (int i = 0; i < 6; i++) {
      vec2 d = (p - uPools[i].xy) / uPools[i].zw;
      pool += exp(-dot(d, d));
    }
    c *= mix(1.0, clamp(0.05 + 0.92 * (1.0 - exp(-pool * 1.25)), 0.0, 1.0), uDark);
  }
  return c;
}
`

export interface GroundMood { turf: string; turfLight: string; rough: string; track: string; apron: string; white: string; dark: number }

export class Ground {
  readonly mesh: Mesh<PlaneGeometry, MeshLambertMaterial>
  readonly grain = grainTexture()
  private uniforms = {
    uMarks: { value: null as Texture | null },
    uGrain: { value: this.grain },
    uRect: { value: new Vector4() },
    uPlan: { value: new Vector4() },
    uOval: { value: new Vector3() },
    uJacketPaint: { value: new Color() },
    uTurf: { value: new Color() },
    uTurfLight: { value: new Color() },
    uRough: { value: new Color() },
    uTrackColor: { value: new Color() },
    uApron: { value: new Color() },
    uPaintWhite: { value: new Color() },
    uPools: { value: Array.from({ length: 6 }, () => new Vector4(0, 0, 1, 1)) },
    uDark: { value: 0 },
  }

  constructor(show: Show, plan: Plan, oval: Oval, jacket: Color, maxTexture: number, anisotropy: number) {
    const material = new MeshLambertMaterial()
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms)
      shader.vertexShader = shader.vertexShader
        .replace('void main() {', 'out vec3 vGround;\nvoid main() {')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = (modelMatrix * vec4(position, 1.0)).xyz;')
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', `${GROUND}\nvoid main() {`)
        .replace('#include <map_fragment>', 'diffuseColor.rgb = groundColor(vGround.xz);')
    }
    const border = 1.6
    const canvas = paintField(show, plan, border, maxTexture)
    const marks = new CanvasTexture(canvas)
    marks.format = RGFormat
    marks.minFilter = LinearMipmapLinearFilter
    marks.anisotropy = anisotropy
    // The drawing is only needed until it is on the graphics card, and it is a big one.
    marks.onUpdate = () => {
      canvas.width = canvas.height = 1
      marks.onUpdate = null
    }
    const u = this.uniforms
    u.uMarks.value = marks
    u.uRect.value.set(plan.halfLength + border, plan.halfDepth + border, canvas.width, canvas.height)
    u.uPlan.value.set(plan.halfWidth, plan.halfDepth, 0, plan.endZone)
    u.uOval.value.set(oval.straight, oval.radius, oval.width)
    u.uJacketPaint.value.copy(jacket)
    const reach = new Vector2(oval.straight + oval.radius, oval.radius).addScalar(170)
    this.mesh = new Mesh(new PlaneGeometry(reach.x * 2, reach.y * 2).rotateX(-Math.PI / 2), material)
    this.mesh.receiveShadow = true
    this.mesh.renderOrder = 1
    // Six banks of light, aimed so their edges overlap at the hashes.
    const [w, d] = [plan.halfWidth, plan.halfDepth]
    ;[[-0.72, 0.42], [0, 0.5], [0.72, 0.42], [-0.72, -0.5], [0, -0.42], [0.72, -0.5]].forEach(([x, z], i) =>
      u.uPools.value[i]!.set(x! * w, z! * d, w * 0.66, d * 1.12))
  }

  setJacket(c: Color): void {
    this.uniforms.uJacketPaint.value.copy(c)
  }

  setMood(m: GroundMood): void {
    const u = this.uniforms
    u.uTurf.value.set(m.turf)
    u.uTurfLight.value.set(m.turfLight)
    u.uRough.value.set(m.rough)
    u.uTrackColor.value.set(m.track)
    u.uApron.value.set(m.apron)
    u.uPaintWhite.value.set(m.white)
    u.uDark.value = m.dark
  }

  dispose(): void {
    this.uniforms.uMarks.value?.dispose()
    this.grain.dispose()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
