import { Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, ShaderMaterial } from 'three'

const KIND = { shoe: 0, fan: 1, dot: 2, ring: 3 }

/**
 * Everything that lies flat on the ground under people: the dark patch under their shoes, the faint fan of shadows
 * stadium lights throw, section dots and selection rings. One draw call, painted in that order.
 */
export class Marks {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>
  private n = 0
  private spot = new InstancedBufferAttribute(new Float32Array(0), 4)
  private shape = new InstancedBufferAttribute(new Float32Array(0), 4)
  private tint = new InstancedBufferAttribute(new Float32Array(0), 4)

  constructor() {
    const g = new InstancedBufferGeometry()
    const plane = new PlaneGeometry(2, 2).rotateX(-Math.PI / 2)
    g.setAttribute('position', plane.getAttribute('position'))
    g.setIndex(plane.getIndex())
    this.mesh = new Mesh(g, new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      vertexShader: /* glsl */ `
        in vec4 aSpot; in vec4 aShape; in vec4 aTint;
        out vec2 vAt; flat out vec4 vTint; flat out float vKind; flat out float vSize;
        void main() {
          vAt = position.xz;
          vTint = aTint;
          vKind = aShape.w;
          vSize = aShape.x;
          // aShape: half length, half width, angle.
          vec2 p = position.xz * vec2(aShape.y, aShape.x);
          float c = cos(aShape.z), s = sin(aShape.z);
          gl_Position = projectionMatrix * viewMatrix * vec4(aSpot.x + p.x * c + p.y * s, aSpot.y + 0.012, aSpot.z - p.x * s + p.y * c, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        in vec2 vAt; flat in vec4 vTint; flat in float vKind; flat in float vSize;
        void main() {
          float a;
          if (vKind < 0.5) {
            a = exp(-dot(vAt, vAt) * 3.6) - 0.027;
          } else if (vKind < 1.5) {
            // Sharp at the feet, soft and wide by the head.
            float t = vAt.y * 0.5 + 0.5;
            float w = mix(0.34, 0.8, t);
            a = smoothstep(w, w * 0.15, abs(vAt.x)) * smoothstep(0.0, 0.05, t) * (1.0 - smoothstep(0.55, 1.0, t)) * mix(1.0, 0.6, t);
          } else {
            float r = length(vAt);
            float e = max(fwidth(r), 0.002);
            if (vKind < 2.5) a = 1.0 - smoothstep(1.0 - e * 1.5, 1.0, r);
            else {
              float wide = max(0.1, e * 1.1);
              a = smoothstep(0.82 - wide - e, 0.82 - wide, r) * (1.0 - smoothstep(0.82 + wide * 0.4, 0.82 + wide * 0.4 + e, r));
              a = max(a, 0.22 * (1.0 - smoothstep(0.0, 0.8, r)));
            }
          }
          if (a <= 0.004) discard;
          gl_FragColor = vec4(vTint.rgb, vTint.a * a);
          #include <colorspace_fragment>
        }`,
    }))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 4
  }

  /** Room for `size` marks; call before adding them all again. */
  begin(size: number): void {
    this.n = 0
    if (this.spot.count >= size) return
    const make = (): InstancedBufferAttribute => new InstancedBufferAttribute(new Float32Array(size * 4), 4).setUsage(DynamicDrawUsage)
    // Dropping the old geometry's buffers is what frees them; attributes have no dispose of their own.
    this.mesh.geometry.dispose()
    this.mesh.geometry.setAttribute('aSpot', (this.spot = make()))
    this.mesh.geometry.setAttribute('aShape', (this.shape = make()))
    this.mesh.geometry.setAttribute('aTint', (this.tint = make()))
  }

  private add(x: number, y: number, z: number, long: number, wide: number, angle: number, kind: number, c: Color, alpha: number): void {
    this.spot.setXYZW(this.n, x, y, z, 0)
    this.shape.setXYZW(this.n, long, wide, angle, kind)
    this.tint.setXYZW(this.n++, c.r, c.g, c.b, alpha)
  }

  shoes(x: number, y: number, z: number, dark: number): void {
    this.add(x, y, z, 0.62, 0.62, 0, KIND.shoe, BLACK, dark)
  }

  fan(x: number, y: number, z: number, dx: number, dz: number, length: number, dark: number): void {
    const half = length / 2
    this.add(x + dx * (half - 0.08), y, z + dz * (half - 0.08), half, 0.42, Math.atan2(dx, dz), KIND.fan, BLACK, dark)
  }

  dot(x: number, y: number, z: number, color: Color, size: number): void {
    this.add(x, y, z, size, size, 0, KIND.dot, color, 0.92)
  }

  ring(x: number, y: number, z: number, color: Color, size: number): void {
    this.add(x, y, z, size, size, 0, KIND.ring, color, 1)
  }

  end(): void {
    for (const a of [this.spot, this.shape, this.tint]) a.needsUpdate = true
    this.mesh.geometry.instanceCount = this.n
    this.mesh.visible = this.n > 0
  }

  dispose(): void {
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
const BLACK = new Color(0, 0, 0)
