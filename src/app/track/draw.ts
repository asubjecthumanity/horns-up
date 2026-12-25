/** Paints the strip: frames, bars, waveform. Nothing here changes state; it is handed everything it needs. */
import { offTheRecording } from '@core/counts'
import type { SetSpan } from '@core/motion'
import { bpmAt, countsPerMeasure, countToTime, measureLines, type MeasureLine } from '@core/music'
import type { Music, Show } from '@core/types'
import { pictureAspect, pictureOf } from './picture'
import type { TrackScale } from './scale'
import type { TrackTheme } from './theme'

type Ctx = CanvasRenderingContext2D
export interface Row { top: number; height: number }
export interface Rows { frames: Row; ruler: Row; wave: Row; bar: Row }

export const HEADER = 19
/** Narrower than this, a frame shows only its name. */
const PICTURE_MIN = 40
/** Pixels per count from which sync pins show, and from which they can be dragged with any precision. */
export const PINS_SHOW = 3
export const PINS_MOVE = 10

export function rowsFor(height: number, hasRecording: boolean): Rows {
  const bar = 9
  const ruler = 34
  const rest = height - bar - ruler - 4
  const wave = hasRecording ? Math.max(24, Math.min(96, Math.round(rest * 0.32))) : 26
  const frames = rest - wave
  return {
    frames: { top: 4, height: frames },
    ruler: { top: 4 + frames, height: ruler },
    wave: { top: 4 + frames + ruler, height: wave },
    bar: { top: height - bar, height: bar },
  }
}

export const cardHeight = (rows: Rows): number => rows.frames.height - HEADER - 9
export const leadFor = (show: Show, rows: Rows): number => Math.round(Math.max(48, Math.min(170, cardHeight(rows) * pictureAspect(show.field) + 14)))

/** Loudest and quietest sample between two moments of the recording, from -1 to 1. */
export type Loudness = (from: number, to: number) => readonly [number, number]

export type Level = 'stop' | 'look' | null

export interface Scene {
  show: Show
  spans: SetSpan[]
  scale: TrackScale
  rows: Rows
  height: number
  t: TrackTheme
  current: number
  /** Under the pointer, or being dragged. */
  frame: number | null
  edge: { index: number; at: 'end' | 'arrive'; push: boolean } | null
  pin: number | null
  addHover: boolean
  barHover: boolean
  levels: Level[]
  loop: boolean
  loudness: Loudness | null
  duration: number
}

/** Left and right side of a set's frame. The opening set also gets the room before count 0. */
export const frameSides = (s: Pick<Scene, 'spans' | 'scale'>, i: number): [number, number] => {
  const span = s.spans[i]!
  return [i === 0 ? s.scale.x(0) - s.scale.lead + 6 : s.scale.x(span.start), s.scale.x(span.end)]
}

export function paintStrip(ctx: Ctx, s: Scene): void {
  const { scale, rows, t } = s
  const w = scale.width
  ctx.fillStyle = t.sunk
  ctx.fillRect(0, 0, w, s.height)
  ctx.fillStyle = t.panel
  ctx.fillRect(0, rows.ruler.top, w, rows.ruler.height)
  paintFrames(ctx, s)
  paintRuler(ctx, s)
  if (s.loudness) paintWave(ctx, s, s.loudness)
  // Past the last set there is music but no drill yet.
  const over = scale.x(scale.total)
  if (scale.end > scale.total && over < w) {
    ctx.globalAlpha = 0.45
    ctx.fillStyle = t.sunk
    ctx.fillRect(Math.max(0, over), rows.ruler.top, w, rows.ruler.height + rows.wave.height)
    ctx.globalAlpha = 1
  }
  if (scale.maxScroll > 0) {
    const [x, width] = thumbOf(scale)
    ctx.fillStyle = s.barHover ? t.edge : t.rule
    ctx.beginPath()
    ctx.roundRect(x, rows.bar.top + 2, width, 5, 2.5)
    ctx.fill()
  }
}

export function thumbOf(scale: TrackScale): [x: number, width: number] {
  const width = Math.max(28, (scale.width * scale.width) / scale.contentWidth)
  return [(scale.scroll / scale.maxScroll) * (scale.width - width), width]
}

// ───────────────────────── Frames

function paintFrames(ctx: Ctx, s: Scene): void {
  const { scale, rows, t, show, spans } = s
  const { top } = rows.frames
  const height = rows.frames.height - 3
  const cardH = cardHeight(rows)
  const aspect = pictureAspect(show.field)
  ctx.textBaseline = 'middle'
  for (let i = 0; i < spans.length; i++) {
    const [left, right] = frameSides(s, i)
    if (right < 0) continue
    if (left > scale.width) break
    const set = show.sets[i]!
    const now = i === s.current
    const x = left + 1
    const width = Math.max(1, right - left - 2)
    const holdX = set.hold ? Math.max(x, scale.x(spans[i]!.arrive)) : x + width
    const round = Math.min(4, width / 3)

    ctx.save()
    ctx.beginPath()
    ctx.roundRect(x, top, width, height, round)
    ctx.fillStyle = t.panel
    ctx.fill()
    ctx.clip()
    if (now) {
      ctx.fillStyle = t.nowSoft
      ctx.fillRect(x, top, width, width < PICTURE_MIN ? height : HEADER)
    }
    if (set.hold) paintHold(ctx, t, holdX, top, x + width - holdX, height)

    // Long frames keep their name and picture in view while they scroll past.
    const inner = Math.max(x, Math.min(0, x + width - 60))
    ctx.textAlign = 'left'
    if (width >= PICTURE_MIN) {
      // The picture belongs to the move; it only leans into the hold when the move is too short to show it.
      const wide = Math.min(width - 6, cardH * aspect, Math.max(holdX - x - 6, 0.6 * cardH * aspect))
      const tall = wide / aspect
      if (cardH >= 14) {
        const cx = Math.min(Math.max(x + 3, inner + 3), x + width - wide - 3)
        const cy = top + HEADER + (cardH - tall) / 2 + 2
        ctx.drawImage(pictureOf(show, set, wide, tall, t), cx, cy, wide, tall)
        ctx.strokeStyle = t.rule
        ctx.lineWidth = 1
        ctx.strokeRect(cx - 0.5, cy - 0.5, wide + 1, tall + 1)
        paintNote(ctx, t, set.notes[0]?.text, cx + wide + 8, top + HEADER + 2, Math.min(holdX, x + width) - (cx + wide + 16), cardH)
      }
      paintHeader(ctx, s, i, inner + 6, x + width - 5, holdX)
    } else paintNarrow(ctx, s, i, x, width, height)
    ctx.restore()

    ctx.strokeStyle = now ? t.now : s.frame === i ? t.edge : t.rule
    ctx.lineWidth = now ? 2 : 1
    ctx.beginPath()
    if (width > 3) ctx.roundRect(x + (now ? 1 : 0.5), top + (now ? 1 : 0.5), width - (now ? 2 : 1), height - (now ? 2 : 1), round)
    else ctx.rect(x, top, 1, height)
    ctx.stroke()
  }
  paintAdd(ctx, s, height)
  paintEdge(ctx, s, height)
}

/** Standing still looks different from moving: a hatched stretch, like the shaded bars on a count sheet. */
function paintHold(ctx: Ctx, t: TrackTheme, x: number, top: number, width: number, height: number): void {
  ctx.fillStyle = t.sunk
  ctx.fillRect(x, top, width, height)
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, top + HEADER, width, height - HEADER)
  ctx.clip()
  ctx.strokeStyle = t.rule
  ctx.lineWidth = 1
  ctx.beginPath()
  // Tied to the canvas, not to the frame, so the lines of neighbouring holds agree while scrolling.
  const from = Math.max(0, x) - height
  for (let a = from - (from % 6); a < Math.min(x + width, 4000); a += 6) {
    ctx.moveTo(a, top + height)
    ctx.lineTo(a + height, top)
  }
  ctx.stroke()
  ctx.restore()
  ctx.strokeStyle = t.edge
  ctx.beginPath()
  ctx.moveTo(Math.round(x) + 0.5, top)
  ctx.lineTo(Math.round(x) + 0.5, top + height)
  ctx.stroke()
}

function paintHeader(ctx: Ctx, s: Scene, i: number, x: number, right: number, holdX: number): void {
  const { t, show } = s
  const set = show.sets[i]!
  const y = s.rows.frames.top + HEADER / 2 + 1.5
  ctx.font = `${set.subset ? 560 : 720} ${set.subset ? 12 : 13.5}px ${t.font}`
  ctx.fillStyle = i === s.current ? t.nowInk : t.ink
  const name = fitText(ctx, set.name, right - x)
  ctx.fillText(name, x, y)
  let at = x + ctx.measureText(name).width + 6
  const level = s.levels[i]
  if (level && at + 9 <= right) {
    paintFlag(ctx, t, at, y, level)
    at += 14
  }
  ctx.font = `480 11px ${t.font}`
  ctx.fillStyle = i === s.current ? t.nowInk : t.ink2
  ctx.textAlign = 'right'
  const put = (text: string, end: number, from: number): boolean => {
    if (end - ctx.measureText(text).width < from) return false
    ctx.fillText(text, end, y)
    return true
  }
  if (set.hold) {
    // Each number stands over its own part; the hatching says which one is the hold.
    const room = holdX + 5
    if (put(`hold ${set.hold}`, right, Math.max(room, at)) || put(String(set.hold), right, Math.max(room, at))) {
      if (i > 0) put(String(set.counts), holdX - 5, at)
    } else put(i === 0 ? String(set.hold) : `${set.counts} + ${set.hold}`, holdX - 4, at)
  } else if (i > 0) put(String(set.counts), right, at)
  ctx.textAlign = 'left'
}

function paintNarrow(ctx: Ctx, s: Scene, i: number, x: number, width: number, height: number): void {
  const { t, show } = s
  const set = show.sets[i]!
  const { top } = s.rows.frames
  const middle = x + width / 2
  ctx.textAlign = 'center'
  ctx.font = `${set.subset ? 560 : 700} ${width < 18 ? 11 : 13}px ${t.font}`
  ctx.fillStyle = i === s.current ? t.nowInk : t.ink
  const fits = ctx.measureText(set.name).width <= width - 1
  if (fits) ctx.fillText(set.name, middle, top + HEADER / 2 + 2)
  if (height > 44 && i > 0) {
    ctx.font = `480 11px ${t.font}`
    ctx.fillStyle = t.ink2
    const counts = String(set.counts + set.hold)
    if (ctx.measureText(counts).width <= width - 2) ctx.fillText(counts, middle, top + height - 10)
  }
  const level = s.levels[i]
  if (level && width >= 7) paintFlag(ctx, t, middle - 3.5, top + HEADER + 8, level)
  ctx.textAlign = 'left'
}

/** A penalty flag. Impossible moves get the red edge. */
function paintFlag(ctx: Ctx, t: TrackTheme, x: number, y: number, level: 'stop' | 'look'): void {
  ctx.beginPath()
  ctx.moveTo(x, y - 5.5)
  ctx.lineTo(x + 8.5, y - 2)
  ctx.lineTo(x, y + 1.5)
  ctx.closePath()
  ctx.fillStyle = t.flag
  ctx.fill()
  ctx.strokeStyle = level === 'stop' ? t.stop : t.ink
  ctx.lineWidth = level === 'stop' ? 1.6 : 0.8
  ctx.lineJoin = 'round'
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(x, y - 6)
  ctx.lineTo(x, y + 5.5)
  ctx.stroke()
}

function paintNote(ctx: Ctx, t: TrackTheme, text: string | undefined, x: number, top: number, width: number, height: number): void {
  if (!text || width < 56 || height < 14) return
  ctx.font = `430 12px ${t.font}`
  ctx.fillStyle = t.ink2
  wrapText(ctx, text, width, Math.max(1, Math.floor(height / 15))).forEach((line, k) => ctx.fillText(line, x, top + 9 + k * 15))
}

function paintAdd(ctx: Ctx, s: Scene, height: number): void {
  const { t, scale } = s
  const [x, width] = addFrame(scale)
  if (x > scale.width || x + width < 0) return
  const { top } = s.rows.frames
  ctx.fillStyle = s.addHover ? t.goSoft : t.sunk
  ctx.strokeStyle = s.addHover ? t.go : t.edge
  ctx.lineWidth = 1
  ctx.setLineDash([4, 3])
  ctx.beginPath()
  ctx.roundRect(x + 0.5, top + 0.5, width - 1, height - 1, 4)
  ctx.fill()
  ctx.stroke()
  ctx.setLineDash([])
  ctx.strokeStyle = s.addHover ? t.go : t.ink2
  ctx.lineWidth = 1.8
  const cx = x + width / 2
  const cy = top + height / 2
  ctx.beginPath()
  ctx.moveTo(cx - 6, cy)
  ctx.lineTo(cx + 6, cy)
  ctx.moveTo(cx, cy - 6)
  ctx.lineTo(cx, cy + 6)
  ctx.stroke()
  if (s.show.sets.length === 1) {
    ctx.font = `440 12px ${t.font}`
    ctx.fillStyle = t.ink2
    ctx.fillText('Add the next set here, or open the count sheet to type them all.', x + width + 12, cy)
  }
}
export const addFrame = (scale: TrackScale): [x: number, width: number] => [scale.x(scale.total) + 5, 48]

function paintEdge(ctx: Ctx, s: Scene, height: number): void {
  if (!s.edge) return
  const { t, spans, scale } = s
  const span = spans[s.edge.index]
  if (!span) return
  const x = scale.x(s.edge.at === 'end' ? span.end : span.arrive)
  const { top } = s.rows.frames
  ctx.fillStyle = t.go
  ctx.fillRect(x - 1.5, top, 3, height)
  // One arrow each way: the neighbour gives or takes. Arrows after the line: everything later moves.
  const y = top + height / 2
  ctx.beginPath()
  const arrow = (from: number, way: 1 | -1): void => {
    ctx.moveTo(from, y - 4.5)
    ctx.lineTo(from + way * 5, y)
    ctx.lineTo(from, y + 4.5)
    ctx.closePath()
  }
  if (s.edge.push && s.edge.at === 'end') [4, 9, 14].forEach((d) => arrow(x + d, 1))
  else {
    arrow(x + 4, 1)
    arrow(x - 4, -1)
  }
  ctx.fill()
}

// ───────────────────────── Bars, letters and tempo

const barCache = new WeakMap<Music, { end: number; lines: MeasureLine[] }>()
export function barsOf(music: Music, end: number): MeasureLine[] {
  const hit = barCache.get(music)
  if (hit && hit.end === end) return hit.lines
  const lines = measureLines(music, end)
  barCache.set(music, { end, lines })
  return lines
}

function paintRuler(ctx: Ctx, s: Scene): void {
  const { scale, t, show } = s
  const { top, height } = s.rows.ruler
  const bottom = top + height
  const w = scale.width
  const px = scale.scale
  if (s.loop) {
    const span = s.spans[s.current]!
    ctx.fillStyle = t.goSoft
    ctx.fillRect(scale.x(span.start), top, scale.x(span.end) - scale.x(span.start), height)
  }
  const bars = barsOf(show.music, scale.end)
  const usual = countsPerMeasure(bars[0] ?? { beats: 4, unit: 4 }) * px
  const step = [1, 2, 4, 8, 16, 32, 64, 128].find((n) => n * usual >= 30) ?? 256
  const from = scale.countAt(-60)
  const to = scale.countAt(w)

  if (px >= 5) {
    ctx.strokeStyle = t.rule
    ctx.lineWidth = 1
    ctx.beginPath()
    for (let c = Math.max(0, Math.ceil(from)); c <= Math.min(scale.end, to); c++) {
      const x = Math.round(scale.x(c)) + 0.5
      ctx.moveTo(x, bottom - 5)
      ctx.lineTo(x, bottom)
    }
    ctx.stroke()
  }

  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.font = `500 11px ${t.font}`
  const thin = usual < 5
  ctx.strokeStyle = t.edge
  ctx.lineWidth = 1
  ctx.beginPath()
  for (const bar of bars) {
    if (bar.count < from || bar.count > to) continue
    const labelled = (bar.measure - 1) % step === 0
    if (thin && !labelled) continue
    const x = Math.round(scale.x(bar.count)) + 0.5
    ctx.moveTo(x, labelled ? bottom - 17 : bottom - 11)
    ctx.lineTo(x, bottom)
  }
  ctx.stroke()
  const numberY = bottom - 11
  let clear = -Infinity
  for (const bar of bars) {
    if (bar.count < from || bar.count > to || (bar.measure - 1) % step) continue
    const x = scale.x(bar.count) + 4
    if (x < clear) continue
    ctx.fillStyle = t.ink2
    const number = bar.measure === 0 ? 'pickup' : String(bar.measure)
    ctx.fillText(number, x, numberY)
    clear = x + ctx.measureText(number).width + 5
    if (bar.newMeter && step === 1) {
      const meter = `${bar.beats}/${bar.unit}`
      if (usual > ctx.measureText(meter).width + clear - x + 8) {
        ctx.fillStyle = t.ink
        ctx.fillText(meter, clear, numberY)
        clear += ctx.measureText(meter).width + 5
      }
    }
  }
  if (px >= 24) {
    ctx.fillStyle = t.ink3
    ctx.textAlign = 'center'
    for (const [k, bar] of bars.entries()) {
      const next = bars[k + 1]?.count ?? scale.end
      if (next < from || bar.count > to) continue
      for (let c = bar.count + 1; c < next; c++) ctx.fillText(String(c - bar.count + 1), scale.x(c), numberY)
    }
    ctx.textAlign = 'left'
  }

  // Letters sit above the numbers, the way they sit above the staff.
  const y = top + 9
  let free = -Infinity
  for (const mark of show.music.marks) {
    const x = Math.round(scale.x(mark.count))
    if (x > w + 20) break
    ctx.font = `700 11px ${t.font}`
    const label = fitText(ctx, mark.label, 120)
    const width = Math.max(15, ctx.measureText(label).width + 8)
    if (x + width < 0 || x < free) continue
    ctx.fillStyle = t.paper
    ctx.strokeStyle = t.ink
    ctx.fillRect(x + 0.5, y - 7.5, width, 15)
    ctx.strokeRect(x + 0.5, y - 7.5, width, 15)
    ctx.fillStyle = t.ink
    ctx.textAlign = 'center'
    ctx.fillText(label, x + 0.5 + width / 2, y + 0.5)
    ctx.textAlign = 'left'
    free = x + width + 3
  }
  if (show.music.anchors.length < 2) paintTempo(ctx, s, y)
}

/** Written tempo changes, where a letter leaves room for them. With a mapped recording the recording sets the tempo. */
function paintTempo(ctx: Ctx, s: Scene, y: number): void {
  const { scale, t, show } = s
  ctx.font = `480 11px ${t.font}`
  ctx.fillStyle = t.ink2
  let free = -Infinity
  const boxes = show.music.marks.map((m): [number, number] => [scale.x(m.count) - 4, scale.x(m.count) + Math.max(15, m.label.length * 8 + 8) + 4])
  for (const [i, e] of show.music.tempo.entries()) {
    const text = e.ramp ? `${Math.round(e.bpm)} to ${Math.round(show.music.tempo[i + 1]?.bpm ?? e.bpm)}` : `${Math.round(e.bpm)} bpm`
    const width = ctx.measureText(text).width
    let x = scale.x(e.count) + 4
    const box = boxes.find(([a, b]) => x + width > a && x < b)
    if (box) x = box[1]
    if (x < free || x > scale.width || boxes.some(([a, b]) => x + width > a && x < b)) continue
    ctx.fillText(text, x, y + 0.5)
    free = x + width + 8
  }
}

// ───────────────────────── The recording

function paintWave(ctx: Ctx, s: Scene, loudness: Loudness): void {
  const { scale, t, show } = s
  const { top, height } = s.rows.wave
  const { music } = show
  const middle = top + height / 2
  const reach = height / 2 - 2
  const from = Math.max(0, scale.x(0) - scale.lead)
  const to = Math.min(scale.width, scale.x(scale.end) + 40)
  ctx.fillStyle = t.edge
  ctx.beginPath()
  let time = countToTime(music, scale.countAt(from))
  for (let x = from; x < to; x++) {
    const next = countToTime(music, scale.countAt(x + 1))
    if (next > 0 && time < s.duration) {
      const [low, high] = loudness(Math.max(0, time), Math.min(s.duration, next))
      const up = Math.max(0.5, high * reach)
      const down = Math.max(0.5, -low * reach)
      ctx.rect(x, middle - up, 1, up + down)
    }
    time = next
  }
  ctx.fill()

  paintGaps(ctx, s, top, height)
  if (scale.scale < PINS_SHOW) return
  for (const [i, a] of music.anchors.entries()) {
    const x = scale.x(a.count)
    if (x < -8 || x > scale.width + 8) continue
    const hot = s.pin === i
    ctx.strokeStyle = ctx.fillStyle = hot ? t.go : t.ink2
    ctx.lineWidth = hot ? 2 : 1
    ctx.beginPath()
    ctx.moveTo(x, top + 6)
    ctx.lineTo(x, top + height)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(x, top + 4, hot ? 4.5 : 3, 0, Math.PI * 2)
    ctx.fill()
  }
}

/** Counts that were added after the recording was made: the waveform has nothing to show there. */
function paintGaps(ctx: Ctx, s: Scene, top: number, height: number): void {
  const { scale, t, show } = s
  const { anchors } = show.music
  for (let i = 1; i < anchors.length; i++) {
    const a = anchors[i - 1]!
    const b = anchors[i]!
    if (offTheRecording((60 * (b.count - a.count)) / (b.time - a.time)) !== 'missing') continue
    const x = scale.x(a.count)
    const width = scale.x(b.count) - x
    if (x > scale.width || x + width < 0) continue
    ctx.fillStyle = t.sunk
    ctx.fillRect(x, top, width, height)
    ctx.font = `480 11px ${t.font}`
    ctx.fillStyle = t.ink2
    const text = 'not in the recording'
    if (ctx.measureText(text).width < width - 10) ctx.fillText(text, x + 6, top + height / 2)
  }
}

/** Seconds a set lasts, move and hold. */
export const secondsOf = (music: Music, span: SetSpan): number => countToTime(music, span.end) - countToTime(music, span.start)
export const tempoAt = (music: Music, count: number): number | null => {
  const bpm = bpmAt(music, count)
  return offTheRecording(bpm) ? null : bpm
}

// ───────────────────────── Text that has to fit

const wraps = new Map<string, string[]>()
function wrapText(ctx: Ctx, text: string, width: number, lines: number): string[] {
  const key = `${Math.floor(width / 4)}|${lines}|${text}`
  const hit = wraps.get(key)
  if (hit) return hit
  const out: string[] = []
  let line = ''
  for (const word of text.split(/\s+/)) {
    const longer = line ? `${line} ${word}` : word
    if (!line || ctx.measureText(longer).width <= width) line = longer
    else {
      out.push(line)
      line = word
    }
  }
  out.push(line)
  const shown = out.slice(0, lines)
  if (out.length > lines) shown[lines - 1] += '…'
  const fitted = shown.map((l) => fitText(ctx, l, width))
  // Zooming asks for many widths; the ones on screen are remade in a moment.
  if (wraps.size > 2000) wraps.clear()
  wraps.set(key, fitted)
  return fitted
}

function fitText(ctx: Ctx, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text
  let n = text.length
  while (n > 1 && ctx.measureText(`${text.slice(0, n)}…`).width > width) n--
  return `${text.slice(0, n)}…`
}
