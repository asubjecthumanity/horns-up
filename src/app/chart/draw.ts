/** Paints the chart. Nothing here changes state; it is handed everything it needs. */
import type { DotSymbol, FieldSpec, Form, InkStroke, Pt, Show } from '@core/types'
import { yardLines } from '@core/field'
import { formOutline, formSpots } from '@core/forms'
import type { Compiled, Travel } from '@core/motion'
import type { ChartCamera } from './camera'
import { onGround, type ChartTheme } from './theme'

type Ctx = CanvasRenderingContext2D

// ───────────────────────── Field

export function drawField(ctx: Ctx, cam: ChartCamera, field: FieldSpec, t: ChartTheme, grid: boolean): void {
  const { width: w, height: h, scale } = cam
  ctx.fillStyle = t.out
  ctx.fillRect(0, 0, w, h)
  const half = field.width / 2
  const outer = half + field.endZone
  const a = cam.toScreen({ x: -outer, y: field.depth })
  const b = cam.toScreen({ x: outer, y: 0 })
  ctx.fillStyle = t.chart
  ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y)

  const line = (x0: number, y0: number, x1: number, y1: number): void => {
    // Whole pixels keep hairlines crisp.
    const p = cam.toScreen({ x: x0, y: y0 })
    const q = cam.toScreen({ x: x1, y: y1 })
    const vertical = Math.abs(p.x - q.x) < 0.01
    ctx.moveTo(vertical ? Math.round(p.x) + 0.5 : p.x, vertical ? p.y : Math.round(p.y) + 0.5)
    ctx.lineTo(vertical ? Math.round(q.x) + 0.5 : q.x, vertical ? q.y : Math.round(q.y) + 0.5)
  }
  const stroke = (color: string, width: number, draw: () => void): void => {
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.beginPath()
    draw()
    ctx.stroke()
  }

  if (grid) {
    if (scale >= 9)
      stroke(t.grid, 1, () => {
        for (let x = -half; x <= half + 0.01; x += 1) line(x, 0, x, field.depth)
        for (let y = 0; y <= field.depth + 0.01; y += 1) line(-half, y, half, y)
      })
    if (scale >= 3.2)
      stroke(scale >= 9 ? t.grid4 : t.grid, 1, () => {
        for (let x = -half; x <= half + 0.01; x += 4) line(x, 0, x, field.depth)
        for (let y = 0; y <= field.depth + 0.01; y += 4) line(-half, y, half, y)
      })
  }

  const lines = yardLines(field)
  if (field.numbers) drawNumbers(ctx, cam, field, t, lines)

  stroke(t.line, 1, () => {
    for (const l of lines) line(l.x, 0, l.x, field.depth)
  })
  if (field.kind === 'floor') stroke(t.lineStrong, 1, () => line(0, 0, 0, field.depth))

  // Hash marks: short ticks across every yard line, joined by a faint row so the eye can run along it.
  stroke(t.line, 1, () => {
    ctx.setLineDash([Math.max(2, scale * 0.4), Math.max(3, scale * 0.6)])
    for (const hash of field.hashes) line(-half, hash.y, half, hash.y)
  })
  ctx.setLineDash([])
  stroke(t.lineStrong, 2, () => {
    for (const hash of field.hashes) for (const l of lines) line(l.x - 0.6, hash.y, l.x + 0.6, hash.y)
  })

  stroke(t.lineStrong, 2, () => {
    line(-outer, 0, outer, 0)
    line(-outer, field.depth, outer, field.depth)
    line(-outer, 0, -outer, field.depth)
    line(outer, 0, outer, field.depth)
    if (field.endZone) {
      line(-half, 0, -half, field.depth)
      line(half, 0, half, field.depth)
    }
  })

  // Sides, seen from the stands
  ctx.fillStyle = t.ink2
  ctx.font = `560 12px ${t.font}`
  ctx.textBaseline = 'top'
  const y = cam.toScreen({ x: 0, y: 0 }).y + 8
  if (y < h - 12) {
    ctx.textAlign = 'left'
    ctx.fillText('Side 1', Math.max(10, cam.toScreen({ x: -half, y: 0 }).x), y)
    ctx.textAlign = 'right'
    ctx.fillText('Side 2', Math.min(w - 10, cam.toScreen({ x: half, y: 0 }).x), y)
  }
}

function drawNumbers(ctx: Ctx, cam: ChartCamera, field: FieldSpec, t: ChartTheme, lines: { x: number; yard: number }[]): void {
  // Two yards tall, tops nine yards in: where they are painted on a real field.
  const size = 3.2 * cam.scale * 1.36
  if (size < 9) return
  ctx.fillStyle = t.number
  ctx.font = `760 ${size}px ${t.font}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  for (const { x, yard } of lines) {
    if (yard <= 0 || yard % 10) continue
    for (const back of [false, true]) {
      const p = cam.toScreen({ x, y: back ? field.depth - 12.8 : 12.8 })
      if (p.x < -60 || p.x > cam.width + 60) continue
      ctx.save()
      ctx.translate(p.x, p.y)
      if (back) ctx.rotate(Math.PI)
      const s = String(yard)
      const gap = cam.scale * 0.35
      ctx.textAlign = 'right'
      ctx.fillText(s[0]!, -gap, 0)
      ctx.textAlign = 'left'
      ctx.fillText(s.slice(1), gap, 0)
      ctx.restore()
    }
  }
}

// ───────────────────────── Dots

/** Traces a section's symbol around (x, y). r is the half-size of a circle with the same visual weight. */
export function symbolPath(ctx: Ctx, symbol: DotSymbol, x: number, y: number, r: number): void {
  const poly = (n: number, turn: number, k = 1): void => {
    for (let i = 0; i < n; i++) {
      const a = turn + (i * 2 * Math.PI) / n
      const px = x + Math.cos(a) * r * k
      const py = y + Math.sin(a) * r * k
      if (i) ctx.lineTo(px, py)
      else ctx.moveTo(px, py)
    }
    ctx.closePath()
  }
  ctx.beginPath()
  switch (symbol) {
    case 'circle':
    case 'ring':
      ctx.arc(x, y, r, 0, Math.PI * 2)
      break
    case 'square':
      ctx.rect(x - r * 0.88, y - r * 0.88, r * 1.76, r * 1.76)
      break
    case 'diamond':
      poly(4, 0, 1.22)
      break
    case 'triangle':
      poly(3, -Math.PI / 2, 1.3)
      break
    case 'triangleDown':
      poly(3, Math.PI / 2, 1.3)
      break
    case 'pentagon':
      poly(5, -Math.PI / 2, 1.12)
      break
    case 'hex':
      poly(6, 0, 1.1)
      break
    case 'star':
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5
        const k = i % 2 ? 0.6 : 1.36
        const px = x + Math.cos(a) * r * k
        const py = y + Math.sin(a) * r * k
        if (i) ctx.lineTo(px, py)
        else ctx.moveTo(px, py)
      }
      ctx.closePath()
      break
    case 'plus':
    case 'cross': {
      const a = r * 1.2
      const b = r * 0.46
      const pts: [number, number][] = [[-b, -a], [b, -a], [b, -b], [a, -b], [a, b], [b, b], [b, a], [-b, a], [-b, b], [-a, b], [-a, -b], [-b, -b]]
      const c = symbol === 'cross' ? Math.SQRT1_2 : 1
      const s = symbol === 'cross' ? Math.SQRT1_2 : 0
      pts.forEach(([px, py], i) => {
        const qx = x + px * c - py * s
        const qy = y + px * s + py * c
        if (i) ctx.lineTo(qx, qy)
        else ctx.moveTo(qx, qy)
      })
      ctx.closePath()
      break
    }
    case 'flag':
      ctx.moveTo(x - r * 0.85, y - r * 1.25)
      ctx.lineTo(x + r * 1.25, y - r * 0.35)
      ctx.lineTo(x - r * 0.45, y + r * 0.45)
      ctx.lineTo(x - r * 0.45, y + r * 1.3)
      ctx.lineTo(x - r * 0.85, y + r * 1.3)
      ctx.closePath()
      break
  }
}

export interface DotStyle {
  color: string
  symbol: DotSymbol
  label: string
  name?: string
  vacant: boolean
}

export const dotRadius = (scale: number): number => Math.max(4.6, Math.min(12, scale * 0.56))

export interface DotLayer {
  frame: Float64Array
  styles: DotStyle[]
  selected: ReadonlySet<number>
  /** Performer index → worst problem level in this set. */
  flagged: ReadonlyMap<number, 'stop' | 'look'>
  hover: number
  labels: boolean
  names: boolean
  facings: boolean
}

export function drawDots(ctx: Ctx, cam: ChartCamera, layer: DotLayer, t: ChartTheme): void {
  const { frame, styles, selected, flagged } = layer
  const r = dotRadius(cam.scale)
  const n = styles.length
  const pos = new Float64Array(n * 2)
  for (let i = 0; i < n; i++) {
    pos[i * 2] = cam.width / 2 + (frame[i * 3]! - cam.cx) * cam.scale
    pos[i * 2 + 1] = cam.height / 2 - (frame[i * 3 + 1]! - cam.cy) * cam.scale
  }

  // Flags sit under everything so they never hide who it is. The dark edge keeps yellow visible on white.
  for (const [i, level] of flagged) {
    ctx.beginPath()
    ctx.arc(pos[i * 2]!, pos[i * 2 + 1]!, r + 3, 0, Math.PI * 2)
    ctx.strokeStyle = level === 'stop' ? t.stop : t.ink2
    ctx.lineWidth = level === 'stop' ? 4.5 : 4
    ctx.stroke()
    ctx.strokeStyle = t.flag
    ctx.lineWidth = level === 'stop' ? 2 : 2.75
    ctx.stroke()
  }

  for (let i = 0; i < n; i++) {
    const s = styles[i]!
    const x = pos[i * 2]!
    const y = pos[i * 2 + 1]!
    if (x < -30 || y < -30 || x > cam.width + 30 || y > cam.height + 30) continue
    const color = onGround(s.color, t.dark)
    const on = selected.has(i)
    if (on || layer.hover === i) {
      ctx.beginPath()
      ctx.arc(x, y, r + 4.5, 0, Math.PI * 2)
      ctx.fillStyle = t.chart
      if (!flagged.has(i)) ctx.fill()
      ctx.strokeStyle = t.select
      ctx.lineWidth = on ? 2.25 : 1.25
      ctx.stroke()
    }
    if (layer.facings) {
      const f = frame[i * 3 + 2]!
      // Facing front is the default and would only add noise.
      if (Math.abs(f) > 1 && Math.abs(f - 360) > 1) {
        const a = ((90 - f) * Math.PI) / 180
        ctx.beginPath()
        ctx.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r)
        ctx.lineTo(x + Math.cos(a) * (r + 5), y + Math.sin(a) * (r + 5))
        ctx.strokeStyle = color
        ctx.lineWidth = 2.5
        ctx.stroke()
      }
    }
    symbolPath(ctx, s.symbol, x, y, r)
    if (s.vacant) {
      ctx.setLineDash([3, 2])
      ctx.strokeStyle = color
      ctx.lineWidth = 1.5
      ctx.stroke()
      ctx.setLineDash([])
    } else if (s.symbol === 'ring') {
      ctx.fillStyle = t.chart
      ctx.fill()
      ctx.strokeStyle = color
      ctx.lineWidth = Math.max(2, r * 0.42)
      ctx.stroke()
    } else {
      ctx.fillStyle = color
      ctx.fill()
      ctx.strokeStyle = t.chart
      ctx.lineWidth = 1
      ctx.stroke()
    }
  }

  // Labels go above, or below when that is taken, or wait for more zoom. Chosen people get first pick.
  const size = Math.max(10, Math.min(14, cam.scale * 1.25))
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.lineJoin = 'round'
  const taken = new Map<number, [number, number, number, number][]>()
  const cellOf = (cx: number, cy: number): number => cx * 4096 + cy
  const place = (x0: number, y0: number, x1: number, y1: number): boolean => {
    const cells: number[] = []
    for (let cx = Math.floor(x0 / 48); cx <= Math.floor(x1 / 48); cx++)
      for (let cy = Math.floor(y0 / 48); cy <= Math.floor(y1 / 48); cy++) {
        const key = cellOf(cx, cy)
        for (const q of taken.get(key) ?? []) if (x0 < q[2] && x1 > q[0] && y0 < q[3] && y1 > q[1]) return false
        cells.push(key)
      }
    for (const key of cells) {
      const list = taken.get(key)
      if (list) list.push([x0, y0, x1, y1])
      else taken.set(key, [[x0, y0, x1, y1]])
    }
    return true
  }
  const order: number[] = []
  if (layer.hover >= 0) order.push(layer.hover)
  for (const i of selected) if (i !== layer.hover) order.push(i)
  if (layer.labels) for (let i = 0; i < n; i++) if (!selected.has(i) && i !== layer.hover) order.push(i)
  for (const i of order) {
    const strong = selected.has(i) || layer.hover === i
    const x = pos[i * 2]!
    const y = pos[i * 2 + 1]!
    if (x < -30 || y < -30 || x > cam.width + 30 || y > cam.height + 30) continue
    const s = styles[i]!
    const text = layer.names && s.name ? s.name : s.label
    ctx.font = `${strong ? 700 : 560} ${size}px ${t.font}`
    const w = ctx.measureText(text).width / 2 + 0.5
    const gap = r + (strong || flagged.has(i) ? 6.5 : 3)
    let ly = y - gap
    if (!place(x - w, ly - size * 0.72, x + w, ly)) {
      ly = y + gap + size * 0.72
      if (!place(x - w, ly - size * 0.72, x + w, ly) && layer.hover !== i) continue
    }
    ctx.strokeStyle = t.chart
    ctx.lineWidth = 3
    ctx.strokeText(text, x, ly)
    ctx.fillStyle = strong ? t.ink : t.ink2
    ctx.fillText(text, x, ly)
  }
}

/** Where people were, or will be: small and pale, same shapes. */
export function drawGhosts(ctx: Ctx, cam: ChartCamera, points: (Pt | undefined)[], styles: DotStyle[], t: ChartTheme): void {
  const r = dotRadius(cam.scale) * 0.72
  ctx.globalAlpha = 0.42
  points.forEach((p, i) => {
    if (!p) return
    const q = cam.toScreen(p)
    symbolPath(ctx, styles[i]!.symbol, q.x, q.y, r)
    ctx.strokeStyle = onGround(styles[i]!.color, t.dark)
    ctx.lineWidth = 1.4
    ctx.stroke()
  })
  ctx.globalAlpha = 1
}

// ───────────────────────── Paths

/** Step size as a colour: calm green at 8-to-5 or smaller, through yellow, to red at 5-to-5. */
export function strideColor(stepsToFive: number): string {
  const k = Math.max(0, Math.min(1, (8 - stepsToFive) / 3))
  const stops: [number, number, number][] = [[38, 140, 96], [214, 158, 0], [196, 30, 48]]
  const at = k * 2
  const [a, b] = at < 1 ? [stops[0]!, stops[1]!] : [stops[1]!, stops[2]!]
  const u = at < 1 ? at : at - 1
  return `rgb(${a.map((v, i) => Math.round(v + (b[i]! - v) * u)).join(' ')})`
}

export function drawTravels(ctx: Ctx, cam: ChartCamera, travels: Travel[], styles: DotStyle[], t: ChartTheme, opts: { only: ReadonlySet<number> | null; heat: boolean; alpha: number }): void {
  ctx.lineWidth = opts.only ? 1.75 : 1.1
  ctx.lineCap = 'round'
  travels.forEach((tr, i) => {
    if ((opts.only && !opts.only.has(i)) || tr.length < 0.05) return
    ctx.globalAlpha = opts.alpha
    ctx.strokeStyle = opts.heat ? strideColor(8 / tr.pace) : onGround(styles[i]!.color, t.dark)
    ctx.beginPath()
    const steps = tr.straight ? 1 : 28
    for (let k = 0; k <= steps; k++) {
      const p = cam.toScreen(tr.at(tr.leave + ((tr.arrive - tr.leave) * k) / steps))
      if (k) ctx.lineTo(p.x, p.y)
      else ctx.moveTo(p.x, p.y)
    }
    ctx.stroke()
    // A small tail dot marks where the walk began.
    const s = cam.toScreen(tr.from)
    ctx.beginPath()
    ctx.arc(s.x, s.y, 1.8, 0, Math.PI * 2)
    ctx.fillStyle = ctx.strokeStyle
    ctx.fill()
  })
  ctx.globalAlpha = 1
}

// ───────────────────────── Forms

export function tracePath(ctx: Ctx, cam: ChartCamera, points: Pt[]): void {
  ctx.beginPath()
  points.forEach((p, i) => {
    const q = cam.toScreen(p)
    if (i) ctx.lineTo(q.x, q.y)
    else ctx.moveTo(q.x, q.y)
  })
}

export const HANDLE = 5

export function drawForm(ctx: Ctx, cam: ChartCamera, form: Form, t: ChartTheme, state: 'idle' | 'hover' | 'selected'): void {
  tracePath(ctx, cam, formOutline(form))
  ctx.strokeStyle = state === 'idle' ? t.line : t.go
  ctx.lineWidth = state === 'idle' ? 1.25 : 2
  if (state === 'idle') ctx.setLineDash([5, 4])
  ctx.stroke()
  ctx.setLineDash([])
  if (state !== 'selected') return
  formSpots(form).forEach((p, i) => {
    if (form.slots[i] !== null) return
    const q = cam.toScreen(p)
    ctx.beginPath()
    ctx.arc(q.x, q.y, dotRadius(cam.scale), 0, Math.PI * 2)
    ctx.setLineDash([3, 3])
    ctx.strokeStyle = t.ink2
    ctx.lineWidth = 1.25
    ctx.stroke()
    ctx.setLineDash([])
  })
  if (form.kind === 'freehand') return
  form.points.forEach((p) => drawHandle(ctx, cam.toScreen(p), t))
}

export function drawHandle(ctx: Ctx, p: Pt, t: ChartTheme, round = false): void {
  ctx.beginPath()
  if (round) ctx.arc(p.x, p.y, HANDLE + 0.5, 0, Math.PI * 2)
  else ctx.rect(p.x - HANDLE, p.y - HANDLE, HANDLE * 2, HANDLE * 2)
  ctx.fillStyle = t.paper
  ctx.fill()
  ctx.strokeStyle = t.go
  ctx.lineWidth = 2
  ctx.stroke()
}

// ───────────────────────── Props and pencil

export function drawProps(ctx: Ctx, cam: ChartCamera, show: Show, compiled: Compiled, count: number, setIndex: number, selected: string | null, t: ChartTheme): void {
  for (const prop of show.props) {
    const at = propAt(show, compiled, prop.id, count, setIndex)
    if (!at) continue
    const c = cam.toScreen(at)
    ctx.save()
    ctx.translate(c.x, c.y)
    ctx.rotate((at.rotation * Math.PI) / 180)
    const w = prop.width * cam.scale
    const d = prop.depth * cam.scale
    ctx.beginPath()
    if (prop.shape === 'ellipse') ctx.ellipse(0, 0, w / 2, d / 2, 0, 0, Math.PI * 2)
    else ctx.rect(-w / 2, -d / 2, w, d)
    ctx.fillStyle = onGround(prop.color, t.dark)
    ctx.globalAlpha = prop.walkable ? 0.22 : 0.4
    ctx.fill()
    ctx.globalAlpha = 1
    ctx.strokeStyle = prop.id === selected ? t.go : onGround(prop.color, t.dark)
    ctx.lineWidth = prop.id === selected ? 2.5 : 1.25
    ctx.stroke()
    // The front edge is heavier: which way a backdrop faces matters.
    if (prop.shape === 'rect') {
      ctx.beginPath()
      ctx.moveTo(-w / 2, d / 2)
      ctx.lineTo(w / 2, d / 2)
      ctx.lineWidth = 3
      ctx.stroke()
    }
    ctx.restore()
    if (w > 40) {
      ctx.font = `560 11px ${t.font}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = t.ink2
      ctx.fillText(prop.name, c.x, c.y)
    }
  }
}

/** Props slide from set to set alongside the people. */
export function propAt(show: Show, compiled: Compiled, id: string, count: number, setIndex: number): (Pt & { rotation: number }) | null {
  const to = show.sets[setIndex]?.props[id]
  if (!to || to.hidden) return null
  const from = show.sets[setIndex - 1]?.props[id]
  const span = compiled.spans[setIndex]!
  const u = span.arrive > span.start ? Math.max(0, Math.min(1, (count - span.start) / (span.arrive - span.start))) : 1
  if (!from || from.hidden || u >= 1) return to
  return { x: from.x + (to.x - from.x) * u, y: from.y + (to.y - from.y) * u, rotation: from.rotation + (to.rotation - from.rotation) * u }
}

export function drawInk(ctx: Ctx, cam: ChartCamera, strokes: InkStroke[]): void {
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const s of strokes) {
    ctx.strokeStyle = s.color
    ctx.lineWidth = Math.max(1.5, s.width * cam.scale)
    ctx.beginPath()
    s.points.forEach((p, i) => {
      const q = cam.toScreen(p)
      const next = s.points[i + 1]
      if (!i) ctx.moveTo(q.x, q.y)
      else if (next) {
        // Curves through the midpoints take the shake out of a mouse line.
        const m = cam.toScreen({ x: (p.x + next.x) / 2, y: (p.y + next.y) / 2 })
        ctx.quadraticCurveTo(q.x, q.y, m.x, m.y)
      } else ctx.lineTo(q.x, q.y)
    })
    ctx.stroke()
  }
}
