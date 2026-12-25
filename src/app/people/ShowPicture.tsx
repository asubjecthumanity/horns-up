import { useEffect, useRef, type MouseEvent, type ReactNode } from 'react'
import { labelOf } from '@core/ops'
import type { PerformerId, Pt, Show } from '@core/types'
import { ChartCamera } from '@app/chart/camera'
import { dotStyles } from '@app/chart/ChartView'
import { drawDots, drawField } from '@app/chart/draw'
import { chartTheme } from '@app/chart/theme'
import { useSettings } from '@app/state/settings'
import './people.css'

/** One set, drawn to fill its box. With `onPick`, people can be pointed at; pair it with a field that does the same from the keyboard. */
export function ShowPicture({ show, setIndex = 0, labels = false, label, onPick }: { show: Show; setIndex?: number; labels?: boolean; label: string; onPick?: (id: PerformerId) => void }): ReactNode {
  const host = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const hover = useRef(-1)
  const cam = useRef(new ChartCamera()).current
  const theme = useSettings((s) => s.theme)
  const people = show.performers.filter((p) => !p.vacant)

  const paint = (): void => {
    const el = canvas.current!
    const ctx = el.getContext('2d')!
    const dpr = window.devicePixelRatio || 1
    el.width = Math.round(cam.width * dpr)
    el.height = Math.round(cam.height * dpr)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    const t = chartTheme()
    drawField(ctx, cam, show.field, t, false)
    const at = show.sets[setIndex]!.positions
    const frame = new Float64Array(people.length * 3)
    people.forEach((p, i) => {
      frame[i * 3] = at[p.id]!.x
      frame[i * 3 + 1] = at[p.id]!.y
    })
    const styles = new Map(dotStyles(show).map((s, i) => [show.performers[i]!.id, s]))
    drawDots(ctx, cam, { frame, styles: people.map((p) => styles.get(p.id)!), selected: hover.current < 0 ? new Set() : new Set([hover.current]), flagged: new Map(), hover: hover.current, labels, names: false, facings: false }, t)
  }
  const latest = useRef(paint)
  latest.current = paint
  useEffect(() => {
    const el = host.current!
    const fit = new ResizeObserver(() => {
      cam.resize(el.clientWidth, el.clientHeight)
      cam.setField(show.field)
      cam.fit()
      latest.current()
    })
    fit.observe(el)
    return () => fit.disconnect()
  }, [cam, show.field])
  useEffect(() => {
    // The page swaps its colours after React has rendered.
    const t = window.setTimeout(() => latest.current(), 0)
    return () => window.clearTimeout(t)
  }, [theme, setIndex, show])

  const nearest = (e: MouseEvent): number => {
    const r = host.current!.getBoundingClientRect()
    const mouse: Pt = { x: e.clientX - r.left, y: e.clientY - r.top }
    let best = -1
    let near = 18
    people.forEach((p, i) => {
      const s = cam.toScreen(show.sets[setIndex]!.positions[p.id]!)
      const d = Math.hypot(s.x - mouse.x, s.y - mouse.y)
      if (d < near) [near, best] = [d, i]
    })
    return best
  }
  return (
    <div
      ref={host}
      className="show-picture"
      data-pick={!!onPick}
      onPointerMove={onPick && ((e) => {
        const i = nearest(e)
        if (i === hover.current) return
        hover.current = i
        host.current!.title = i < 0 ? '' : [labelOf(show, people[i]!), people[i]!.name].filter(Boolean).join(' ')
        paint()
      })}
      onPointerLeave={onPick && (() => {
        hover.current = -1
        paint()
      })}
      onClick={onPick && ((e) => {
        const i = nearest(e)
        if (i >= 0) onPick(people[i]!.id)
      })}
    >
      <canvas ref={canvas} role="img" aria-label={label} />
    </div>
  )
}
