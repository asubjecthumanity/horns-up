import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { describeX, describeY, coordinateOf } from '@core/coords'
import { compileShow } from '@core/motion'
import { labelOf } from '@core/ops'
import type { PerformerId, Show } from '@core/types'
import { ChartCamera } from '@app/chart/camera'
import { drawDots, drawField, drawForm, drawProps, drawTravels, type DotStyle } from '@app/chart/draw'
import { chartTheme } from '@app/chart/theme'

/** The field as it will be brought in, one set at a time. Point at a dot to read it back and compare it with the paper. */
export function Preview({ show, index, marked }: { show: Show; index: number; marked: PerformerId[] }): ReactNode {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const camera = useMemo(() => new ChartCamera(), [])
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [hover, setHover] = useState(-1)
  const set = show.sets[index]!

  useEffect(() => {
    const watch = new ResizeObserver(([entry]) => {
      const { width, height } = entry!.contentRect
      setSize({ width: Math.floor(width), height: Math.floor(height) })
    })
    watch.observe(box.current!)
    return () => watch.disconnect()
  }, [])

  const styles = useMemo((): DotStyle[] => {
    const sections = new Map(show.sections.map((s) => [s.id, s]))
    return show.performers.map((p) => {
      const section = sections.get(p.sectionId)!
      return { color: section.color, symbol: section.symbol, label: labelOf(show, p), name: p.name, vacant: false }
    })
  }, [show])

  useEffect(() => {
    const el = canvas.current!
    if (!size.width || !size.height) return
    const ratio = window.devicePixelRatio || 1
    el.width = Math.round(size.width * ratio)
    el.height = Math.round(size.height * ratio)
    camera.setField(show.field)
    camera.resize(size.width, size.height)
    camera.fit()
    const ctx = el.getContext('2d')!
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    const t = chartTheme()
    const compiled = compileShow(show)
    const frame = new Float64Array(show.performers.length * 3)
    show.performers.forEach((p, i) => {
      const at = set.positions[p.id]!
      frame.set([at.x, at.y, set.facings[p.id] ?? 0], i * 3)
    })
    const chosen = new Set(marked.map((id) => compiled.indexOf.get(id)!))
    drawField(ctx, camera, show.field, t, false)
    drawProps(ctx, camera, show, compiled, compiled.spans[index]!.arrive, index, null, t)
    for (const form of set.forms) drawForm(ctx, camera, form, t, 'idle')
    if (chosen.size && index) drawTravels(ctx, camera, compiled.travels(index), styles, t, { only: chosen, heat: false, alpha: 1 })
    drawDots(ctx, camera, { frame, styles, selected: chosen, flagged: new Map([...chosen].map((i) => [i, 'look'])), hover, labels: true, names: false, facings: false }, t)
  }, [show, set, index, marked, size, camera, styles, hover])

  const find = (x: number, y: number): number => {
    let best = -1
    let least = 12
    show.performers.forEach((p, i) => {
      const at = camera.toScreen(set.positions[p.id]!)
      const d = Math.hypot(at.x - x, at.y - y)
      if (d < least) [best, least] = [i, d]
    })
    return best
  }
  const about = show.performers[hover] ?? (marked.length === 1 ? show.performers.find((p) => p.id === marked[0]) : undefined)
  const dot = about && coordinateOf(set.positions[about.id]!, show.field)

  return (
    <figure className="imp-preview">
      <div ref={box} className="imp-field" onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect()
        setHover(find(e.clientX - r.left, e.clientY - r.top))
      }} onPointerLeave={() => setHover(-1)}>
        <canvas ref={canvas} role="img" aria-label={`Set ${set.name}: ${show.performers.length} performers on the field`} />
      </div>
      <figcaption className="imp-dot" aria-live="polite">
        {about && dot
          ? <><strong>{labelOf(show, about)}{about.name ? `, ${about.name}` : ''}</strong> {describeX(dot, show.field)}, {describeY(dot)}</>
          : 'Point at a dot, or pick a performer below, and compare a few with the paper.'}
      </figcaption>
    </figure>
  )
}
