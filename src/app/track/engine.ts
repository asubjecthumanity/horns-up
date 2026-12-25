/** Everything the pointer and the playhead do on the strip. React only shows what this asks for. */
import { problemsInto } from '@core/checks'
import { moveArrival, offTheRecording, pinCount, pushEdge } from '@core/counts'
import { compileShow } from '@core/motion'
import { bpmAt, countToTime, timeToCount } from '@core/music'
import { addSet, slideBoundary } from '@core/ops'
import type { Show } from '@core/types'
import { useStore, type Store } from '@app/state/store'
import {
  addFrame, cardHeight, frameSides, HEADER, leadFor, paintStrip, PINS_MOVE, PINS_SHOW, rowsFor, thumbOf, type Level, type Loudness, type Rows, type Scene,
} from './draw'
import { trackScale as scale } from './scale'
import { trackTheme } from './theme'
import { setWords } from './words'

export type Hit =
  | { kind: 'frame'; index: number; part: 'name' | 'flag' | 'picture' }
  | { kind: 'edge'; index: number; at: 'end' | 'arrive' }
  | { kind: 'add' }
  | { kind: 'letter'; count: number }
  | { kind: 'pin'; index: number }
  | { kind: 'time'; row: 'ruler' | 'wave' }
  | { kind: 'bar' }
  | { kind: 'none' }

export interface Tip { x: number; title: string; lines: string[] }

type Drag =
  | { kind: 'edge'; index: number; at: 'end' | 'arrive'; x: number; push: boolean; moved: boolean }
  | { kind: 'scrub'; x: number; moved: boolean; resume: boolean }
  | { kind: 'pin'; index: number; x: number; to: number; moved: boolean }
  | { kind: 'bar'; x: number; scroll: number }

/** Edges give way to clicks when frames are only a few pixels wide. */
const EDGE_REACH = 5
const EDGE_FRAME_MIN = 14

export class StripEngine {
  hover: Hit = { kind: 'none' }
  drag: Drag | null = null
  rows: Rows = rowsFor(172, false)
  /** Dragging an edge pushes later sets instead of taking counts from the next one. Shift does the opposite. */
  push = false
  loudness: Loudness | null = null
  duration = 0

  private height = 172
  private queued = 0
  private levels: Level[] = []
  private checking = 0
  private showId = ''
  private lastFrame = 0
  private touched = -Infinity
  private pointerX = 0
  private stops: (() => void)[] = []

  constructor(
    private canvas: HTMLCanvasElement,
    private playhead: HTMLElement,
    private tell: { tip: (tip: Tip | null) => void; rowsChanged: (rows: Rows) => void },
  ) {}

  start(): () => void {
    this.stops = [
      scale.onChange(this.queue),
      useStore.subscribe((s, before) => {
        if (!s.show) return
        if (s.show !== before.show) this.showChanged(s, before.show)
        if (s.setIndex !== before.setIndex || s.show !== before.show || s.loop !== before.loop) this.queue()
        if (s.count !== before.count || s.playing !== before.playing) this.moved(s, before)
      }),
    ]
    void document.fonts.ready.then(this.queue)
    this.showChanged(useStore.getState(), null)
    return () => {
      cancelAnimationFrame(this.queued)
      this.queued = 0
      cancelIdleCallback(this.checking)
      this.stops.forEach((stop) => stop())
    }
  }

  queue = (): void => {
    if (!this.queued) this.queued = requestAnimationFrame(this.paint)
  }

  resize(width: number, height: number): void {
    this.height = height
    this.layOut(width)
    this.queue()
  }
  setRecording(loudness: Loudness | null, duration: number): void {
    this.loudness = loudness
    this.duration = duration
    this.showChanged(useStore.getState(), null)
    this.layOut(scale.width)
    this.queue()
  }
  private layOut(width: number): void {
    const { show } = useStore.getState()
    this.rows = rowsFor(this.height, !!this.loudness)
    scale.measure(width, leadFor(show, this.rows))
    this.tell.rowsChanged(this.rows)
  }

  // ───────────────────────── Following the show

  private showChanged(s: Store, before: Show | null): void {
    const { show } = s
    const total = compileShow(show).total
    const letters = show.music.marks.at(-1)?.count ?? 0
    const recording = this.duration ? Math.ceil(timeToCount(show.music, this.duration)) : 0
    // A recording with no beats found yet can claim silly lengths; ten minutes at 240 is the most anyone marches.
    scale.setLength(total, Math.max(total, letters + (letters > total ? 8 : 0), Math.min(2400, recording)), show.id !== this.showId)
    this.showId = show.id
    if (!before || show.sets !== before.sets || show.performers !== before.performers || show.limits !== before.limits || show.field !== before.field || show.props !== before.props) this.check()
    this.queue()
  }

  private moved(s: Store, before: Store): void {
    const now = performance.now()
    if (s.playing) {
      if (!before.playing) this.touched = -Infinity
      // A gap in frames (the window was hidden) must not fling the strip.
      const dt = Math.min(0.1, (now - this.lastFrame) / 1000)
      if (now - this.touched > 2500) scale.follow(s.count, dt)
      this.lastFrame = now
    } else if (!this.drag && s.setIndex !== before.setIndex) this.reveal(s)
    this.placePlayhead(s.count)
  }
  private reveal(s: Store): void {
    const span = compileShow(s.show).spans[s.setIndex]
    if (span) scale.reveal(span.start, Math.max(span.end, s.count))
  }

  /** Walks through the sets while the window is idle: checking 300 people for collisions takes a moment each. */
  private check(): void {
    cancelIdleCallback(this.checking)
    let i = 0
    const next: Level[] = []
    const work = (deadline: IdleDeadline): void => {
      const s = useStore.getState()
      if (!s.show) return
      if (s.playing || s.gesture) return void (this.checking = requestIdleCallback(work, { timeout: 4000 }))
      const { show } = s
      while (i < show.sets.length) {
        const found = problemsInto(show, i)
        next[i++] = found.some((p) => p.level === 'stop') ? 'stop' : found.length ? 'look' : null
        if (deadline.timeRemaining() < 4) break
      }
      if (i < show.sets.length) this.checking = requestIdleCallback(work)
      else {
        this.levels = next
        this.queue()
      }
    }
    this.checking = requestIdleCallback(work)
  }

  // ───────────────────────── Painting

  private paint = (): void => {
    this.queued = 0
    const s = useStore.getState()
    if (!s.show) return
    const dpr = window.devicePixelRatio || 1
    const w = Math.round(scale.width * dpr)
    const h = Math.round(this.height * dpr)
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w
      this.canvas.height = h
    }
    const ctx = this.canvas.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    paintStrip(ctx, this.scene(s))
    if (this.drag?.kind === 'pin') this.paintPinDrag(ctx, this.drag)
    this.placePlayhead(s.count)
  }

  private scene(s: Store): Scene {
    const { hover, drag } = this
    const edge = drag?.kind === 'edge' ? drag : hover.kind === 'edge' ? { index: hover.index, at: hover.at, push: this.pushes(false) } : null
    return {
      show: s.show,
      spans: compileShow(s.show).spans,
      scale,
      rows: this.rows,
      height: this.height,
      t: trackTheme(),
      current: s.setIndex,
      frame: !drag && hover.kind === 'frame' ? hover.index : null,
      edge,
      pin: drag?.kind === 'pin' ? drag.index : hover.kind === 'pin' ? hover.index : null,
      addHover: hover.kind === 'add',
      barHover: hover.kind === 'bar' || drag?.kind === 'bar',
      levels: this.levels,
      loop: s.loop,
      loudness: this.loudness,
      duration: this.duration,
    }
  }

  private placePlayhead(count: number): void {
    const x = scale.x(count)
    this.playhead.style.transform = `translateX(${x}px)`
    this.playhead.style.visibility = x < -8 || x > scale.width + 8 ? 'hidden' : 'visible'
  }

  private paintPinDrag(ctx: CanvasRenderingContext2D, drag: Extract<Drag, { kind: 'pin' }>): void {
    const { top, height } = this.rows.wave
    const t = trackTheme()
    ctx.strokeStyle = ctx.fillStyle = t.go
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(drag.to, top)
    ctx.lineTo(drag.to, top + height)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(drag.to, top + 5, 5, 0, Math.PI * 2)
    ctx.fill()
  }

  // ───────────────────────── Finding things

  hitAt(x: number, y: number): Hit {
    const { rows } = this
    const { show } = useStore.getState()
    const { spans } = compileShow(show)
    if (y >= rows.bar.top - 1) return scale.maxScroll > 0 ? { kind: 'bar' } : { kind: 'none' }
    if (y >= rows.wave.top) {
      if (this.loudness && scale.scale >= PINS_SHOW) {
        const index = show.music.anchors.findIndex((a) => Math.abs(scale.x(a.count) - x) < 5)
        if (index >= 0 && (scale.scale >= PINS_MOVE || y < rows.wave.top + 10)) return { kind: 'pin', index }
      }
      return { kind: 'time', row: 'wave' }
    }
    if (y >= rows.ruler.top) {
      const mark = y < rows.ruler.top + 18 && show.music.marks.find((m) => x >= scale.x(m.count) - 1 && x <= scale.x(m.count) + Math.max(16, m.label.length * 7 + 9))
      return mark ? { kind: 'letter', count: mark.count } : { kind: 'time', row: 'ruler' }
    }
    const [addX, addWidth] = addFrame(scale)
    let index = -1
    for (let i = 0; i < spans.length; i++) {
      const [left, right] = frameSides({ spans, scale }, i)
      const wide = right - left
      if (wide >= EDGE_FRAME_MIN && Math.abs(x - right) <= Math.min(EDGE_REACH, wide / 5)) return { kind: 'edge', index: i, at: 'end' }
      const { arrive, end } = spans[i]!
      if (i > 0 && end > arrive && wide > 40 && Math.abs(x - scale.x(arrive)) <= 4) return { kind: 'edge', index: i, at: 'arrive' }
      if (x >= left && x < right) index = i
    }
    if (index < 0) return x >= addX && x <= addX + addWidth ? { kind: 'add' } : { kind: 'none' }
    if (y > rows.frames.top + HEADER) {
      const [left, right] = frameSides({ spans, scale }, index)
      return { kind: 'frame', index, part: this.levels[index] && right - left < 40 && y < rows.frames.top + HEADER + 16 ? 'flag' : 'picture' }
    }
    return { kind: 'frame', index, part: this.levels[index] && this.onFlag(index, x) ? 'flag' : 'name' }
  }
  private onFlag(index: number, x: number): boolean {
    const { show } = useStore.getState()
    const [left] = frameSides({ spans: compileShow(show).spans, scale }, index)
    const ctx = this.canvas.getContext('2d')!
    const set = show.sets[index]!
    ctx.font = `${set.subset ? 560 : 720} ${set.subset ? 12 : 13.5}px ${trackTheme().font}`
    const at = Math.max(left + 1, 0) + 12 + ctx.measureText(set.name).width
    return x >= at - 3 && x <= at + 12
  }

  /** Where a set's name is drawn, for the box that renames it. */
  nameBox(index: number): { left: number; top: number; width: number } {
    const [left, right] = frameSides({ spans: compileShow(useStore.getState().show).spans, scale }, index)
    const x = Math.max(4, Math.min(scale.width - 90, left + 1))
    return { left: x, top: this.rows.frames.top - 1, width: Math.max(72, Math.min(140, right - x - 2)) }
  }
  pictureTall = (): number => cardHeight(this.rows)

  get cursor(): string {
    const kind = this.drag?.kind ?? this.hover.kind
    return kind === 'edge' ? 'col-resize' : kind === 'pin' ? 'ew-resize' : kind === 'frame' || kind === 'add' || kind === 'letter' ? 'pointer' : 'default'
  }

  // ───────────────────────── Pointer

  private pushes(shift: boolean): boolean {
    return this.push !== shift
  }

  /** Returns what was pressed, so React can open menus and rename boxes. */
  pointerDown(x: number, y: number, shift: boolean): Hit {
    const hit = this.hitAt(x, y)
    const s = useStore.getState()
    this.tell.tip(null)
    this.pointerX = x
    switch (hit.kind) {
      case 'edge': {
        const last = hit.index === s.show.sets.length - 1
        if (s.playing) s.setUi({ playing: false })
        scale.hold()
        s.beginGesture(hit.at === 'arrive' ? 'Change hold' : 'Change counts')
        this.drag = { kind: 'edge', index: hit.index, at: hit.at, x, push: last || this.pushes(shift), moved: false }
        break
      }
      case 'bar': {
        const [thumb, width] = thumbOf(scale)
        // Pressing beside the thumb jumps there first, then drags.
        if (x < thumb || x > thumb + width) scale.scrollTo(((x - width / 2) / (scale.width - width)) * scale.maxScroll)
        this.drag = { kind: 'bar', x, scroll: scale.scroll }
        break
      }
      case 'pin':
        if (scale.scale >= PINS_MOVE) {
          this.drag = { kind: 'pin', index: hit.index, x, to: x, moved: false }
          break
        }
        this.scrubFrom(x, s)
        break
      case 'time':
      case 'letter':
        this.scrubFrom(x, s)
        break
      case 'frame':
        s.goToSet(hit.index)
        if (hit.part === 'flag') s.setUi({ panel: 'check', panelOpen: true })
        break
      case 'add': {
        const last = s.show.sets.length - 1
        s.apply('Add set', (show) => addSet(show, last, show.sets[last]!.counts || 16))
        useStore.getState().goToSet(last + 1)
        break
      }
    }
    this.queue()
    return hit
  }

  private scrubFrom(x: number, s: Store): void {
    this.drag = { kind: 'scrub', x, moved: false, resume: s.playing }
    if (s.playing) s.setUi({ playing: false })
    s.goToCount(Math.round(scale.countAt(x)))
    requestAnimationFrame(this.scrubPastEdge)
  }

  /** Holding the playhead against the side of the strip keeps scrolling. */
  private scrubPastEdge = (): void => {
    if (this.drag?.kind !== 'scrub') return
    const near = 28
    const x = this.pointerX
    const by = x < near ? x - near : x > scale.width - near ? x - (scale.width - near) : 0
    if (by && this.drag.moved && scale.maxScroll) {
      scale.panBy(Math.max(-24, Math.min(24, by * 0.6)))
      useStore.getState().goToCount(scale.countAt(x))
    }
    requestAnimationFrame(this.scrubPastEdge)
  }

  pointerMove(x: number, y: number, shift: boolean): void {
    this.pointerX = x
    const { drag } = this
    if (!drag) {
      const hit = this.hitAt(x, y)
      const same = JSON.stringify(hit) === JSON.stringify(this.hover)
      this.hover = hit
      if (!same) {
        this.queue()
        this.describe(x)
      }
      return
    }
    if ('moved' in drag && Math.abs(x - drag.x) >= 3) drag.moved = true
    if (drag.kind === 'bar') {
      const [, width] = thumbOf(scale)
      scale.scrollTo(drag.scroll + ((x - drag.x) / Math.max(1, scale.width - width)) * scale.maxScroll)
      this.touched = performance.now()
    } else if (drag.kind === 'scrub') {
      if (drag.moved) useStore.getState().goToCount(scale.countAt(x))
    } else if (drag.kind === 'pin') {
      drag.to = x
      this.queue()
    } else if (drag.moved) this.dragEdge(drag, x, shift)
  }

  private dragEdge(drag: Extract<Drag, { kind: 'edge' }>, x: number, shift: boolean): void {
    const s = useStore.getState()
    const base = s.gesture?.base
    if (!base) return
    const last = drag.index === base.sets.length - 1
    drag.push = last || this.pushes(shift)
    const by = Math.round((x - drag.x) / scale.scale)
    const { index } = drag
    s.previewGesture((show) =>
      drag.at === 'arrive' ? moveArrival(show, index, show.sets[index]!.counts + by) : drag.push ? pushEdge(show, index, by) : slideBoundary(show, index, by),
    )
    const now = useStore.getState().show
    const [was, is, next] = [base.sets[index]!, now.sets[index]!, now.sets[index + 1]]
    const length = (set: typeof is): string => (set.hold ? `${set.counts} counts, hold ${set.hold}` : `${set.counts} counts`)
    const slid = is.counts + is.hold - was.counts - was.hold
    this.tell.tip({
      x,
      title: `Set ${is.name}: ${index === 0 ? `hold ${is.hold}` : length(is)}`,
      lines: drag.at === 'arrive' || !next ? [] : drag.push ? [slid ? `Later sets move ${Math.abs(slid)} ${slid > 0 ? 'later' : 'earlier'}` : 'Later sets stay'] : [`Set ${next.name}: ${length(next)}`],
    })
  }

  pointerUp(): void {
    const { drag } = this
    this.drag = null
    const s = useStore.getState()
    if (drag?.kind === 'edge') {
      s.endGesture()
      this.tell.tip(null)
    }
    if (drag?.kind === 'scrub') {
      s.goToCount(Math.round(s.count))
      if (drag.resume) s.setUi({ playing: true })
    }
    if (drag?.kind === 'pin' && drag.moved) {
      const anchor = s.show.music.anchors[drag.index]!
      const time = countToTime(s.show.music, scale.countAt(drag.to))
      const { total } = scale
      s.apply('Move sync point', (show) => ({ ...show, music: pinCount(show.music, anchor.count, time, total) }))
    }
    this.hover = { kind: 'none' }
    this.queue()
  }

  cancel(): boolean {
    if (!this.drag) return false
    if (this.drag.kind === 'edge') useStore.getState().cancelGesture()
    this.drag = null
    this.tell.tip(null)
    this.queue()
    return true
  }

  leave(): void {
    if (this.drag) return
    this.hover = { kind: 'none' }
    this.tell.tip(null)
    this.queue()
  }

  wheel(e: WheelEvent, x: number): void {
    e.preventDefault()
    this.touched = performance.now()
    this.tell.tip(null)
    if (e.ctrlKey || e.metaKey) return scale.zoomBy(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.01), x)
    scale.panBy(Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY)
  }

  private describe(x: number): void {
    const s = useStore.getState()
    const { hover } = this
    if (s.playing) return this.tell.tip(null)
    if (hover.kind === 'frame') {
      const [title, ...lines] = setWords(s.show, hover.index)
      return this.tell.tip({ x, title: title!, lines })
    }
    if (hover.kind === 'edge') {
      const { sets } = s.show
      const last = hover.index === sets.length - 1
      const name = sets[hover.index]!.name
      if (hover.at === 'arrive') return this.tell.tip({ x, title: `Set ${name} arrives here`, lines: ['Drag to trade counts between the move and the hold'] })
      const push = last || this.pushes(false)
      return this.tell.tip({
        x,
        title: push ? `Change the counts of set ${name}` : `Between set ${name} and set ${sets[hover.index + 1]!.name}`,
        lines: last ? [] : push ? ['Later sets move along. Hold Shift to leave them where they are'] : ['Later sets stay where they are. Hold Shift to push them along'],
      })
    }
    if (hover.kind === 'pin') {
      const a = s.show.music.anchors[hover.index]!
      const wait = offTheRecording(bpmAt(s.show.music, a.count + 1e-4)) === 'cut'
      const title = wait ? 'The recording plays music here that was cut' : `Count ${Math.round(a.count)} falls at ${a.time.toFixed(2)} s`
      return this.tell.tip({ x, title, lines: scale.scale >= PINS_MOVE ? ['Drag the pin to where you hear that count'] : [] })
    }
    if (hover.kind === 'add') return this.tell.tip({ x, title: 'Add a set', lines: [] })
    this.tell.tip(null)
  }
}
