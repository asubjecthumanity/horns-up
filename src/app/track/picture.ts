/** The miniature of a set: everyone's dot on a small field, kept until the set, the people or the size change. */
import { yardLines } from '@core/field'
import type { DrillSet, FieldSpec, Performer, Section, Show } from '@core/types'
import { onGround, type ChartTheme } from '@app/chart/theme'

/** Steps of grass around the field, so people on the sidelines still show. */
const EDGE = 4

const pictures = new WeakMap<DrillSet, { performers: readonly Performer[]; sections: readonly Section[]; field: FieldSpec; key: string; canvas: HTMLCanvasElement }>()

export const pictureAspect = (field: FieldSpec): number => (field.width + 2 * EDGE) / (field.depth + 2 * EDGE)

export function pictureOf(show: Show, set: DrillSet, width: number, height: number, t: ChartTheme): HTMLCanvasElement {
  const dpr = window.devicePixelRatio || 1
  const w = Math.max(1, Math.round(width * dpr))
  const h = Math.max(1, Math.round(height * dpr))
  const key = `${w}x${h}${t.dark ? 'd' : ''}`
  const hit = pictures.get(set)
  if (hit && hit.key === key && hit.performers === show.performers && hit.sections === show.sections && hit.field === show.field) return hit.canvas
  const canvas = hit?.canvas ?? document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  draw(canvas.getContext('2d')!, show, set, w, h, t)
  pictures.set(set, { performers: show.performers, sections: show.sections, field: show.field, key, canvas })
  return canvas
}

function draw(ctx: CanvasRenderingContext2D, show: Show, set: DrillSet, w: number, h: number, t: ChartTheme): void {
  const { field } = show
  const k = w / (field.width + 2 * EDGE)
  const x = (steps: number): number => w / 2 + steps * k
  const y = (steps: number): number => h - (steps + EDGE) * k
  ctx.fillStyle = t.out
  ctx.fillRect(0, 0, w, h)
  ctx.fillStyle = t.chart
  ctx.fillRect(x(-field.width / 2), y(field.depth), field.width * k, field.depth * k)

  ctx.strokeStyle = t.grid4
  ctx.lineWidth = Math.max(1, w / 260)
  ctx.beginPath()
  for (const line of yardLines(field)) {
    if (field.kind === 'football' && line.yard % 10) continue
    ctx.moveTo(x(line.x), y(0))
    ctx.lineTo(x(line.x), y(field.depth))
  }
  ctx.stroke()

  // Big enough to read as a shape at any size, small enough that neighbours two steps apart stay apart.
  const r = Math.max(w / 118, Math.min(1.1 * k, w / 60))
  const bySection = new Map<string, Performer[]>()
  for (const p of show.performers) {
    const list = bySection.get(p.sectionId)
    if (list) list.push(p)
    else bySection.set(p.sectionId, [p])
  }
  for (const section of show.sections) {
    ctx.beginPath()
    for (const p of bySection.get(section.id) ?? []) {
      const at = set.positions[p.id]
      if (!at || p.vacant) continue
      ctx.moveTo(x(at.x) + r, y(at.y))
      ctx.arc(x(at.x), y(at.y), r, 0, Math.PI * 2)
    }
    ctx.fillStyle = onGround(section.color, t.dark)
    ctx.fill()
  }
}
