import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, Texture, type BufferGeometry } from 'three'
import type { Media, PropDef, Show } from '@core/types'
import { STEP_METERS } from '@core/geometry'
import type { Compiled } from '@core/motion'
import { setIndexAt } from '@core/motion'
import { propAt } from '@app/chart/draw'
import { cloth } from './paint'

interface Piece { def: PropDef; group: Group; x: number; z: number; angle: number; shown: boolean }

/** The show's props, standing where the drill puts them. */
export class Scenery {
  readonly group = new Group()
  /** Settles when every picture has loaded. */
  ready: Promise<void> = Promise.resolve()
  private pieces: Piece[] = []
  private defs: readonly PropDef[] | null = null
  private pictures = new Map<Uint8Array, Texture>()

  constructor(private changed: () => void) {}

  set(show: Show, media: Media): void {
    const loading: Promise<void>[] = []
    if (show.props !== this.defs) {
      this.clear()
      this.defs = show.props
      this.pieces = show.props.map((def) => this.build(def))
    }
    for (const piece of this.pieces) {
      const item = piece.def.imageId ? media[piece.def.imageId] : undefined
      const face = piece.group.userData.face as Mesh<PlaneGeometry, MeshStandardMaterial> | undefined
      if (!face) continue
      face.visible = false
      if (!item) continue
      const use = (t: Texture): void => {
        face.material.map = t
        face.material.needsUpdate = true
        face.visible = true
        this.changed()
      }
      const known = this.pictures.get(item.data)
      if (known) use(known)
      else loading.push(this.load(item).then(use, () => {
        // A picture that cannot be read leaves the prop in its plain colour, which is what the chart shows too.
      }))
    }
    this.ready = Promise.all(loading).then(() => {})
  }

  private async load(item: Media[string]): Promise<Texture> {
    const bitmap = await createImageBitmap(new Blob([item.data as BlobPart], { type: item.type }), { imageOrientation: 'flipY' })
    const t = new Texture(bitmap)
    t.flipY = false
    t.colorSpace = SRGBColorSpace
    t.anisotropy = 8
    t.needsUpdate = true
    this.pictures.set(item.data, t)
    return t
  }

  private build(def: PropDef): Piece {
    const [w, h, d] = [def.width * STEP_METERS, Math.max(0.03, def.height * STEP_METERS), def.depth * STEP_METERS]
    const geometry: BufferGeometry = def.shape === 'ellipse' ? new CylinderGeometry(0.5, 0.5, 1, 48).scale(w, h, d) : new BoxGeometry(w, h, d)
    const body = new Mesh(geometry.translate(0, h / 2, 0), new MeshStandardMaterial({ color: cloth(def.color), roughness: 0.7 }))
    body.castShadow = body.receiveShadow = true
    const group = new Group()
    group.add(body)
    if (def.imageId) {
      const face = def.shape === 'ellipse'
        ? new Mesh(new CylinderGeometry(0.5, 0.5, 1, 48, 1, true, -Math.PI / 2, Math.PI).scale(w * 1.004, h, d * 1.004).translate(0, h / 2, 0), new MeshStandardMaterial({ roughness: 0.75 }))
        : new Mesh(new PlaneGeometry(w, h).translate(0, h / 2, d / 2 + 0.006), new MeshStandardMaterial({ roughness: 0.75 }))
      face.receiveShadow = true
      group.add(face)
      group.userData.face = face
    }
    this.group.add(group)
    return { def, group, x: 0, z: 0, angle: 0, shown: false }
  }

  update(show: Show, compiled: Compiled, count: number): void {
    const setIndex = setIndexAt(compiled.spans, count)
    for (const piece of this.pieces) {
      const at = propAt(show, compiled, piece.def.id, count, setIndex)
      piece.group.visible = piece.shown = !!at
      if (!at) continue
      piece.x = at.x * STEP_METERS
      piece.z = (show.field.depth / 2 - at.y) * STEP_METERS
      piece.angle = (-at.rotation * Math.PI) / 180
      piece.group.position.set(piece.x, 0, piece.z)
      piece.group.rotation.y = piece.angle
    }
  }

  /** Height of whatever can be stood on at this spot. People ramp up over the last half metre of the edge. */
  heightAt(x: number, z: number): number {
    let top = 0
    for (const { def, shown, ...p } of this.pieces) {
      if (!shown || !def.walkable) continue
      const [c, s] = [Math.cos(p.angle), Math.sin(p.angle)]
      const [dx, dz] = [x - p.x, z - p.z]
      const lx = Math.abs(dx * c - dz * s)
      const lz = Math.abs(dx * s + dz * c)
      const [hw, hd] = [(def.width / 2) * STEP_METERS, (def.depth / 2) * STEP_METERS]
      const inside = def.shape === 'ellipse' ? (1 - Math.hypot(lx / hw, lz / hd)) * Math.min(hw, hd) : Math.min(hw - lx, hd - lz)
      const t = Math.max(0, Math.min(1, inside / 0.5 + 1))
      top = Math.max(top, def.height * STEP_METERS * t * t * (3 - 2 * t))
    }
    return top
  }

  private clear(): void {
    for (const { group } of this.pieces) {
      this.group.remove(group)
      for (const child of group.children as Mesh<BufferGeometry, MeshStandardMaterial>[]) {
        child.geometry.dispose()
        child.material.dispose()
      }
    }
    this.pieces = []
  }

  dispose(): void {
    this.clear()
    for (const t of this.pictures.values()) {
      ;(t.image as ImageBitmap).close()
      t.dispose()
    }
    this.pictures.clear()
  }
}
