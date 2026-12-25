import { BackSide, Color, Mesh, ShaderMaterial, SphereGeometry, Vector3, type Group, type Texture } from 'three'
import type { Uniform } from '@core/types'
import type { Plan } from './ground'

export type Mood = 'night' | 'afternoon'

/** The light a place gives off. The engine owns the lamps; the place says how to set them. */
export interface Light {
  /** Points from the field toward the light. Only the first one throws real shadows. */
  key: { from: Vector3; color: string; power: number; softness: number }
  fills: { from: Vector3; color: string; power: number }[]
  sky: { up: string; down: string; power: number }
  /** How strongly metal and cloth pick up their surroundings. */
  reflections: number
  exposure: number
  fog: { color: string; near: number; far: number } | null
  background: string
  /** Lamps on tall poles throw a faint fan of extra shadows. Each is a direction on the ground and a length. */
  fans: { x: number; z: number; length: number; dark: number }[]
  /** How dark the ground gets right under a pair of shoes. */
  contact: number
  silkGlow: number
}

export interface Podium { x: number; z: number; half: number; height: number }

/** Where the cameras stand, in metres. */
export interface Spots {
  box: Vector3
  frontRow: Vector3
  sideline: Vector3
  director: Vector3
}

export interface Venue {
  readonly group: Group
  readonly plan: Plan
  readonly podium: Podium | null
  readonly spots: Spots
  setMood: (mood: Mood) => Light
  /** Takes on new uniform colours. False when the place has to be built again to show them. */
  wear: (uniform: Uniform) => boolean
  dispose: () => void
}

export interface SkyLook {
  low: string
  mid: string
  high: string
  sun: Vector3 | null
  sunColor: string
  stars: number
  clouds: number
}

export class Sky {
  readonly mesh: Mesh<SphereGeometry, ShaderMaterial>

  constructor(grain: Texture) {
    this.mesh = new Mesh(
      new SphereGeometry(480, 32, 20),
      new ShaderMaterial({
        side: BackSide,
        depthWrite: false,
        uniforms: {
          uLow: { value: new Color() }, uMid: { value: new Color() }, uHigh: { value: new Color() },
          uSun: { value: new Vector3() }, uSunColor: { value: new Color() }, uSunny: { value: 0 }, uStars: { value: 0 }, uClouds: { value: 0 }, uGrain: { value: grain },
        },
        vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: /* glsl */ `
          varying vec3 vDir;
          uniform vec3 uLow; uniform vec3 uMid; uniform vec3 uHigh; uniform vec3 uSun; uniform vec3 uSunColor;
          uniform float uSunny; uniform float uStars; uniform float uClouds; uniform sampler2D uGrain;
          float hash(vec3 p) { return fract(sin(dot(p, vec3(12.99, 78.23, 37.72))) * 43758.55); }
          void main() {
            vec3 d = normalize(vDir);
            float h = max(d.y, 0.0);
            vec3 c = mix(uLow, uMid, smoothstep(0.0, 0.2, h));
            c = mix(c, uHigh, smoothstep(0.12, 0.75, h));
            if (uSunny > 0.0) {
              float s = max(dot(d, uSun), 0.0);
              c += uSunColor * (0.5 * pow(s, 6.0) + 1.2 * pow(s, 90.0));
              vec2 q = d.xz / (d.y + 0.16);
              float n = texture2D(uGrain, q * vec2(0.05, 0.11)).g * 0.62 + texture2D(uGrain, q * vec2(0.13, 0.31) + 0.4).g * 0.38;
              float wisp = smoothstep(0.5, 0.78, n) * smoothstep(0.02, 0.22, h);
              c = mix(c, mix(uLow, vec3(1.0), 0.55), wisp * uClouds);
            }
            if (uStars > 0.0) {
              vec3 cell = floor(d * 190.0);
              float on = step(0.9982, hash(cell));
              float r = length(fract(d * 190.0) - 0.5);
              c += on * smoothstep(0.45, 0.0, r) * hash(cell + 3.0) * uStars * smoothstep(0.1, 0.5, h);
            }
            gl_FragColor = vec4(c, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    )
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 2
  }

  set(look: SkyLook): void {
    const u = this.mesh.material.uniforms
    u.uLow!.value.set(look.low)
    u.uMid!.value.set(look.mid)
    u.uHigh!.value.set(look.high)
    if (look.sun) u.uSun!.value.copy(look.sun).normalize()
    u.uSunny!.value = look.sun ? 1 : 0
    u.uSunColor!.value.set(look.sunColor)
    u.uStars!.value = look.stars
    u.uClouds!.value = look.clouds
  }

  dispose(): void {
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
