import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import type { PerformerId, Pt, Show } from '@core/types'
import type { SetPlan } from '@core/rewrite'
import { ChartCamera } from '@app/chart/camera'
import { dotStyles } from '@app/chart/ChartView'
import { dotRadius, drawDots, drawField, symbolPath, type DotStyle } from '@app/chart/draw'
import { chartTheme, onGround, type ChartTheme } from '@app/chart/theme'
import { useSettings } from '@app/state/settings'

interface Props {
  before: Show
  after: Show
  set: SetPlan
  view: 'before' | 'after'
  zoom: 'changes' | 'field'
}

interface Dot { id: PerformerId; from: Pt | null; to: Pt | null; style: DotStyle; moved: boolean }

/** One set, before and after. People slide between the two so the eye can follow who went where. */
export function RewritePicture({ before, after, set, view, zoom }: Props): ReactNode {
  const host = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const theme = useSettings((s) => s.theme)
  const engine = useRef({ cam: new ChartCamera(), u: view === 'after' ? 1 : 0, goal: view === 'after' ? 1 : 0, raf: 0, last: 0, free: false }).current

  const dots = useMemo((): Dot[] => {
    const was = before.sets[set.index]!.positions
    const is = after.sets[set.index]!.positions
    const moved = new Map(set.moves.map((m) => [m.id, m]))
    const old = dotStyles(before)
    const out = before.performers.map((p, i): Dot => {
      const move = moved.get(p.id)
      // An open spot keeps its position in the show, but the person who stood on it is gone.
      return { id: p.id, from: was[p.id] ?? null, to: move && !move.to ? null : (is[p.id] ?? null), style: old[i]!, moved: !!move }
    })
    const known = new Set(before.performers.map((p) => p.id))
    const now = dotStyles(after)
    after.performers.forEach((p, i) => {
      if (!known.has(p.id)) out.push({ id: p.id, from: null, to: is[p.id]!, style: now[i]!, moved: true })
      else {
        // A new instrument or an opened spot changes how someone is drawn once the rewrite is in.
        const mine = out.find((d) => d.id === p.id)
        if (mine?.to && view === 'after') mine.style = now[i]!
      }
    })
    return out
  }, [before, after, set, view])

  const paint = useRef<() => void>(() => undefined)
  paint.current = () => {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx) return
    const { cam } = engine
    const dpr = window.devicePixelRatio || 1
    if (el.width !== Math.round(cam.width * dpr) || el.height !== Math.round(cam.height * dpr)) {
      el.width = Math.round(cam.width * dpr)
      el.height = Math.round(cam.height * dpr)
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    drawSet(ctx, cam, before, dots, set, engine.u, chartTheme())
  }

  const animate = (): void => {
    if (engine.raf) return
    engine.last = performance.now()
    const tick = (now: number): void => {
      const step = (now - engine.last) / 320
      engine.last = now
      engine.u = engine.goal > engine.u ? Math.min(engine.goal, engine.u + step) : Math.max(engine.goal, engine.u - step)
      paint.current()
      engine.raf = engine.u === engine.goal ? 0 : requestAnimationFrame(tick)
    }
    engine.raf = requestAnimationFrame(tick)
  }

  useEffect(() => {
    engine.goal = view === 'after' ? 1 : 0
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) engine.u = engine.goal
    animate()
  }, [view])

  // A different set or option starts already arrived: sliding would suggest a march that never happens.
  useEffect(() => {
    engine.free = false
    aim(engine.cam, before, dots, set, zoom)
    paint.current()
  }, [before, after, set.index, set.choice, zoom, dots])
  useEffect(() => paint.current())
  useEffect(() => {
    const t = window.setTimeout(() => paint.current(), 0)
    return () => window.clearTimeout(t)
  }, [theme])

  const latest = useRef({ before, dots, set, zoom })
  latest.current = { before, dots, set, zoom }
  useEffect(() => {
    const el = host.current!
    const { cam } = engine
    const fit = new ResizeObserver(() => {
      cam.resize(el.clientWidth, el.clientHeight)
      const l = latest.current
      if (!engine.free) aim(cam, l.before, l.dots, l.set, l.zoom)
      paint.current()
    })
    fit.observe(el)
    const wheel = (e: WheelEvent): void => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      engine.free = true
      if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) > 40) cam.zoomBy(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)), e.clientX - r.left, e.clientY - r.top)
      else cam.panBy(-e.deltaX, -e.deltaY)
      paint.current()
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => {
      fit.disconnect()
      el.removeEventListener('wheel', wheel)
      cancelAnimationFrame(engine.raf)
      engine.raf = 0
    }
  }, [engine])

  return (
    <div
      ref={host}
      className="rw-picture"
      onPointerDown={(e) => {
        const el = e.currentTarget
        el.setPointerCapture(e.pointerId)
        let [x, y] = [e.clientX, e.clientY]
        const move = (m: PointerEvent): void => {
          engine.free = true
          engine.cam.panBy(m.clientX - x, m.clientY - y)
          ;[x, y] = [m.clientX, m.clientY]
          paint.current()
        }
        el.addEventListener('pointermove', move)
        el.addEventListener('pointerup', () => el.removeEventListener('pointermove', move), { once: true })
        el.addEventListener('pointercancel', () => el.removeEventListener('pointermove', move), { once: true })
      }}
    >
      <canvas ref={canvas} role="img" aria-label={`Chart of set ${before.sets[set.index]!.name}, ${view} the rewrite`} />
    </div>
  )
}

/** Points the camera at whatever changes, with enough around it to see where on the field it is. */
function aim(cam: ChartCamera, show: Show, dots: Dot[], set: SetPlan, zoom: 'changes' | 'field'): void {
  cam.setField(show.field)
  const points = [...dots.filter((d) => d.moved).flatMap((d) => [d.from, d.to]), ...set.gaps].filter((p): p is Pt => !!p)
  if (zoom === 'field' || !points.length) return cam.fit()
  const xs = points.map((p) => p.x)
  const ys = points.map((p) => p.y)
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2
  const w = Math.max(44, Math.max(...xs) - Math.min(...xs) + 14)
  const h = Math.max(22, Math.max(...ys) - Math.min(...ys) + 12)
  const whole = Math.min(cam.width / (show.field.width + 8), cam.height / (show.field.depth + 14))
  // Nearly the whole field anyway: show it square on.
  if (Math.min(cam.width / w, cam.height / h) < whole * 1.15) return cam.fit()
  cam.frame([{ x: cx - w / 2, y: cy - h / 2 }, { x: cx + w / 2, y: cy + h / 2 }])
}

const mix = (a: number, b: number, u: number): number => a + (b - a) * u
const ease = (u: number): number => u * u * (3 - 2 * u)

function drawSet(ctx: CanvasRenderingContext2D, cam: ChartCamera, show: Show, dots: Dot[], set: SetPlan, progress: number, t: ChartTheme): void {
  drawField(ctx, cam, show.field, t, true)
  const u = ease(progress)
  const r = dotRadius(cam.scale)
  const layer = (list: Dot[], selected: boolean, labels: boolean): void => {
    const frame = new Float64Array(list.length * 3)
    list.forEach((d, i) => {
      const a = d.from ?? d.to!
      const b = d.to ?? d.from!
      frame[i * 3] = mix(a.x, b.x, u)
      frame[i * 3 + 1] = mix(a.y, b.y, u)
    })
    drawDots(ctx, cam, { frame, styles: list.map((d) => d.style), selected: selected ? new Set(list.keys()) : new Set(), flagged: new Map(), hover: -1, labels, names: false, facings: false }, t)
  }
  // Everyone who stays where they are steps back, so the change is what you see.
  ctx.globalAlpha = 0.38
  layer(dots.filter((d) => !d.moved && d.from && d.to), false, false)
  ctx.globalAlpha = 1

  const walkers = dots.filter((d) => d.moved && d.from && d.to)
  if (u > 0) {
    for (const d of walkers) {
      const a = cam.toScreen(d.from!)
      const b = cam.toScreen({ x: mix(d.from!.x, d.to!.x, u), y: mix(d.from!.y, d.to!.y, u) })
      ctx.globalAlpha = 0.55
      symbolPath(ctx, d.style.symbol, a.x, a.y, r * 0.8)
      ctx.strokeStyle = onGround(d.style.color, t.dark)
      ctx.lineWidth = 1.4
      ctx.stroke()
      ctx.globalAlpha = 1
      arrow(ctx, a, b, r, t)
    }
  }

  // Once someone has stepped into the spot, crossing it out would only smudge them.
  const taken = (p: Pt): boolean => u > 0.5 && dots.some((d) => d.moved && d.to && Math.hypot(d.to.x - p.x, d.to.y - p.y) < 0.5)
  const leaving = dots.filter((d) => d.moved && d.from && !d.to && !taken(d.from))
  for (const d of leaving) {
    const p = cam.toScreen(d.from!)
    ctx.globalAlpha = 1
    ctx.setLineDash(u > 0.5 ? [3, 2.5] : [])
    symbolPath(ctx, d.style.symbol, p.x, p.y, r)
    if (u <= 0.5) {
      ctx.fillStyle = onGround(d.style.color, t.dark)
      ctx.fill()
    }
    ctx.strokeStyle = onGround(d.style.color, t.dark)
    ctx.lineWidth = 1.5
    ctx.stroke()
    ctx.setLineDash([])
    ctx.beginPath()
    const k = r + 3
    ctx.moveTo(p.x - k, p.y - k)
    ctx.lineTo(p.x + k, p.y + k)
    ctx.moveTo(p.x + k, p.y - k)
    ctx.lineTo(p.x - k, p.y + k)
    ctx.strokeStyle = t.stop
    ctx.lineWidth = 2.25
    ctx.stroke()
    ctx.font = `700 ${Math.max(11, Math.min(14, cam.scale * 1.25))}px ${t.font}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    ctx.strokeStyle = t.chart
    ctx.lineWidth = 3
    ctx.strokeText(d.style.label, p.x, p.y - k - 4)
    ctx.fillStyle = t.stop
    ctx.fillText(d.style.label, p.x, p.y - k - 4)
  }

  if (u > 0.5)
    for (const g of set.gaps) {
      const p = cam.toScreen(g)
      ctx.beginPath()
      ctx.arc(p.x, p.y, r + 6, 0, Math.PI * 2)
      ctx.setLineDash([4, 3])
      ctx.strokeStyle = t.ink2
      ctx.lineWidth = 3.5
      ctx.stroke()
      ctx.strokeStyle = t.flag
      ctx.lineWidth = 2
      ctx.stroke()
      ctx.setLineDash([])
    }

  // Rings help find a few people; around fifty they only hide each other.
  layer(walkers, walkers.length <= 14, true)
  const arriving = dots.filter((d) => d.moved && !d.from)
  if (u > 0) {
    ctx.globalAlpha = u
    layer(arriving, true, true)
    ctx.globalAlpha = 1
  }
}

function arrow(ctx: CanvasRenderingContext2D, a: Pt, b: Pt, r: number, t: ChartTheme): void {
  const d = Math.hypot(b.x - a.x, b.y - a.y)
  // Too short to draw outside both dots: the ghost beside the dot already tells the story.
  if (d < r * 2 + 6) return
  const ux = (b.x - a.x) / d
  const uy = (b.y - a.y) / d
  const tip = { x: b.x - ux * (r + 6), y: b.y - uy * (r + 6) }
  ctx.beginPath()
  ctx.moveTo(a.x + ux * r, a.y + uy * r)
  ctx.lineTo(tip.x, tip.y)
  ctx.moveTo(tip.x - ux * 7 - uy * 4, tip.y - uy * 7 + ux * 4)
  ctx.lineTo(tip.x, tip.y)
  ctx.lineTo(tip.x - ux * 7 + uy * 4, tip.y - uy * 7 - ux * 4)
  ctx.strokeStyle = t.ink2
  ctx.lineWidth = 1.5
  ctx.stroke()
}
