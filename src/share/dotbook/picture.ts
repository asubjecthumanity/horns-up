/** The field on a phone: one person's walk, the people beside them, and everyone else faintly behind. */
import { symbolPath } from '@app/chart/draw'
import { onGround } from '@app/chart/theme'
import { yardLines } from '@core/field'
import type { Pt } from '@core/types'
import { legAt, type Book } from './format'

export interface Camera { cx: number; cy: number; scale: number }

export interface Scene {
  set: number
  /** Counts since the move into this set began. */
  t: number
  me: number
  /** Facing the stands, the way a performer sees it. */
  turned: boolean
  dark: boolean
  /** The quiz shows an empty field, then the answer. */
  quiz?: { guess: Pt | null; answer: boolean }
  facing: number
}

type Ctx = CanvasRenderingContext2D
type Box = [x0: number, y0: number, x1: number, y1: number]
type Colors = Record<'chart' | 'out' | 'line' | 'strong' | 'grid' | 'grid4' | 'ink' | 'ink2' | 'now' | 'go', string>

const TOKENS: Colors = { chart: '--chart', out: '--chart-out', line: '--chart-line', strong: '--chart-line-strong', grid: '--chart-grid', grid4: '--chart-grid-4', ink: '--ink', ink2: '--ink-2', now: '--now', go: '--go' }
export function readColors(): Colors {
  const css = getComputedStyle(document.documentElement)
  const out = {} as Colors
  for (const k in TOKENS) out[k as keyof Colors] = css.getPropertyValue(TOKENS[k as keyof Colors]).trim()
  return out
}

const FONT = "'Atkinson Hyperlegible Next Variable', system-ui, sans-serif"

/** The buttons over the bottom of the picture. Nothing that matters is drawn underneath them. */
const BUTTONS = 56

/** Holds still for the whole move: both ends of the walk are in view from the start. */
export function closeUp(book: Book, me: number, set: number, turned: boolean, w: number, h: number): Camera {
  const pts = book.dots[me]![set]!.legs
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity]
  for (const p of pts) {
    x0 = Math.min(x0, p.x)
    x1 = Math.max(x1, p.x)
    y0 = Math.min(y0, p.y)
    y1 = Math.max(y1, p.y)
  }
  const scale = Math.min(w / Math.max(26, x1 - x0 + 13), (h - BUTTONS) / Math.max(16, y1 - y0 + 10))
  return clearOfButtons({ cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, scale }, turned)
}
const clearOfButtons = (cam: Camera, turned: boolean): Camera => ({ ...cam, cy: cam.cy + ((turned ? 1 : -1) * BUTTONS) / 2 / cam.scale })

export const wholeField = (book: Book, turned: boolean, w: number, h: number): Camera => {
  const { field } = book
  return clearOfButtons({ cx: 0, cy: field.depth / 2, scale: Math.min(w / (field.width + 6), (h - BUTTONS) / (field.depth + 12)) }, turned)
}

export const toScreen = (cam: Camera, turned: boolean, w: number, h: number) => {
  const d = turned ? -1 : 1
  return (p: Pt): Pt => ({ x: w / 2 + d * (p.x - cam.cx) * cam.scale, y: h / 2 - d * (p.y - cam.cy) * cam.scale })
}
export const toField = (cam: Camera, turned: boolean, w: number, h: number, x: number, y: number): Pt => {
  const d = turned ? -1 : 1
  return { x: cam.cx + (d * (x - w / 2)) / cam.scale, y: cam.cy - (d * (y - h / 2)) / cam.scale }
}

export function drawScene(ctx: Ctx, book: Book, cam: Camera, w: number, h: number, scene: Scene, colors: Colors): void {
  const at = toScreen(cam, scene.turned, w, h)
  const taken = drawGround(ctx, book, cam, at, w, h, colors)
  if (scene.quiz) return drawQuiz(ctx, book, cam, at, scene, colors)
  drawProps(ctx, book, cam, at, scene)

  const { set, t, me } = scene
  const { dots, people, sections } = book
  const spots = dots.map((list) => at(legAt(list[set]!.legs, t)))
  const here = spots[me]!
  const mine = dots[me]![set]!
  const style = (i: number): { color: string; symbol: Parameters<typeof symbolPath>[1] } => {
    const s = sections[people[i]!.section]
    return { color: onGround(s ? s.color : '#555555', scene.dark), symbol: s ? s.symbol : 'circle' }
  }
  const r = Math.max(2.6, Math.min(9, cam.scale * 0.5))

  // Neighbours are chosen where the walk ends, so their labels do not flicker on the way.
  const goal = mine.legs[mine.legs.length - 1]!
  const near = people
    .map((_, i) => i)
    .filter((i) => i !== me)
    .map((i) => ({ i, d: Math.hypot(dots[i]![set]!.at.x - goal.x, dots[i]![set]!.at.y - goal.y) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 8)
    .filter((n) => n.d < 14)
    .map((n) => n.i)
  const close = new Set(near)
  for (let i = 0; i < people.length; i++) {
    const p = spots[i]!
    if (i === me || p.x < -9 || p.y < -9 || p.x > w + 9 || p.y > h + 9) continue
    const { color, symbol } = style(i)
    ctx.globalAlpha = close.has(i) ? 0.95 : 0.32
    symbolPath(ctx, symbol, p.x, p.y, r)
    if (symbol === 'ring' || people[i]!.vacant) {
      ctx.strokeStyle = color
      ctx.lineWidth = Math.max(1.2, r * 0.34)
      ctx.stroke()
    } else {
      ctx.fillStyle = color
      ctx.fill()
    }
  }
  ctx.globalAlpha = 1

  // The walk
  const { color, symbol } = style(me)
  const path = mine.legs.map(at)
  const start = path[0]!
  const end = path[path.length - 1]!
  if (Math.hypot(end.x - start.x, end.y - start.y) > 2 || path.length > 2) {
    ctx.beginPath()
    path.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)))
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    ctx.strokeStyle = colors.chart
    ctx.lineWidth = 7
    ctx.stroke()
    ctx.strokeStyle = color
    ctx.lineWidth = 3
    ctx.stroke()
    if (mine.mid && cam.scale > 4) tick(ctx, at(mine.mid.at), color, colors.chart)
    ctx.beginPath()
    ctx.arc(start.x, start.y, 5, 0, Math.PI * 2)
    ctx.fillStyle = colors.chart
    ctx.fill()
    ctx.strokeStyle = color
    ctx.lineWidth = 2.5
    ctx.stroke()
  }
  ctx.beginPath()
  ctx.arc(end.x, end.y, Math.max(13, r + 6), 0, Math.PI * 2)
  ctx.strokeStyle = colors.now
  ctx.lineWidth = 3
  ctx.stroke()

  const R = Math.max(7, r * 1.25)
  if (Math.abs(((scene.facing + 180) % 360) - 180) > 1) {
    const a = ((90 - scene.facing + (scene.turned ? 180 : 0)) * Math.PI) / 180
    ctx.beginPath()
    ctx.moveTo(here.x, here.y)
    const nose = { x: here.x + Math.cos(a) * R * 2.1, y: here.y + Math.sin(a) * R * 2.1 }
    ctx.lineTo(nose.x, nose.y)
    taken.push([Math.min(here.x, nose.x) - 3, Math.min(here.y, nose.y) - 3, Math.max(here.x, nose.x) + 3, Math.max(here.y, nose.y) + 3])
    ctx.strokeStyle = color
    ctx.lineWidth = 4
    ctx.stroke()
  }
  symbolPath(ctx, symbol, here.x, here.y, R)
  ctx.fillStyle = symbol === 'ring' ? colors.chart : color
  ctx.fill()
  ctx.strokeStyle = symbol === 'ring' ? color : colors.chart
  ctx.lineWidth = symbol === 'ring' ? 3 : 1.5
  ctx.stroke()

  // Labels
  taken.push([here.x - R, here.y - R, here.x + R, here.y + R])
  const free = (x0: number, y0: number, x1: number, y1: number): boolean => taken.every((q) => x0 >= q[2] || x1 <= q[0] || y0 >= q[3] || y1 <= q[1])
  const label = (i: number, size: number, radius: number, must: boolean): void => {
    const p = spots[i]!
    const text = people[i]!.label
    ctx.font = `${must ? 800 : 640} ${size}px ${FONT}`
    const half = ctx.measureText(text).width / 2 + 1
    const tall = size * 0.72
    const places: [number, number][] = [[p.x, p.y - radius - 4], [p.x, p.y + radius + 4 + tall], [p.x + radius + 4 + half, p.y + tall / 2], [p.x - radius - 4 - half, p.y + tall / 2]]
    let pick = places.filter(([x, y]) => free(x - half, y - tall, x + half, y))[0]
    if (!pick) {
      if (!must) return
      pick = places[0]!
    }
    const [x, y] = pick
    taken.push([x - half, y - tall, x + half, y])
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = colors.chart
    ctx.lineWidth = 4
    ctx.strokeText(text, x, y)
    ctx.fillStyle = must ? colors.ink : colors.ink2
    ctx.fillText(text, x, y)
  }
  label(me, 17, R, true)
  if (cam.scale > 3.4) for (const i of near) label(i, 13, r, false)
}

function tick(ctx: Ctx, p: Pt, color: string, ground: string): void {
  ctx.beginPath()
  ctx.arc(p.x, p.y, 3.4, 0, Math.PI * 2)
  ctx.fillStyle = color
  ctx.fill()
  ctx.strokeStyle = ground
  ctx.lineWidth = 1.5
  ctx.stroke()
}

function drawGround(ctx: Ctx, book: Book, cam: Camera, at: (p: Pt) => Pt, w: number, h: number, colors: Colors): Box[] {
  const { field } = book
  const written: Box[] = []
  const half = field.width / 2
  const outer = half + field.endZone
  ctx.fillStyle = colors.out
  ctx.fillRect(0, 0, w, h)
  const a = at({ x: -outer, y: field.depth })
  const b = at({ x: outer, y: 0 })
  ctx.fillStyle = colors.chart
  ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y))
  const lines = (color: string, width: number, draw: (seg: (x0: number, y0: number, x1: number, y1: number) => void) => void): void => {
    ctx.beginPath()
    draw((x0, y0, x1, y1) => {
      const p = at({ x: x0, y: y0 })
      const q = at({ x: x1, y: y1 })
      ctx.moveTo(p.x, p.y)
      ctx.lineTo(q.x, q.y)
    })
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.stroke()
  }
  const every = (step: number) => (seg: (x0: number, y0: number, x1: number, y1: number) => void): void => {
    for (let x = -half; x <= half + 0.01; x += step) seg(x, 0, x, field.depth)
    for (let y = 0; y <= field.depth + 0.01; y += step) seg(-half, y, half, y)
  }
  if (cam.scale >= 9) lines(colors.grid, 1, every(1))
  if (cam.scale >= 3.5) lines(cam.scale >= 9 ? colors.grid4 : colors.grid, 1, every(4))
  const yards = yardLines(field)
  lines(colors.line, 1.25, (seg) => yards.forEach((l) => seg(l.x, 0, l.x, field.depth)))
  lines(colors.strong, 2.5, (seg) => field.hashes.forEach((hash) => yards.forEach((l) => seg(l.x - 0.7, hash.y, l.x + 0.7, hash.y))))
  lines(colors.strong, 2.5, (seg) => {
    seg(-outer, 0, outer, 0)
    seg(-outer, field.depth, outer, field.depth)
    for (const x of field.endZone ? [-outer, -half, half, outer] : [-half, half]) seg(x, 0, x, field.depth)
  })

  // Names of the lines sit at the edge of the picture, wherever it is looking.
  const halo = (text: string, x: number, y: number): void => {
    const wide = ctx.measureText(text).width
    const left = ctx.textAlign === 'right' ? x - wide : x - wide / 2
    written.push([left - 2, y - 8, left + wide + 2, y + 14])
    ctx.strokeStyle = colors.chart
    ctx.lineWidth = 4
    ctx.lineJoin = 'round'
    ctx.strokeText(text, x, y)
    ctx.fillStyle = colors.ink2
    ctx.fillText(text, x, y)
  }
  ctx.font = `640 13px ${FONT}`
  ctx.textBaseline = 'top'
  ctx.textAlign = 'center'
  let last = -99
  for (const l of yards.slice().sort((p, q) => at({ x: p.x, y: 0 }).x - at({ x: q.x, y: 0 }).x)) {
    const x = at({ x: l.x, y: 0 }).x
    // Every line close up; every ten yards when the whole field is in view.
    if (x < 14 || x > w - 14 || x - last < 24 || (cam.scale < 3.2 && l.yard % 10)) continue
    last = x
    halo(field.kind === 'floor' ? String(Math.abs(l.x)) : String(l.yard), x, 7)
  }
  ctx.textAlign = 'right'
  ctx.textBaseline = 'middle'
  const across: [string, number][] = [[field.kind === 'floor' ? 'Front edge' : 'Front side line', 0], ...field.hashes.map((k): [string, number] => [k.name.charAt(0).toUpperCase() + k.name.slice(1), k.y]), [field.kind === 'floor' ? 'Back edge' : 'Back side line', field.depth]]
  for (const [name, y] of across) {
    const sy = at({ x: 0, y }).y
    if (sy > 28 && sy < h - 56) halo(name, w - 8, sy - 9)
  }
  return written
}

function drawProps(ctx: Ctx, book: Book, cam: Camera, at: (p: Pt) => Pt, scene: Scene): void {
  for (const prop of book.props) {
    const to = prop.at[scene.set]
    if (!to) continue
    const from = prop.at[scene.set - 1] || to
    const counts = book.sets[scene.set]!.counts
    const u = counts ? Math.max(0, Math.min(1, scene.t / counts)) : 1
    const [x, y, turn] = [0, 1, 2].map((k) => from[k]! + (to[k]! - from[k]!) * u) as [number, number, number]
    const c = at({ x, y })
    ctx.save()
    ctx.translate(c.x, c.y)
    ctx.rotate((turn * Math.PI) / 180)
    const [w, d] = [prop.width * cam.scale, prop.depth * cam.scale]
    ctx.beginPath()
    if (prop.round) ctx.ellipse(0, 0, w / 2, d / 2, 0, 0, Math.PI * 2)
    else ctx.rect(-w / 2, -d / 2, w, d)
    ctx.fillStyle = ctx.strokeStyle = onGround(prop.color, scene.dark)
    ctx.globalAlpha = 0.25
    ctx.fill()
    ctx.globalAlpha = 0.9
    ctx.lineWidth = 1.5
    ctx.stroke()
    ctx.restore()
  }
}

function drawQuiz(ctx: Ctx, book: Book, cam: Camera, at: (p: Pt) => Pt, scene: Scene, colors: Colors): void {
  const { guess, answer } = scene.quiz!
  const spot = book.dots[scene.me]![scene.set]!.at
  const cross = (p: Pt, color: string, size: number): void => {
    for (const [c, w] of [[colors.chart, 7], [color, 3.5]] as [string, number][]) {
      ctx.beginPath()
      ctx.moveTo(p.x - size, p.y - size)
      ctx.lineTo(p.x + size, p.y + size)
      ctx.moveTo(p.x + size, p.y - size)
      ctx.lineTo(p.x - size, p.y + size)
      ctx.strokeStyle = c
      ctx.lineWidth = w
      ctx.lineCap = 'round'
      ctx.stroke()
    }
  }
  if (answer) {
    const p = at(spot)
    if (guess) {
      const g = at(guess)
      ctx.beginPath()
      ctx.moveTo(g.x, g.y)
      ctx.lineTo(p.x, p.y)
      ctx.setLineDash([5, 5])
      ctx.strokeStyle = colors.ink2
      ctx.lineWidth = 2
      ctx.stroke()
      ctx.setLineDash([])
    }
    const s = book.sections[book.people[scene.me]!.section]
    symbolPath(ctx, s ? s.symbol : 'circle', p.x, p.y, Math.max(8, cam.scale * 0.6))
    ctx.fillStyle = onGround(s ? s.color : '#555555', scene.dark)
    ctx.fill()
    ctx.beginPath()
    ctx.arc(p.x, p.y, Math.max(15, cam.scale), 0, Math.PI * 2)
    ctx.strokeStyle = colors.now
    ctx.lineWidth = 3
    ctx.stroke()
  }
  if (guess) cross(at(guess), colors.ink, 8)
}
