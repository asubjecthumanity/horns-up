import {
  Color, DataTexture, DoubleSide, FloatType, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshDepthMaterial,
  MeshStandardMaterial, NearestFilter, RGBAFormat, Vector2, type BufferGeometry, type Object3D, type WebGLProgramParametersWithUniforms,
} from 'three'
import type { Show } from '@core/types'
import type { Compiled } from '@core/motion'
import { fieldBounds } from '@core/field'
import { BODY, BONES, buildBody, type Hat, type Wear } from './figure'
import { CONDUCTOR, GEAR, type Gear } from './gear'
import { Sculptor } from './mesh'
import { FINISH, HAIR, PAINT, PAINTS, SKIN, paintsFor } from './paint'
import { Poser, RIG_WIDTH, type Person } from './pose'

interface Kit {
  near: Mesh<InstancedBufferGeometry, MeshStandardMaterial>
  far: Mesh<InstancedBufferGeometry, MeshStandardMaterial>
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
    float lift = loose * (0.085 * sin(a) + 0.11 * sin(b));
    float slope = 0.085 * 7.5 * cos(a) + 0.11 * 3.1 * cos(b);
    n = normalize(vec3(-slope * loose * 0.75, -(0.085 * 1.7 * cos(a) - 0.11 * 2.3 * cos(b)) * loose, 1.0)) * sign(n.z);
    p = vec3(p.x * (1.0 - 0.06 * p.x), p.y - 0.2 * p.x * p.x, lift);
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
      vec2 eye = (vec2(abs(p.x) - 0.031, p.y - 1.652)) / vec2(0.0125, 0.0072);
      c = mix(c, vec3(0.02, 0.016, 0.014), 1.0 - smoothstep(0.75, 1.1, length(eye)));
      vec2 brow = (vec2(abs(p.x) - 0.033, p.y - 1.674 + abs(abs(p.x) - 0.033) * 0.22)) / vec2(0.021, 0.0036);
      c = mix(c, vHair * 0.9, 0.75 * (1.0 - smoothstep(0.7, 1.15, length(brow))));
      vec2 mouth = (vec2(p.x, p.y - 1.578)) / vec2(0.021, 0.0042);
      c = mix(c, vSkin * vec3(0.55, 0.3, 0.28), 0.7 * (1.0 - smoothstep(0.6, 1.2, length(mouth))));
    }
    return c;
  }
  if (slot == ${PAINT.hair}) return vHair;
  if (slot == ${PAINT.jacket} || slot == ${PAINT.leadTop}) {
    vec3 trim = uPaint[slot == ${PAINT.jacket} ? ${PAINT.trim} : ${PAINT.leadTrim}];
    bool torso = abs(p.x) < 0.2 && p.y > 0.87 && !(abs(p.x) > 0.17 && p.y < 1.3);
    if (torso) {
      // A sash from the right shoulder to the left hip, piped in white, and a belt.
      float d = dot(vec2(p.x, p.y - 1.2), normalize(vec2(1.0, 0.72)));
      base = mix(base, uPaint[${PAINT.white}], band(d, 0.054));
      base = mix(base, trim, band(d, 0.043));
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
    base = mix(base, uPaint[${PAINT.silk}], smoothstep(-0.002, 0.002, wave - 0.075) * step(abs(p.x), 0.19));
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
  private shapes = new Map<string, { near: BufferGeometry; far: BufferGeometry }>()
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
        .replace('void main() {', 'out vec3 vRest;\nflat out float vSlot;\nflat out vec3 vSkin;\nflat out vec3 vHair;\nvoid main() {')
        .replace('#include <beginnormal_vertex>', `vec3 objectNormal = normal;
          vec3 posed = position;
          vRest = position;
          vSlot = aRig.w;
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
      const [near, far] = [true, false].map((fine) => {
        const s = new Sculptor(fine)
        buildBody(s, group.wear, group.hat)
        group.gear.build(s)
        return s.finish()
      }) as [BufferGeometry, BufferGeometry]
      shape = { near, far }
      this.shapes.set(key, shape)
    }
    const mesh = (from: BufferGeometry): Kit['near'] => {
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
    const kit: Kit = { near: mesh(shape.near), far: mesh(shape.far), members: group.list }
    // The simple shape throws the shadow for everybody, near ones included. They sit at the end of its list.
    let shown = 0
    kit.far.castShadow = true
    kit.far.onBeforeShadow = () => {
      shown = kit.far.geometry.instanceCount
      kit.far.geometry.instanceCount = kit.far.userData.all as number
    }
    kit.far.onAfterShadow = () => void (kit.far.geometry.instanceCount = shown)
    return kit
  }

  /** `near` decides who is close enough to need the detailed shape; `hidden` is the performer we are looking out of. */
  update(count: number, near: (index: number) => boolean, hidden: number): void {
    if (!this.rig) return
    this.rig.needsUpdate = true
    // Kept small so the ripple stays smooth deep into a long show.
    this.uniforms.uCount.value = count % 4096
    for (const kit of this.kits) {
      const close: number[] = []
      const away: number[] = []
      for (const i of kit.members) if (i !== hidden && !this.vacant.has(i)) (near(i) ? close : away).push(i)
      const fill = (mesh: Kit['near'], rows: number[], shown: number): void => {
        const attr = mesh.geometry.getAttribute('aRow') as InstancedBufferAttribute
        attr.array.set(rows)
        attr.needsUpdate = true
        mesh.geometry.instanceCount = shown
        mesh.visible = rows.length > 0
      }
      fill(kit.near, close, close.length)
      fill(kit.far, [...away, ...close], away.length)
      kit.far.userData.all = away.length + close.length
    }
  }

  isVacant(index: number): boolean {
    return this.vacant.has(index)
  }

  private clear(): void {
    for (const kit of this.kits) for (const m of [kit.near, kit.far]) {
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
    for (const s of this.shapes.values()) {
      s.near.dispose()
      s.far.dispose()
    }
    this.shapes.clear()
    this.material.dispose()
    this.depth.dispose()
  }
}
