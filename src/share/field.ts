/** The field and the people on it, drawn for paper. Follows chart/draw.ts so a printout looks like the screen. */
import { yardLines } from '@core/field'
import type { Travel } from '@core/motion'
import type { DotSymbol, FieldSpec, InkStroke, Pt, Show } from '@core/types'
import { symbolPath } from '@app/chart/draw'
import { CAP, circle, ellipse, INK, measure, Pen, polyline, SOFT, type Path } from './page'

/** Maps steps on the field to points on the page. Turned round, it is what performers see facing the stands. */
export interface Frame { x: number; y: number; w: number; h: number; scale: number; at: (p: Pt) => Pt; turned: boolean }

export interface Region { minX: number; maxX: number; minY: number; maxY: number }

export function frameFor(region: Region, x: number, y: number, w: number, h: number, turned = false): Frame {
  const scale = Math.min(w / (region.maxX - region.minX), h / (region.maxY - region.minY))
  const fw = (region.maxX - region.minX) * scale
  const fh = (region.maxY - region.minY) * scale
  const left = x + (w - fw) / 2
  const top = y + (h - fh) / 2
  return {
    x: left, y: top, w: fw, h: fh, scale, turned,
    at: turned
      ? (p) => ({ x: left + (region.maxX - p.x) * scale, y: top + (p.y - region.minY) * scale })
      : (p) => ({ x: left + (p.x - region.minX) * scale, y: top + (region.maxY - p.y) * scale }),
  }
}

/** Thirty yards off the field is a mistake, and one mistake must not shrink everybody else. */
const FAR = 48
export const isFarOff = (field: FieldSpec, p: Pt): boolean => Math.abs(p.x) > field.width / 2 + FAR || p.y < -FAR || p.y > field.depth + FAR

/** The playing field, with end zones and sidelines only as far as somebody stands there. */
export function fieldRegion(field: FieldSpec, spots: Iterable<Pt>): Region {
  const half = field.width / 2
  const r = { minX: -half, maxX: half, minY: 0, maxY: field.depth }
  for (const p of spots) {
    if (isFarOff(field, p)) continue
    if (p.x < r.minX) r.minX = Math.floor(p.x) - 1
    if (p.x > r.maxX) r.maxX = Math.ceil(p.x) + 1
    if (p.y < r.minY) r.minY = Math.floor(p.y) - 1
    if (p.y > r.maxY) r.maxY = Math.ceil(p.y) + 1
  }
  return r
}

/** Closes in on a group, out to whole yard lines, never closer than 40 steps across. */
export function closeRegion(field: FieldSpec, spots: Pt[], shape: number): Region {
  if (!spots.length) return fieldRegion(field, [])
  const xs = spots.map((p) => p.x)
  const ys = spots.map((p) => p.y)
  let minX = Math.min(...xs) - 4
  let maxX = Math.max(...xs) + 4
  let minY = Math.min(...ys) - 4
  let maxY = Math.max(...ys) + 4
  const grow = (lo: number, hi: number, least: number): [number, number] => {
    const more = Math.max(0, least - (hi - lo)) / 2
    return [lo - more, hi + more]
  }
  ;[minX, maxX] = grow(minX, maxX, 40)
  ;[minX, maxX] = [Math.floor(minX / 8) * 8 - 1, Math.ceil(maxX / 8) * 8 + 1]
  ;[minY, maxY] = grow(minY, maxY, (maxX - minX) / shape)
  ;[minX, maxX] = grow(minX, maxX, (maxY - minY) * shape)
  // Slide back over the field rather than show empty ground beyond it.
  const slide = (lo: number, hi: number, from: number, to: number): [number, number] =>
    hi - lo >= to - from ? [lo, hi] : lo < from ? [from, hi + from - lo] : hi > to ? [lo - (hi - to), to] : [lo, hi]
  ;[minY, maxY] = slide(minY, maxY, Math.min(0, Math.min(...ys) - 2), Math.max(field.depth, Math.max(...ys) + 2))
  return { minX, maxX, minY, maxY }
}

export interface FieldLook { grid: boolean; numbers: boolean; edges: number; bold: number }

const GRID = '#d3dbd6'
const YARD = '#8b9790'
const EDGE = '#3f4b45'
const NUMBER = '#d5ddd8'

export function drawPaperField(pen: Pen, frame: Frame, region: Region, field: FieldSpec, look: FieldLook): void {
  const half = field.width / 2
  const x0 = Math.max(region.minX, -half - field.endZone)
  const x1 = Math.min(region.maxX, half + field.endZone)
  const y0 = Math.max(region.minY, 0)
  const y1 = Math.min(region.maxY, field.depth)
  const line = (ax: number, ay: number, bx: number, by: number, width: number, color: string, dash?: number[]): void => {
    const a = frame.at({ x: ax, y: ay })
    const b = frame.at({ x: bx, y: by })
    pen.line(a.x, a.y, b.x, b.y, width, color, dash)
  }
  const inX = (x: number): boolean => x >= x0 - 1e-6 && x <= x1 + 1e-6
  const inY = (y: number): boolean => y >= y0 - 1e-6 && y <= y1 + 1e-6
  const k = look.bold

  if (look.grid) {
    for (let x = -half; x <= half + 0.01; x += 4) if (inX(x) && Math.abs(Math.round(x / 8) * 8 - x) > 0.01) line(x, y0, x, y1, 0.35 * k, GRID)
    for (let y = 0; y <= field.depth + 0.01; y += 4) if (inY(y)) line(Math.max(x0, -half), y, Math.min(x1, half), y, 0.35 * k, GRID)
  }
  const lines = yardLines(field).filter((l) => inX(l.x))
  if (look.numbers && field.numbers) {
    const size = 3.2 * frame.scale * 1.36
    for (const { x, yard } of lines) {
      if (yard <= 0 || yard % 10) continue
      for (const y of [12.8, field.depth - 12.8]) {
        if (!inY(y - 2) || !inY(y + 2)) continue
        const p = frame.at({ x, y })
        const s = String(yard)
        const gap = frame.scale * 0.35
        const base = p.y + (size * CAP) / 2
        pen.text(s[0]!, p.x - gap, base, size, { face: 'heavy', color: NUMBER, align: 'right' })
        pen.text(s.slice(1), p.x + gap, base, size, { face: 'heavy', color: NUMBER })
      }
    }
  }
  for (const l of lines) line(l.x, y0, l.x, y1, (l.x === 0 ? 0.9 : 0.55) * k, YARD)
  for (const hash of field.hashes) {
    if (!inY(hash.y)) continue
    line(Math.max(x0, -half), hash.y, Math.min(x1, half), hash.y, 0.4 * k, YARD, [1.5, 2.5])
    for (const l of lines) line(Math.max(x0, l.x - 0.7), hash.y, Math.min(x1, l.x + 0.7), hash.y, 1.1 * k, EDGE)
  }
  for (const y of [0, field.depth]) if (inY(y)) line(x0, y, x1, y, 1.1 * k, EDGE)
  for (const x of [-half - field.endZone, -half, half, half + field.endZone]) if (inX(x)) line(x, y0, x, y1, 1.1 * k, EDGE)

  if (look.edges) {
    const size = look.edges
    for (const { x, yard } of lines) {
      const name = field.kind === 'floor' ? String(Math.abs(x)) : String(yard)
      const a = frame.at({ x, y: y1 })
      const b = frame.at({ x, y: y0 })
      const [top, bottom] = a.y < b.y ? [a, b] : [b, a]
      pen.text(name, top.x, top.y - size * 0.45, size, { face: 'bold', color: SOFT, align: 'center' })
      pen.text(name, bottom.x, bottom.y + size * 1.1, size, { face: 'bold', color: SOFT, align: 'center' })
    }
  }
}

// ───────────────────────── People

/** Runs the screen's own drawing of a symbol and keeps the outline, so paper and screen can never drift apart. */
export function symbolShape(symbol: DotSymbol, x: number, y: number, r: number): Path {
  const d: Path = []
  const recorder = {
    beginPath: () => undefined,
    moveTo: (px: number, py: number) => void d.push(['M', px, py]),
    lineTo: (px: number, py: number) => void d.push(['L', px, py]),
    closePath: () => void d.push(['Z']),
    arc: (cx: number, cy: number, radius: number) => void d.push(...circle(cx, cy, radius)),
    rect: (px: number, py: number, w: number, h: number) => void d.push(['M', px, py], ['L', px + w, py], ['L', px + w, py + h], ['L', px, py + h], ['Z']),
  }
  symbolPath(recorder as unknown as CanvasRenderingContext2D, symbol, x, y, r)
  return d
}

export function drawSymbol(pen: Pen, symbol: DotSymbol, p: Pt, r: number, color: string, look: 'solid' | 'open' | 'vacant'): void {
  const d = symbolShape(symbol, p.x, p.y, r)
  if (look === 'solid' && symbol !== 'ring') pen.path(d, { fill: color, stroke: '#ffffff', width: Math.min(0.6, r * 0.18) })
  else pen.path(d, { fill: '#ffffff', stroke: color, width: Math.max(0.5, r * 0.36), ...(look === 'vacant' ? { dash: [r * 0.7, r * 0.5] } : {}) })
}

/** People facing the front need no mark; everyone else gets a short nose. */
export function drawFacing(pen: Pen, frame: Frame, p: Pt, r: number, degrees: number, color: string): void {
  if (Math.abs(((degrees + 180) % 360) - 180) < 1) return
  const a = ((90 - degrees + (frame.turned ? 180 : 0)) * Math.PI) / 180
  pen.line(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r, p.x + Math.cos(a) * r * 2.1, p.y + Math.sin(a) * r * 2.1, r * 0.5, color)
}

export function drawWalk(pen: Pen, frame: Frame, travel: Travel, r: number, color: string, width: number): void {
  if (travel.length < 0.05) return
  const n = travel.straight ? 1 : 24
  const pts: Pt[] = []
  for (let k = 0; k <= n; k++) pts.push(frame.at(travel.at(travel.leave + ((travel.arrive - travel.leave) * k) / n)))
  pen.path(polyline(pts), { stroke: color, width })
  // The arrow stops at the edge of the dot it points to.
  const end = pts.at(-1)!
  const from = pts.findLast((p) => Math.hypot(p.x - end.x, p.y - end.y) > r * 2.2) ?? pts[0]!
  const d = Math.hypot(end.x - from.x, end.y - from.y)
  if (d < r * 1.8) return
  const [ux, uy] = [(end.x - from.x) / d, (end.y - from.y) / d]
  const size = Math.max(2.2, r * 1.1)
  const tip = { x: end.x - ux * r * 1.25, y: end.y - uy * r * 1.25 }
  const back = { x: tip.x - ux * size, y: tip.y - uy * size }
  pen.path(polyline([tip, { x: back.x - uy * size * 0.42, y: back.y + ux * size * 0.42 }, { x: back.x + uy * size * 0.42, y: back.y - ux * size * 0.42 }], true), { fill: color })
}

export function drawPaperProps(pen: Pen, frame: Frame, show: Show, setIndex: number, plain: boolean): void {
  for (const prop of show.props) {
    const at = show.sets[setIndex]?.props[prop.id]
    if (!at || at.hidden) continue
    const c = frame.at(at)
    const w = (prop.width * frame.scale) / 2
    const d = (prop.depth * frame.scale) / 2
    const a = (at.rotation * Math.PI) / 180 + (frame.turned ? Math.PI : 0)
    const turn = (x: number, y: number): Pt => ({ x: c.x + x * Math.cos(a) - y * Math.sin(a), y: c.y + x * Math.sin(a) + y * Math.cos(a) })
    const color = plain ? INK : prop.color
    const shape: Path = prop.shape === 'ellipse' && !at.rotation ? ellipse(c.x, c.y, w, d) : polyline(
      prop.shape === 'ellipse'
        ? Array.from({ length: 36 }, (_, i) => turn(Math.cos((i * Math.PI) / 18) * w, Math.sin((i * Math.PI) / 18) * d))
        : [turn(-w, -d), turn(w, -d), turn(w, d), turn(-w, d)], true)
    pen.path(shape, { fill: color, alpha: plain ? 0.08 : 0.2 })
    pen.path(shape, { stroke: color, width: 0.8 })
    const size = 6.5
    if (measure(prop.name, size) < w * 2 - 4 && d * 2 > size * 1.4) pen.text(prop.name, c.x, c.y + (size * CAP) / 2, size, { color: SOFT, align: 'center' })
  }
}

export function drawPaperInk(pen: Pen, frame: Frame, strokes: readonly InkStroke[], plain: boolean): void {
  for (const s of strokes) if (s.points.length > 1) pen.path(polyline(s.points.map(frame.at)), { stroke: plain ? SOFT : s.color, width: Math.max(0.6, s.width * frame.scale) })
}

// ───────────────────────── Labels

export interface LabelWish { text: string; at: Pt }
export interface LabelPlace { text: string; x: number; y: number; size: number }

/**
 * Finds a spot beside every dot where its label touches no other label and covers no dot. Tries big type first and
 * smaller type when the drill is tight, so a page uses one size throughout. `left` counts labels with no room at all.
 */
export function placeLabels(wishes: LabelWish[], obstacles: Pt[], r: number, sizes: number[]): { places: LabelPlace[]; left: number } {
  let best: { places: LabelPlace[]; left: number } | null = null
  for (const size of sizes) {
    const tried = tryLabels(wishes, obstacles, r, size)
    if (!best || tried.left < best.left) best = tried
    if (!tried.left) break
  }
  return best ?? { places: [], left: 0 }
}

type Box = [number, number, number, number]
const CELL = 24

function tryLabels(wishes: LabelWish[], obstacles: Pt[], r: number, size: number): { places: LabelPlace[]; left: number } {
  const taken = new Map<number, Box[]>()
  const cells = function* (b: Box): Generator<number> {
    for (let cx = Math.floor(b[0] / CELL); cx <= Math.floor(b[2] / CELL); cx++)
      for (let cy = Math.floor(b[1] / CELL); cy <= Math.floor(b[3] / CELL); cy++) yield (cx + 512) * 4096 + cy + 512
  }
  const claim = (b: Box): void => {
    for (const key of cells(b)) {
      const list = taken.get(key)
      if (list) list.push(b)
      else taken.set(key, [b])
    }
  }
  const free = (b: Box): boolean => {
    for (const key of cells(b)) for (const q of taken.get(key) ?? []) if (b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1]) return false
    return true
  }
  for (const p of obstacles) claim([p.x - r, p.y - r, p.x + r, p.y + r])
  const h = size * CAP
  const gap = r + size * 0.14
  const places: LabelPlace[] = []
  let left = 0
  for (const { text, at } of wishes) {
    const w = measure(text, size, 'bold')
    const side = r + size * 0.2
    const spots: [number, number][] = [
      [at.x - w / 2, at.y - gap],
      [at.x - w / 2, at.y + gap + h],
      [at.x + side, at.y + h / 2],
      [at.x - side - w, at.y + h / 2],
      [at.x + r * 0.7, at.y - r * 0.8],
      [at.x - r * 0.7 - w, at.y - r * 0.8],
      [at.x + r * 0.7, at.y + r * 0.8 + h],
      [at.x - r * 0.7 - w, at.y + r * 0.8 + h],
    ]
    const pad = size * 0.06
    const hit = spots.find(([x, y]) => free([x - pad, y - h - pad, x + w + pad, y + pad]))
    if (!hit) {
      left++
      continue
    }
    claim([hit[0] - pad, hit[1] - h - pad, hit[0] + w + pad, hit[1] + pad])
    places.push({ text, x: hit[0], y: hit[1], size })
  }
  return { places, left }
}
