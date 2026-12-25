/** The field as it looks on a projector or across a parking lot: big dots, no grid, the chosen section standing out. */
import type { Compiled } from '@core/motion'
import type { Id, Pt, Show } from '@core/types'
import type { ChartCamera } from '@app/chart/camera'
import { dotStyles } from '@app/chart/ChartView'
import { drawField, drawTravels, symbolPath } from '@app/chart/draw'
import { onGround, type ChartTheme } from '@app/chart/theme'

export interface Picture {
  show: Show
  compiled: Compiled
  index: number
  count: number
  playing: boolean
  /** A section, or null for everyone. */
  sectionId: Id | null
}

/** Every spot anyone ever stands on, so the view never has to move. */
export function reach(show: Show): Pt[] {
  const all = show.sets.flatMap((s) => Object.values(s.positions))
  const xs = all.map((p) => Math.abs(p.x))
  const ys = all.map((p) => p.y)
  const x = Math.max(24, ...xs)
  return [{ x: -x, y: Math.min(-3, ...ys) }, { x, y: Math.max(32, ...ys) }]
}

export function drawPicture(ctx: CanvasRenderingContext2D, cam: ChartCamera, { show, compiled, index, count, playing, sectionId }: Picture, t: ChartTheme): void {
  drawField(ctx, cam, show.field, t, false)
  const styles = dotStyles(show)
  const mine = new Set(show.performers.flatMap((p, i) => (p.sectionId === sectionId ? [i] : [])))
  if (!playing && index > 0) {
    const travels = compiled.travels(index)
    if (!mine.size) drawTravels(ctx, cam, travels, styles, t, { only: null, heat: false, alpha: 0.35 })
    else drawTravels(ctx, cam, travels, styles, t, { only: mine, heat: false, alpha: 1 })
  }
  const spots = compiled.ids.map((id) => cam.toScreen(compiled.at(id, count)))
  // At two steps apart neighbors almost touch: as big as they can be and still be counted.
  const r = Math.max(5, cam.scale * 0.78)
  const dot = (i: number, size: number, alpha: number): void => {
    const s = styles[i]!
    const { x, y } = spots[i]!
    ctx.globalAlpha = alpha
    symbolPath(ctx, s.symbol, x, y, size)
    const hollow = s.vacant || s.symbol === 'ring'
    ctx.fillStyle = hollow ? t.chart : onGround(s.color, t.dark)
    ctx.fill()
    ctx.strokeStyle = hollow ? onGround(s.color, t.dark) : t.chart
    ctx.lineWidth = s.vacant ? 2 : hollow ? size * 0.42 : 1.25
    ctx.stroke()
    ctx.globalAlpha = 1
  }
  styles.forEach((_, i) => !mine.has(i) && dot(i, r, mine.size ? 0.28 : 1))
  mine.forEach((i) => dot(i, r * 1.3, 1))

  // Labels only while people stand still: on the move they would jump about and nobody can read them anyway.
  const span = compiled.spans[index]!
  if (!mine.size || (playing && count > span.start + 0.05 && count < span.arrive)) return
  const size = Math.max(13, Math.min(22, cam.scale * 1.9))
  ctx.font = `700 ${size}px ${t.font}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = t.chart
  ctx.lineWidth = 4
  ctx.fillStyle = t.ink
  const taken = [...mine].map((i) => box(spots[i]!.x, spots[i]!.y, r * 2, r * 2))
  for (const i of mine) {
    const { x, y } = spots[i]!
    const text = styles[i]!.label
    const w = ctx.measureText(text).width
    const up = r * 1.3 + size * 0.62
    const out = r * 1.3 + w / 2 + 4
    const place = [[0, -up], [0, up], [-out, 0], [out, 0]]
      .map(([dx, dy]) => box(x + dx!, y + dy!, w, size * 0.8))
      .find((b) => !taken.some((o) => Math.abs(o.x - b.x) * 2 < o.w + b.w && Math.abs(o.y - b.y) * 2 < o.h + b.h))
    // Nowhere clear to put it: the dots still show, and the neighbors' labels say who is between them.
    if (!place) continue
    taken.push(place)
    ctx.strokeText(text, place.x, place.y)
    ctx.fillText(text, place.x, place.y)
  }
}

const box = (x: number, y: number, w: number, h: number): { x: number; y: number; w: number; h: number } => ({ x, y, w, h })
