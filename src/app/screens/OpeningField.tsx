import { useEffect, useRef, type ReactNode } from 'react'
import { FIELD_PRESETS } from '@core/field'
import { ChartCamera } from '@app/chart/camera'
import { drawField, symbolPath } from '@app/chart/draw'
import { chartTheme, onGround } from '@app/chart/theme'
import { useSettings } from '@app/state/settings'
import { script, SCRIPT_HEIGHT, SCRIPT_TAIL, SCRIPT_WIDTH } from './script'

const MARCH = 2600
/** The band marches on once per launch. Coming back from a show, the name already stands there. */
let marched = false

export interface Ground { /** Pixels from the top of the window to the front sideline. */ sideline: number; left: number; width: number }

/** The window's floor: a football field from the stands, with the name of the program on it. */
export function OpeningField({ onLayout }: { onLayout: (g: Ground) => void }): ReactNode {
  const canvas = useRef<HTMLCanvasElement>(null)
  const theme = useSettings((s) => s.theme)
  const redraw = useRef<() => void>(() => undefined)
  const layout = useRef(onLayout)
  layout.current = onLayout

  useEffect(() => {
    const el = canvas.current!
    const cam = new ChartCamera()
    const field = FIELD_PRESETS.highSchool
    const word = script()
    const ground = document.createElement('canvas')
    let k = 1
    let base = 0
    // Distance still to march. Zero is the finished word.
    let left = 0
    let frame = 0

    const fit = (): void => {
      const w = el.clientWidth
      const h = el.clientHeight
      const dpr = window.devicePixelRatio || 1
      const sideline = Math.round(Math.max(h * 0.44, Math.min(h * 0.62, h - 300)))
      const width = Math.min(w * 0.8, ((sideline * 0.5) / SCRIPT_HEIGHT) * SCRIPT_WIDTH)
      cam.width = w
      cam.height = h
      // The word is 128 steps wide, from one 10 to the other, however big the window is.
      cam.scale = width / 128
      cam.cx = 0
      cam.cy = (sideline - h / 2) / cam.scale
      k = 128 / SCRIPT_WIDTH
      const deep = Math.min(field.depth, sideline / cam.scale)
      // The tail counts too, or it lands on the yard numbers.
      base = Math.max(18, deep * 0.53 - ((SCRIPT_HEIGHT - SCRIPT_TAIL) * k) / 2)
      for (const c of [el, ground]) {
        c.width = Math.round(w * dpr)
        c.height = Math.round(h * dpr)
      }
      floor()
      layout.current({ sideline, left: (w - width) / 2, width })
    }
    const floor = (): void => {
      const ctx = ground.getContext('2d')!
      const dpr = window.devicePixelRatio || 1
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      drawField(ctx, cam, field, chartTheme(), false)
      paint()
    }
    const paint = (): void => {
      const ctx = el.getContext('2d')!
      const dpr = window.devicePixelRatio || 1
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.drawImage(ground, 0, 0)
      if (!word) return
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const t = chartTheme()
      const r = Math.max(2.5, cam.scale * 0.6)
      for (const p of word.people) {
        const at = word.at(p.s - left)
        const s = cam.toScreen({ x: (at.x - SCRIPT_WIDTH / 2) * k, y: base - at.y * k })
        if (s.x < -20) continue
        symbolPath(ctx, p.symbol, s.x, s.y, r)
        ctx.fillStyle = onGround(p.color, t.dark)
        ctx.fill()
      }
    }
    redraw.current = floor

    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (word && !marched && !still) {
      marched = true
      left = word.length
      let start = 0
      const step = (now: number): void => {
        start ||= now
        const u = Math.min(1, (now - start) / MARCH)
        // A steady march that only slows for the last few steps, the way a file halts.
        const v = u < 0.8 ? u * 1.111 : 1 - 2.778 * (1 - u) ** 2
        left = word.length * (1 - v)
        paint()
        frame = u < 1 ? requestAnimationFrame(step) : 0
      }
      frame = requestAnimationFrame(step)
    }
    const size = new ResizeObserver(fit)
    size.observe(el)
    return () => {
      size.disconnect()
      cancelAnimationFrame(frame)
      // Development mounts everything twice; an interrupted march gets another go.
      if (frame) marched = false
    }
  }, [])
  useEffect(() => {
    // The page swaps its colours after React has rendered.
    const t = window.setTimeout(() => redraw.current(), 0)
    return () => window.clearTimeout(t)
  }, [theme])

  return <canvas ref={canvas} className="ss-field" aria-hidden="true" />
}
