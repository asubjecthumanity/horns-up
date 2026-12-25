import {
  Color, DataTexture, DoubleSide, FloatType, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshDepthMaterial,
  MeshStandardMaterial, NearestFilter, RGBAFormat, Vector2, type BufferGeometry, type Object3D, type WebGLProgramParametersWithUniforms,
} from 'three'
import type { Show } from '@core/types'
import type { Compiled } from '@core/motion'
import { fieldBounds } from '@core/field'
import { BODY, BONES, buildBody, type Hat, type Wear } from './figure'
import { CONDUCTOR, GEAR, type Gear } from './gear'
import { Sculptor, type Detail } from './mesh'
import { FINISH, HAIR, PAINT, PAINTS, SKIN, paintsFor } from './paint'
import { Poser, RIG_WIDTH, type Person } from './pose'

type Body = Mesh<InstancedBufferGeometry, MeshStandardMaterial>

interface Kit {
  bodies: Record<Detail, Body>
  members: number[]
}

const hash = (text: string): number => {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return (h >>> 0) / 4294967296
}

const RIG_VERTEX = /* glsl */ `
uniform highp sampler2D uRig;
uniform float uCount;
in vec4 aRig;
in float aRow;
void rigged(inout vec3 p, inout vec3 n) {
  int row = int(aRow + 0.5);
  if (int(aRig.w + 0.5) == ${PAINT.silk}) {
    // The silk ripples outward from the pole and sags toward its free corner.
    float t = uCount * 2.6 + aRow * 1.9;
    float a = p.x * 7.5 - t + p.y * 1.7;
    float b = p.x * 3.1 - t * 0.6 - p.y * 2.3;
    float loose = p.x * (0.35 + 0.65 * p.x);
    float lift = loose * (0.1 * sin(a) + 0.17 * sin(b));
    float slope = 0.1 * 7.5 * cos(a) + 0.17 * 3.1 * cos(b);
    n = normalize(vec3(-slope * loose, -(0.1 * 1.7 * cos(a) - 0.17 * 2.3 * cos(b)) * loose, 1.0)) * sign(n.z);
    p = vec3(p.x * (1.0 - 0.1 * p.x), p.y - 0.24 * p.x * p.x - 0.03 * loose * sin(a + 1.0), lift);
  }
  ivec2 A = ivec2(int(aRig.x + 0.5) * 3, row);
  ivec2 B = ivec2(int(aRig.y + 0.5) * 3, row);
  float w = aRig.z / 255.0;
  vec4 r0 = mix(texelFetch(uRig, A, 0), texelFetch(uRig, B, 0), w);
  vec4 r1 = mix(texelFetch(uRig, A + ivec2(1, 0), 0), texelFetch(uRig, B + ivec2(1, 0), 0), w);
  vec4 r2 = mix(texelFetch(uRig, A + ivec2(2, 0), 0), texelFetch(uRig, B + ivec2(2, 0), 0), w);
  vec4 q = vec4(p, 1.0);
  p = vec3(dot(r0, q), dot(r1, q), dot(r2, q));
  n = vec3(dot(r0.xyz, n), dot(r1.xyz, n), dot(r2.xyz, n));
}
`

/** The design on the cloth is worked out per pixel from where that pixel sits on the resting body, so it stays sharp up close. */
const CLOTH_FRAGMENT = /* glsl */ `
uniform vec3 uPaint[${PAINTS}];
uniform vec2 uFinish[${PAINTS}];
in vec3 vRest;
flat in float vSlot;
flat in float vBone;
flat in vec3 vSkin;
flat in vec3 vHair;
float band(float d, float half_) {
  float e = max(fwidth(d), 1e-4);
  return 1.0 - smoothstep(half_ - e, half_ + e, abs(d));
}
vec3 clothColor(int slot) {
  vec3 base = uPaint[slot];
  vec3 p = vRest;
  if (slot == ${PAINT.skin}) {
    vec3 c = vSkin;
    if (p.y > 1.56 && p.z > 0.05) {
      vec2 eye = (vec2(abs(p.x) - 0.031, p.y - 1.65)) / vec2(0.0095, 0.0088);
      c = mix(c, vec3(0.03, 0.022, 0.018), 0.92 * (1.0 - smoothstep(0.7, 1.1, length(eye))));
      float arch = p.y - 1.679 + (abs(p.x) - 0.026) * (abs(p.x) - 0.026) * 9.0;
      vec2 brow = vec2(abs(p.x) - 0.034, arch) / vec2(0.019, 0.003);
      c = mix(c, vHair, 0.5 * (1.0 - smoothstep(0.5, 1.2, length(brow))));
      vec2 mouth = vec2(p.x, p.y - 1.578 - p.x * p.x * 9.0) / vec2(0.022, 0.0034);
      c = mix(c, vSkin * vec3(0.62, 0.36, 0.34), 0.6 * (1.0 - smoothstep(0.5, 1.2, length(mouth))));
    }
    return c;
  }
  if (slot == ${PAINT.hair}) return vHair;
  if (slot == ${PAINT.jacket} || slot == ${PAINT.leadTop}) {
    vec3 trim = uPaint[slot == ${PAINT.jacket} ? ${PAINT.trim} : ${PAINT.leadTrim}];
    if (vBone < 0.5) {
      // On the torso only, not the sleeves: a sash from the right shoulder to the left hip, piped in white, and a belt.
      float d = dot(vec2(p.x, p.y - 1.2), normalize(vec2(1.0, 0.72)));
      base = mix(base, uPaint[${PAINT.white}], band(d, 0.046));
      base = mix(base, trim, band(d, 0.037));
      base = mix(base, trim, band(p.y - 0.9, 0.009));
      if (p.z > 0.0) {
        vec2 b = vec2(p.x - 0.07, mod(p.y - 0.96, 0.075) - 0.0375);
        base = mix(base, uPaint[${PAINT.brass}], (1.0 - smoothstep(0.007, 0.0095, length(b))) * step(1.24, p.y) * step(p.y, 1.44));
      }
    }
    return base;
  }
  if (slot == ${PAINT.trousers} || slot == ${PAINT.leadLegs}) {
    return mix(base, uPaint[${PAINT.trim}], band(p.z, 0.011) * step(${BODY.hipX.toFixed(3)}, abs(p.x)));
  }
  if (slot == ${PAINT.guardTop}) {
    float d = dot(vec2(p.x, p.y - 1.16), normalize(vec2(-0.8, 1.0)));
    float wave = d + 0.02 * sin(p.x * 22.0);
    base = mix(base, uPaint[${PAINT.silk}], smoothstep(-0.002, 0.002, wave - 0.075) * (1.0 - step(0.5, vBone)));
    return base;
  }
  if (slot == ${PAINT.silk} && p.x <= 1.0 && p.y <= 1.0 && p.z == 0.0) {
    float sweep = p.y - 0.5 - 0.34 * sin(p.x * 2.7 + 0.35);
    float edge = fwidth(sweep);
    vec3 dark = uPaint[${PAINT.guardTop}];
    base = mix(base, uPaint[${PAINT.white}], 1.0 - smoothstep(0.155 - edge, 0.155 + edge, abs(sweep)));
    base = mix(base, dark, 1.0 - smoothstep(0.115 - edge, 0.115 + edge, abs(sweep)));
    base = mix(base, dark, 1.0 - smoothstep(0.022, 0.028, p.x));
  }
  return base;
}
`

/** Everyone on the field: one mesh per kind of instrument, posed on the graphics card from a small texture. */
export class Troupe {
  poser: Poser | null = null
  private kits: Kit[] = []
  private shapes = new Map<string, Record<Detail, BufferGeometry>>()
  private rig: DataTexture | null = null
  private uniforms = {
    uRig: { value: null as DataTexture | null },
    uCount: { value: 0 },
    uPaint: { value: Array.from({ length: PAINTS }, () => new Color()) },
    uFinish: { value: FINISH.map(([r, m]) => new Vector2(r, m)) },
  }
  private material = new MeshStandardMaterial({ side: DoubleSide })
  private depth = new MeshDepthMaterial({ side: DoubleSide })
  private vacant = new Set<number>()

  constructor(private parent: Object3D) {
    this.material.onBeforeCompile = (shader) => {
      this.patchVertex(shader)
      shader.vertexShader = shader.vertexShader
        .replace('void main() {', 'out vec3 vRest;\nflat out float vSlot;\nflat out float vBone;\nflat out vec3 vSkin;\nflat out vec3 vHair;\nvoid main() {')
        .replace('#include <beginnormal_vertex>', `vec3 objectNormal = normal;
          vec3 posed = position;
          vRest = position;
          vSlot = aRig.w;
          vBone = aRig.x;
          int who = int(aRow + 0.5);
          vSkin = texelFetch(uRig, ivec2(${BONES * 3}, who), 0).rgb;
          vHair = texelFetch(uRig, ivec2(${BONES * 3 + 1}, who), 0).rgb;
          rigged(posed, objectNormal);`)
        .replace('#include <begin_vertex>', 'vec3 transformed = posed;')
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', `${CLOTH_FRAGMENT}\nvoid main() {`)
        .replace('#include <map_fragment>', 'int slot = int(vSlot + 0.5);\ndiffuseColor.rgb = clothColor(slot);')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = uFinish[slot].x;')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = uFinish[slot].y;')
        .replace('#include <emissivemap_fragment>', `
          // Silk lets some of the light behind it through; plumes and gloves glow a little for the same reason.
          if (slot == ${PAINT.silk}) totalEmissiveRadiance += diffuseColor.rgb * uGlow;`)
        .replace('uniform float opacity;', 'uniform float opacity;\nuniform float uGlow;')
      shader.uniforms.uGlow = this.glow
    }
    this.depth.onBeforeCompile = (shader) => {
      this.patchVertex(shader)
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = position;\nvec3 unused = normal;\nrigged(transformed, unused);')
    }
  }

  /** Light coming through the silks from behind; the mood sets it. */
  readonly glow = { value: 0.1 }

  private patchVertex(shader: WebGLProgramParametersWithUniforms): void {
    Object.assign(shader.uniforms, this.uniforms)
    shader.vertexShader = shader.vertexShader.replace('void main() {', `${RIG_VERTEX}\nvoid main() {`)
  }

  setUniform(show: Show): void {
    paintsFor(show.uniform).forEach((c, i) => this.uniforms.uPaint.value[i]!.copy(c))
  }

  setPeople(show: Show, compiled: Compiled, onPodium: (index: number) => boolean): void {
    this.clear()
    const sections = new Map(show.sections.map((s) => [s.id, s]))
    const members = new Map<string, { gear: Gear; wear: Wear; hat: Hat; list: number[] }>()
    this.vacant.clear()
    const people = show.performers.map((p, i): Person => {
      const section = sections.get(p.sectionId)
      const lead = section?.family === 'lead'
      const conducts = lead && (section.equipment === 'none' || onPodium(i))
      const kind = conducts ? 'conductor' : (section?.equipment ?? 'none')
      const gear = conducts ? CONDUCTOR : GEAR[section?.equipment ?? 'none']
      const wear: Wear = lead ? 'lead' : section?.family === 'guard' ? 'guard' : 'band'
      const hat: Hat = wear === 'guard' ? 'none' : (gear.hat ?? show.uniform.hatStyle)
      if (p.vacant) this.vacant.add(i)
      const key = `${kind}|${wear}|${hat}`
      const group = members.get(key)
      if (group) group.list.push(i)
      else members.set(key, { gear, wear, hat, list: [i] })
      const [a, b, c, d] = [hash(p.id), hash(`${p.id}s`), hash(`${p.id}h`), hash(`${p.id}t`)]
      const skin = SKIN[Math.floor(b * SKIN.length)]!
      return { gear, scale: 0.955 + a * 0.085, skin, hair: HAIR[Math.floor(c * HAIR.length)]!, turn: (d - 0.5) * 0.05 }
    })
    this.poser = new Poser(compiled, people, fieldBounds(show.field).maxY)
    this.rig = new DataTexture(this.poser.data, RIG_WIDTH, Math.max(1, people.length), RGBAFormat, FloatType)
    this.rig.minFilter = this.rig.magFilter = NearestFilter
    this.uniforms.uRig.value = this.rig
    for (const [key, group] of members) this.kits.push(this.makeKit(key, group))
  }

  private makeKit(key: string, group: { gear: Gear; wear: Wear; hat: Hat; list: number[] }): Kit {
    let shape = this.shapes.get(key)
    if (!shape) {
      const make = (detail: Detail): BufferGeometry => {
        const s = new Sculptor(detail)
        buildBody(s, group.wear, group.hat)
        group.gear.build(s)
        return s.finish()
      }
      shape = { near: make('near'), mid: make('mid'), far: make('far') }
      this.shapes.set(key, shape)
    }
    const mesh = (from: BufferGeometry): Body => {
      const g = new InstancedBufferGeometry()
      for (const name of ['position', 'normal', 'aRig']) g.setAttribute(name, from.getAttribute(name))
      g.setIndex(from.getIndex())
      g.setAttribute('aRow', new InstancedBufferAttribute(new Float32Array(group.list.length), 1))
      g.instanceCount = 0
      const m = new Mesh(g, this.material)
      // Bodies are placed on the graphics card, so the mesh's own bounds mean nothing.
      m.frustumCulled = false
      m.receiveShadow = true
      m.customDepthMaterial = this.depth
      this.parent.add(m)
      return m
    }
    const bodies = { near: mesh(shape.near), mid: mesh(shape.mid), far: mesh(shape.far) }
    // The simplest shape throws the shadow for everybody. Whoever is drawn in more detail sits at the end of its list.
    const { far } = bodies
    let shown = 0
    far.castShadow = true
    far.onBeforeShadow = () => {
      shown = far.geometry.instanceCount
      far.geometry.instanceCount = far.userData.all as number
    }
    far.onAfterShadow = () => void (far.geometry.instanceCount = shown)
    return { bodies, members: group.list }
  }

  /** `detail` says how closely each performer is being seen; `hidden` is the one we are looking out of. */
  update(count: number, detail: (index: number) => Detail, hidden: number): void {
    if (!this.rig) return
    this.rig.needsUpdate = true
    // Kept small so the ripple stays smooth deep into a long show.
    this.uniforms.uCount.value = count % 4096
    for (const { bodies, members } of this.kits) {
      const rows: Record<Detail, number[]> = { near: [], mid: [], far: [] }
      for (const i of members) if (i !== hidden && !this.vacant.has(i)) rows[detail(i)].push(i)
      const fill = (body: Body, list: number[], shown: number): void => {
        const attr = body.geometry.getAttribute('aRow') as InstancedBufferAttribute
        attr.array.set(list)
        attr.needsUpdate = true
        body.geometry.instanceCount = shown
        body.visible = list.length > 0
      }
      fill(bodies.near, rows.near, rows.near.length)
      fill(bodies.mid, rows.mid, rows.mid.length)
      const all = [...rows.far, ...rows.mid, ...rows.near]
      fill(bodies.far, all, rows.far.length)
      bodies.far.userData.all = all.length
    }
  }

  isVacant(index: number): boolean {
    return this.vacant.has(index)
  }

  private clear(): void {
    for (const { bodies } of this.kits) for (const m of Object.values(bodies)) {
      this.parent.remove(m)
      m.geometry.dispose()
    }
    this.kits = []
    this.rig?.dispose()
    this.rig = null
    this.poser = null
  }

  dispose(): void {
    this.clear()
    for (const shape of this.shapes.values()) for (const g of Object.values(shape)) g.dispose()
    this.shapes.clear()
    this.material.dispose()
    this.depth.dispose()
  }
}
