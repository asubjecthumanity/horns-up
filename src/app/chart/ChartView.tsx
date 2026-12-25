import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { problemsInto } from '@core/checks'
import { coordinateOf, describeX, describeY } from '@core/coords'
import { LOOSE } from '@core/create'
import { formSpots } from '@core/forms'
import { rotate, smoothPath } from '@core/geometry'
import { compileShow, isGentle } from '@core/motion'
import { labelOf } from '@core/ops'
import type { Show } from '@core/types'
import { labelWords } from '@core/words'
import { atSet, useStore, type Store } from '@app/state/store'
import { chartCamera as cam } from './camera'
import { ChartController } from './controller'
import { drawDots, drawField, drawForm, drawGhosts, drawHandle, drawInk, drawProps, drawTravels, tracePath, type DotStyle } from './draw'
import { chartTheme } from './theme'
import { ChartMenu } from './ChartMenu'
import { ToolHint } from './ToolHint'
import './chart.css'

const styleCache = new WeakMap<Show['performers'], { sections: Show['sections']; styles: DotStyle[] }>()
export function dotStyles(show: Show): DotStyle[] {
  const hit = styleCache.get(show.performers)
  if (hit && hit.sections === show.sections) return hit.styles
  const by = new Map(show.sections.map((s) => [s.id, s]))
  const styles = show.performers.map((p): DotStyle => {
    const s = by.get(p.sectionId)
    return { color: s?.color ?? LOOSE.person, symbol: s?.symbol ?? 'circle', label: labelOf(show, p), name: p.name, vacant: !!p.vacant }
  })
  styleCache.set(show.performers, { sections: show.sections, styles })
  return styles
}

interface Readout { x: number; y: number; title: string; lines: string[] }

export function ChartView(): ReactNode {
  const host = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [readout, setReadout] = useState<Readout | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  /** Reached with the Tab key. Shortcuts must not light up the whole field, so :focus-visible is too eager. */
  const [tabbed, setTabbed] = useState(false)
  const engine = useMemo(() => ({ queued: 0, controller: null as ChartController | null }), [])

  useEffect(() => {
    const el = canvas.current!
    const box = host.current!
    const ctx = el.getContext('2d')!
    const backdrop = document.createElement('canvas')
    let backdropKey = ''

    const queue = (): void => {
      if (!engine.queued) engine.queued = requestAnimationFrame(paint)
    }

    const describe = (): void => {
      const s = useStore.getState()
      const c = engine.controller!
      if (!c.pointer || s.playing) return setReadout(null)
      const at = cam.toScreen(c.pointer)
      const words = c.draftWords()
      if (words) return setReadout({ x: at.x, y: at.y, title: words, lines: [] })
      if (c.hover < 0) return setReadout(null)
      const person = s.show.performers[c.hover]
      if (!person) return setReadout(null)
      const compiled = compileShow(s.show)
      const p = compiled.at(person.id, s.count)
      const spot = coordinateOf(p, s.show.field)
      const section = s.show.sections.find((x) => x.id === person.sectionId)
      const lines = [describeX(spot, s.show.field), describeY(spot)]
      const travel = compiled.travels(s.setIndex)[c.hover]
      if (s.setIndex > 0 && travel) {
        const v = 8 / travel.pace
        lines.push(travel.length < 0.05 ? 'Holds into this set' : `${v > 32 ? 'Tiny steps' : `${v.toFixed(1)} to 5`} into this set`)
      }
      setReadout({ x: at.x, y: at.y, title: `${labelOf(s.show, person)}  ${person.name ?? section?.name ?? ''}`, lines })
    }

    const controller = (engine.controller = new ChartController(cam, queue, describe))

    function paint(): void {
      engine.queued = 0
      const s = useStore.getState()
      if (!s.show) return
      const t = chartTheme()
      const dpr = window.devicePixelRatio || 1
      cam.setField(s.show.field)
      const w = Math.round(cam.width * dpr)
      const h = Math.round(cam.height * dpr)
      if (el.width !== w || el.height !== h) {
        el.width = w
        el.height = h
      }
      const key = `${cam.version}|${w}x${h}|${t.dark}|${s.overlays.grid}|${s.show.field.preset}|${s.show.field.width}|${s.show.field.depth}|${document.fonts.status}`
      if (key !== backdropKey) {
        backdrop.width = w
        backdrop.height = h
        const b = backdrop.getContext('2d')!
        b.setTransform(dpr, 0, 0, dpr, 0, 0)
        drawField(b, cam, s.show.field, t, s.overlays.grid)
        backdropKey = key
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.drawImage(backdrop, 0, 0)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      paintScene(ctx, s, controller)
      el.style.cursor = controller.cursor
    }

    const observer = new ResizeObserver(() => {
      cam.resize(box.clientWidth, box.clientHeight)
      queue()
    })
    observer.observe(box)
    cam.resize(box.clientWidth, box.clientHeight)
    void document.fonts.ready.then(queue)

    const theme = new MutationObserver(queue)
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    const stops = [
      cam.onChange(queue),
      useStore.subscribe((s, before) => {
        if (s.tool !== before.tool || s.formKind !== before.formKind || s.setIndex !== before.setIndex) controller.toolChanged()
        queue()
      }),
    ]

    const local = (e: { clientX: number; clientY: number }): [number, number] => {
      const r = el.getBoundingClientRect()
      return [e.clientX - r.left, e.clientY - r.top]
    }
    const move = (e: PointerEvent): void => controller.pointerMove(e, ...local(e))
    const up = (e: PointerEvent): void => controller.pointerUp(e)
    const wheel = (e: WheelEvent): void => {
      e.preventDefault()
      const [x, y] = local(e)
      // Pinches arrive as ctrl+wheel. A mouse wheel on Windows zooms, as it does in most drawing programs there.
      const notched = window.desk.platform !== 'darwin' && e.deltaX === 0 && Math.abs(e.deltaY) >= 50 && !e.shiftKey
      if (e.ctrlKey || e.metaKey || notched) cam.zoomBy(Math.exp(-e.deltaY * (notched && !e.ctrlKey ? 0.0016 : 0.01)), x, y)
      else cam.panBy(-(e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX), e.shiftKey && !e.deltaX ? 0 : -e.deltaY)
    }
    const key = (e: KeyboardEvent): void => {
      if (useStore.getState().dialog || document.querySelector('.pop') || (document.activeElement as HTMLElement | null)?.matches('input, textarea, select')) return
      if (e.key === 'Escape') controller.escape()
      if (e.key === 'Enter' && (controller.draft || document.activeElement === el || document.activeElement === document.body)) {
        e.preventDefault()
        controller.enter()
      }
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    el.addEventListener('wheel', wheel, { passive: false })
    window.addEventListener('keydown', key)
    queue()
    return () => {
      cancelAnimationFrame(engine.queued)
      engine.queued = 0
      observer.disconnect()
      theme.disconnect()
      stops.forEach((f) => f())
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      el.removeEventListener('wheel', wheel)
      window.removeEventListener('keydown', key)
    }
  }, [engine])

  const at = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = canvas.current!.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }
  const flip = readout && readout.x > cam.width - 260

  return (
    <div ref={host} className="chart" data-tabbed={tabbed}>
      <canvas
        ref={canvas}
        className="chart-canvas"
        role="application"
        aria-label="Field chart. Arrow keys move the selected performers; Alt with arrows steps through counts and sets."
        tabIndex={0}
        onFocus={(e) => setTabbed(e.target.matches(':focus-visible'))}
        onBlur={() => setTabbed(false)}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          e.currentTarget.focus({ preventScroll: true })
          setMenu(null)
          setTabbed(false)
          engine.controller?.pointerDown(e, ...at(e))
        }}
        onPointerLeave={() => engine.controller?.leave()}
        onDoubleClick={(e) => engine.controller?.doubleClick(...at(e))}
        onContextMenu={(e) => {
          e.preventDefault()
          if (engine.controller?.draft) return
          engine.controller?.chooseForMenu(...at(e))
          setMenu({ x: e.clientX, y: e.clientY })
        }}
      />
      <ToolHint />
      <Spoken />
      {readout && !menu && (
        <div className="chart-readout" style={{ left: flip ? undefined : readout.x + 18, right: flip ? cam.width - readout.x + 18 : undefined, top: Math.min(readout.y + 18, cam.height - 90) }}>
          <strong>{readout.title}</strong>
          {readout.lines.map((l) => <span key={l}>{l}</span>)}
        </div>
      )}
      {menu && <ChartMenu at={menu} onClose={() => setMenu(null)} />}
    </div>
  )
}

/** Says who is chosen and where they stand, for people who listen to the screen. */
function Spoken(): ReactNode {
  const show = useStore((s) => s.show)
  const ids = useStore((s) => s.selection)
  const setIndex = useStore((s) => s.setIndex)
  if (!ids.length) return <p className="visually-hidden" role="status" />
  const at = ids.length === 1 ? show.sets[setIndex]!.positions[ids[0]!] : undefined
  const spot = at && coordinateOf(at, show.field)
  return <p className="visually-hidden" role="status">{labelWords(show, ids)} selected{spot ? `. ${describeX(spot, show.field)}, ${describeY(spot)}` : ''}</p>
}

function paintScene(ctx: CanvasRenderingContext2D, s: Store, c: ChartController): void {
  const t = chartTheme()
  const { show, overlays } = s
  const compiled = compileShow(show)
  const styles = dotStyles(show)
  const set = show.sets[s.setIndex]!
  const parked = atSet(s) && !s.playing
  const chosen = new Set(s.selection.map((id) => compiled.indexOf.get(id)!))
  const travels = compiled.travels(s.setIndex)
  const drawing = c.draft?.kind === 'follow' || c.draft?.kind === 'gate' || ((s.tool === 'follow' || s.tool === 'gate') && s.selection.length > 0)

  if (overlays.ink && set.ink?.length) drawInk(ctx, cam, set.ink)
  drawProps(ctx, cam, show, compiled, s.count, s.setIndex, s.selectedPropId, t)

  const prev = show.sets[s.setIndex - 1]
  const next = show.sets[s.setIndex + 1]
  if ((overlays.ghostPrev || drawing) && prev && !s.playing) drawGhosts(ctx, cam, compiled.ids.map((id) => prev.positions[id]), styles, t)
  if (overlays.ghostNext && next && !s.playing) drawGhosts(ctx, cam, compiled.ids.map((id) => next.positions[id]), styles, t)

  if (overlays.paths && s.setIndex > 0 && !s.playing) {
    if (chosen.size && !overlays.stepHeat) drawTravels(ctx, cam, travels, styles, t, { only: chosen, heat: false, alpha: 0.85 })
    else drawTravels(ctx, cam, travels, styles, t, { only: null, heat: overlays.stepHeat, alpha: overlays.stepHeat ? 0.9 : 0.28 })
  }
  // Stops people make on the way in
  if (!s.playing)
    for (const m of set.moves) {
      if (m.kind !== 'waypoints') continue
      for (const id of m.performerIds) {
        if (!chosen.has(compiled.indexOf.get(id)!)) continue
        for (const stop of m.stops[id] ?? []) drawHandle(ctx, cam.toScreen(stop.at), t, true)
      }
    }

  if (parked && overlays.forms)
    for (const form of set.forms) drawForm(ctx, cam, form, t, form.id === s.selectedFormId ? 'selected' : form.id === c.hoverFormId ? 'hover' : 'idle')

  const flagged = new Map<number, 'stop' | 'look'>()
  if (overlays.problems && !s.playing)
    for (const p of problemsInto(show, s.setIndex))
      for (const id of p.performerIds) {
        const i = compiled.indexOf.get(id)!
        if (flagged.get(i) !== 'stop') flagged.set(i, p.level)
      }

  drawDots(ctx, cam, { frame: compiled.frame(s.count), styles, selected: chosen, flagged, hover: c.hover, labels: overlays.labels, names: overlays.names, facings: true }, t)

  const box = c.selectionBox()
  if (box) {
    const handles = c.boxHandles(box)
    const xs = handles.map((h) => h.x)
    const flat = handles.filter((h) => h.id !== 'turn').map((h) => h.y)
    ctx.strokeStyle = t.go
    ctx.lineWidth = 1
    ctx.setLineDash([4, 4])
    const [x0, x1] = [Math.min(...xs), Math.max(...xs)]
    const [y0, y1] = flat.length ? [Math.min(...flat), Math.max(...flat)] : [0, 0]
    if (x1 > x0 && y1 > y0) ctx.strokeRect(x0, y0, x1 - x0, y1 - y0)
    ctx.setLineDash([])
    for (const h of handles) drawHandle(ctx, h, t, h.id === 'turn')
  }

  const lead = c.leadSpot()
  if (lead) {
    ctx.strokeStyle = t.go
    ctx.lineWidth = 1
    for (const other of [c.guides.x, c.guides.y]) {
      if (!other) continue
      tracePath(ctx, cam, [lead, other])
      ctx.stroke()
    }
  }

  paintDraft(ctx, s, c)
}

function paintDraft(ctx: CanvasRenderingContext2D, s: Store, c: ChartController): void {
  const d = c.draft
  if (!d) return
  const t = chartTheme()
  ctx.strokeStyle = t.go
  ctx.fillStyle = t.go
  ctx.lineWidth = 1.5
  const dot = (x: number, y: number, r: number): void => {
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
  switch (d.kind) {
    case 'box':
    case 'prop': {
      const a = cam.toScreen(d.from)
      const b = cam.toScreen(d.to)
      ctx.globalAlpha = 0.1
      ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y)
      ctx.globalAlpha = 1
      ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y)
      break
    }
    case 'lasso':
      tracePath(ctx, cam, d.points)
      ctx.globalAlpha = 0.1
      ctx.fill()
      ctx.globalAlpha = 1
      ctx.stroke()
      break
    case 'form': {
      drawForm(ctx, cam, { ...d.form, slots: [] }, t, 'hover')
      for (const p of formSpots(d.form)) {
        const q = cam.toScreen(p)
        dot(q.x, q.y, 3.5)
      }
      if (d.form.kind === 'curve') for (const p of d.form.points.slice(0, -1)) drawHandle(ctx, cam.toScreen(p), t)
      break
    }
    case 'follow': {
      const line = [...d.route, d.cursor]
      tracePath(ctx, cam, isGentle(line) ? smoothPath(line) : line)
      ctx.lineWidth = 2.5
      ctx.stroke()
      for (const p of d.route) drawHandle(ctx, cam.toScreen(p), t)
      break
    }
    case 'gate': {
      const spots = c.startSpots()
      const pivot = cam.toScreen(d.pivot)
      for (const id of s.selection) {
        const q = cam.toScreen(rotate(spots[id]!, d.pivot, d.degrees))
        ctx.globalAlpha = 0.3
        ctx.beginPath()
        ctx.moveTo(pivot.x, pivot.y)
        ctx.lineTo(q.x, q.y)
        ctx.stroke()
        ctx.globalAlpha = 1
        dot(q.x, q.y, 4)
      }
      drawHandle(ctx, pivot, t, true)
      break
    }
    case 'measure': {
      tracePath(ctx, cam, [d.from, d.to])
      ctx.lineWidth = 2
      ctx.stroke()
      const a = cam.toScreen(d.from)
      const b = cam.toScreen(d.to)
      dot(a.x, a.y, 4)
      dot(b.x, b.y, 4)
      break
    }
    case 'ink':
      drawInk(ctx, cam, [{ color: LOOSE.pencil, width: 0.25, points: d.points }])
      break
  }
}

