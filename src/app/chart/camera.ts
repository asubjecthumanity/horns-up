import type { FieldSpec, Pt } from '@core/types'

/** What part of the field the chart shows. Lives outside React: it changes on every wheel tick. */
export class ChartCamera {
  /** Field point at the centre of the view, in steps. */
  cx = 0
  cy = 42
  /** Pixels per step. */
  scale = 7
  width = 800
  height = 500
  /** Bumped on every change, so cached drawings know when to refresh. */
  version = 0
  private field: FieldSpec | null = null
  private fitted = true
  private listeners = new Set<() => void>()

  onChange(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  private changed(): void {
    this.version++
    this.listeners.forEach((f) => f())
  }

  toScreen(p: Pt): Pt {
    return { x: this.width / 2 + (p.x - this.cx) * this.scale, y: this.height / 2 - (p.y - this.cy) * this.scale }
  }
  toField(sx: number, sy: number): Pt {
    return { x: this.cx + (sx - this.width / 2) / this.scale, y: this.cy - (sy - this.height / 2) / this.scale }
  }

  resize(width: number, height: number): void {
    if (width === this.width && height === this.height) return
    this.width = width
    this.height = height
    if (this.fitted) this.fit()
    else this.changed()
  }
  setField(field: FieldSpec): void {
    if (this.field === field) return
    const first = !this.field || this.field.preset !== field.preset
    this.field = field
    if (first || this.fitted) this.fit()
  }

  private get minScale(): number {
    const f = this.field
    return f ? Math.min(this.width / (f.width + 60), this.height / (f.depth + 60)) : 1
  }

  fit(): void {
    const f = this.field
    if (!f) return
    this.scale = Math.max(1, Math.min(this.width / (f.width + 8), this.height / (f.depth + 14)))
    this.cx = 0
    this.cy = f.depth / 2 - 1
    this.fitted = true
    this.changed()
  }
  /** Brings a group of points comfortably into view. */
  frame(points: Pt[]): void {
    if (!points.length) return
    const xs = points.map((p) => p.x)
    const ys = points.map((p) => p.y)
    const w = Math.max(16, Math.max(...xs) - Math.min(...xs) + 10)
    const h = Math.max(12, Math.max(...ys) - Math.min(...ys) + 10)
    this.scale = Math.max(this.minScale, Math.min(28, this.width / w, this.height / h))
    this.cx = (Math.max(...xs) + Math.min(...xs)) / 2
    this.cy = (Math.max(...ys) + Math.min(...ys)) / 2
    this.fitted = false
    this.changed()
  }
  panBy(dx: number, dy: number): void {
    this.cx -= dx / this.scale
    this.cy += dy / this.scale
    this.keepInReach()
    this.fitted = false
    this.changed()
  }
  /** Zooms about a screen point (default: the middle) so whatever is under the pointer stays there. */
  zoomBy(factor: number, sx = this.width / 2, sy = this.height / 2): void {
    const before = this.toField(sx, sy)
    this.scale = Math.max(this.minScale, Math.min(90, this.scale * factor))
    const after = this.toField(sx, sy)
    this.cx += before.x - after.x
    this.cy += before.y - after.y
    this.keepInReach()
    this.fitted = false
    this.changed()
  }
  private keepInReach(): void {
    const f = this.field
    if (!f) return
    const x = f.width / 2 + f.endZone + 8
    this.cx = Math.max(-x, Math.min(x, this.cx))
    this.cy = Math.max(-16, Math.min(f.depth + 16, this.cy))
  }
}

export const chartCamera = new ChartCamera()
