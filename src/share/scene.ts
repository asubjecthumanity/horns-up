/**
 * The moving picture behind video, pictures and their previews: the chart or the stands at any count, at any size,
 * with a strip underneath that says which set and count it is. The strip has its own space, so it never hides anyone.
 */
import { ChartCamera } from '@app/chart/camera'
import { dotStyles } from '@app/chart/ChartView'
import { dotRadius, drawDots, drawField, drawInk, drawProps, drawTravels, type DotStyle } from '@app/chart/draw'
import type { ChartTheme } from '@app/chart/theme'
import type { CameraPreset, Mood, StandsEngine } from '@app/stands/StandsEngine'
import { compileShow, setIndexAt, type Compiled, type SetSpan } from '@core/motion'
import type { Media, PerformerId, Pt, Show } from '@core/types'
import { setFacts, type SetFacts } from './words'

export interface SceneOptions {
  view: 'chart' | 'stands'
  /** Pixels, the strip included. */
  width: number
  height: number
  strip: boolean
  /** Chart */
  ground: 'day' | 'lot'
  labels: boolean
  paths: boolean
  ink: boolean
  /** Close in on where the band goes between these counts, or show the whole field. */
  around: { from: number; to: number } | null
  /** Stands */
  camera: Exclude<CameraPreset, 'free'>
  eyes: PerformerId | null
  mood: Mood
}

export interface Scene {
  canvas: HTMLCanvasElement
  /** The moment a set lands is also the moment the next one begins. Pass `setIndex` to mean the one that landed. */
  draw: (count: number, setIndex?: number) => void
  dispose: () => void
}

/** Everything is laid out on a sheet this tall, then scaled up, so words are as easy to read at 720 as at 2160. */
const SHEET = 540
const STRIP = 46

const TOKENS: Record<Exclude<keyof ChartTheme, 'dark' | 'font'>, string> = {
  chart: '--chart', out: '--chart-out', line: '--chart-line', lineStrong: '--chart-line-strong', grid: '--chart-grid', grid4: '--chart-grid-4',
  number: '--chart-number', dotInk: '--chart-dot-ink', select: '--chart-select', ink: '--ink', ink2: '--ink-2', paper: '--paper', panel: '--panel',
  go: '--go', now: '--now', flag: '--flag', stop: '--stop',
}
/** Either ground, whichever one the window itself is using. */
export function themeOf(ground: 'day' | 'lot'): ChartTheme {
  const probe = document.createElement('div')
  probe.dataset.theme = ground
  document.body.append(probe)
  const css = getComputedStyle(probe)
  const colors = Object.fromEntries(Object.entries(TOKENS).map(([k, token]) => [k, css.getPropertyValue(token).trim()]))
  probe.remove()
  return { ...(colors as Record<keyof typeof TOKENS, string>), dark: ground === 'lot', font: "'Atkinson Hyperlegible Next Variable', system-ui, sans-serif" }
}

/** "Count 5 of 8": the count being marched at this moment, from 1. */
export function countWords(span: SetSpan, set: SetFacts, count: number): string {
  const holding = set.hold > 0 && count >= span.arrive - 1e-6
  const [from, of] = holding ? [span.arrive, set.hold] : [span.start, set.counts]
  if (!of) return 'Opening set'
  return `${holding ? 'Hold' : 'Count'} ${Math.min(of, Math.floor(count - from + 1e-6) + 1)} of ${of}`
}

/** For a still of a set: how long the move into it is. */
const lengthWords = ({ counts, hold }: SetFacts): string => (counts ? `${counts} ${counts === 1 ? 'count' : 'counts'}${hold ? `, hold ${hold}` : ''}` : hold ? `Hold ${hold}` : 'Opening set')

export async function openScene(show: Show, media: Media, opts: SceneOptions): Promise<Scene> {
  const canvas = document.createElement('canvas')
  canvas.width = opts.width
  canvas.height = opts.height
  const ctx = canvas.getContext('2d', { alpha: false })!
  const k = opts.height / SHEET
  const wide = opts.width / k
  const tall = SHEET - (opts.strip ? STRIP : 0)
  const compiled = compileShow(show)
  const sets = setFacts(show, compiled)
  const theme = themeOf(opts.view === 'stands' ? (opts.mood === 'night' ? 'lot' : 'day') : opts.ground)
  await Promise.all([560, 700, 800].map((weight) => document.fonts.load(`${weight} 20px ${theme.font}`)))

  const picture = opts.view === 'chart' ? chartPicture(show, compiled, theme, opts, wide, tall) : await standsPicture(show, media, compiled, opts, Math.round(tall * k))
  return {
    canvas,
    draw(count, setIndex) {
      const at = Math.max(0, Math.min(compiled.total, count))
      const index = setIndex ?? setIndexAt(compiled.spans, at)
      ctx.setTransform(k, 0, 0, k, 0, 0)
      picture.draw(ctx, at, index, k)
      if (opts.strip) drawStrip(ctx, show, sets[index]!, setIndex === undefined ? countWords(compiled.spans[index]!, sets[index]!, at) : lengthWords(sets[index]!), theme, wide, tall)
    },
    dispose: () => picture.dispose?.(),
  }
}

interface Picture {
  draw: (ctx: CanvasRenderingContext2D, count: number, setIndex: number, k: number) => void
  dispose?: () => void
}

function drawStrip(ctx: CanvasRenderingContext2D, show: Show, set: SetFacts, words: string, t: ChartTheme, wide: number, top: number): void {
  ctx.fillStyle = t.panel
  ctx.fillRect(0, top, wide, STRIP)
  ctx.fillStyle = t.line
  ctx.fillRect(0, top, wide, 1)
  const base = top + 32
  const put = (text: string, x: number, size: number, weight: number, color: string): number => {
    ctx.font = `${weight} ${size}px ${t.font}`
    ctx.fillStyle = color
    ctx.fillText(text, x, base)
    return x + ctx.measureText(text).width
  }
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  let x = put(set.name, 18, 34, 800, t.now) + 16
  x = Math.max(x, 76)
  const end = put(words, x, 20, 700, t.ink)
  // A fixed place unless the words need more, so nothing shuffles sideways as the numbers change.
  x = Math.max(x + 158, end + 20)
  for (const mark of set.marks) {
    ctx.font = `800 16px ${t.font}`
    const w = Math.max(22, ctx.measureText(mark).width + 10)
    ctx.strokeStyle = t.ink
    ctx.lineWidth = 1.5
    ctx.strokeRect(x, base - 17, w, 22)
    ctx.textAlign = 'center'
    put(mark, x + w / 2, 16, 800, t.ink)
    ctx.textAlign = 'left'
    x += w + 10
  }
  if (set.bars) x = put(`${/[–:]/.test(set.bars) ? 'Bars' : 'Bar'} ${set.bars}`, x, 17, 560, t.ink2) + 24
  ctx.textAlign = 'right'
  ctx.font = `560 17px ${t.font}`
  let title = [show.title, show.ensemble].filter(Boolean).join(', ')
  if (x + ctx.measureText(title).width > wide - 18) title = show.title
  if (x + ctx.measureText(title).width <= wide - 18) put(title, wide - 18, 17, 560, t.ink2)
}

// ───────────────────────── The chart

function chartPicture(show: Show, compiled: Compiled, theme: ChartTheme, opts: SceneOptions, wide: number, tall: number): Picture {
  const cam = new ChartCamera()
  cam.width = wide
  cam.height = tall
  cam.setField(show.field)
  if (opts.around) cam.frame(corners(compiled, opts.around))
  const styles = dotStyles(show)
  const layer = { styles, selected: new Set<number>(), flagged: new Map<number, 'stop' | 'look'>(), hover: -1, labels: false, names: false, facings: true }

  // The field never changes, so it is drawn once.
  let ground: HTMLCanvasElement | null = null
  const places = new Map<number, Int8Array>()
  return {
    draw(ctx, count, index, k) {
      if (!ground) {
        ground = document.createElement('canvas')
        ground.width = Math.round(wide * k)
        ground.height = Math.round(tall * k)
        const g = ground.getContext('2d')!
        g.scale(k, k)
        drawField(g, cam, show.field, theme, false)
      }
      ctx.drawImage(ground, 0, 0, wide, tall)
      ctx.save()
      ctx.beginPath()
      ctx.rect(0, 0, wide, tall)
      ctx.clip()
      const set = show.sets[index]!
      if (opts.ink && set.ink?.length) drawInk(ctx, cam, set.ink)
      drawProps(ctx, cam, show, compiled, count, index, null, theme)
      if (opts.paths && index > 0) drawTravels(ctx, cam, compiled.travels(index), styles, theme, { only: null, heat: false, alpha: 0.4 })
      const frame = compiled.frame(count)
      drawDots(ctx, cam, { ...layer, frame }, theme)
      if (opts.labels) {
        ctx.font = `640 ${LABEL}px ${theme.font}`
        let side = places.get(index)
        if (!side) places.set(index, (side = labelSides(ctx, cam, compiled.frame(compiled.spans[index]!.arrive), styles)))
        drawLabels(ctx, cam, frame, styles, side, theme)
      }
      ctx.restore()
    },
  }
}

/** The corners of everywhere anyone stands between two counts. */
function corners(compiled: Compiled, { from, to }: { from: number; to: number }): Pt[] {
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity]
  for (let count = from; ; count = Math.min(to, count + 1)) {
    const frame = compiled.frame(count)
    for (let i = 0; i < frame.length; i += 3) {
      x0 = Math.min(x0, frame[i]!)
      x1 = Math.max(x1, frame[i]!)
      y0 = Math.min(y0, frame[i + 1]!)
      y1 = Math.max(y1, frame[i + 1]!)
    }
    if (count >= to) break
  }
  return Number.isFinite(x0) ? [{ x: x0, y: y0 }, { x: x1, y: y1 }] : []
}

const LABEL = 10.5
/**
 * Above, below or left out, decided once for each set from where everyone ends up. Deciding again on every frame, as
 * the editor does, would make labels jump about in a video.
 */
function labelSides(ctx: CanvasRenderingContext2D, cam: ChartCamera, frame: Float64Array, styles: DotStyle[]): Int8Array {
  const taken: [number, number, number, number][] = []
  const out = new Int8Array(styles.length)
  const reach = dotRadius(cam.scale) + 2.5
  styles.forEach((s, i) => {
    const p = cam.toScreen({ x: frame[i * 3]!, y: frame[i * 3 + 1]! })
    const half = ctx.measureText(s.label).width / 2 + 0.5
    for (const side of [-1, 1]) {
      const base = side < 0 ? p.y - reach : p.y + reach + LABEL * 0.72
      const box: [number, number, number, number] = [p.x - half, base - LABEL * 0.72, p.x + half, base]
      if (taken.some((q) => box[0] < q[2] && box[2] > q[0] && box[1] < q[3] && box[3] > q[1])) continue
      taken.push(box)
      out[i] = side
      break
    }
  })
  return out
}
function drawLabels(ctx: CanvasRenderingContext2D, cam: ChartCamera, frame: Float64Array, styles: DotStyle[], sides: Int8Array, t: ChartTheme): void {
  const reach = dotRadius(cam.scale) + 2.5
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = t.chart
  ctx.fillStyle = t.ink
  ctx.lineWidth = 2.5
  styles.forEach((s, i) => {
    if (!sides[i]) return
    const p = cam.toScreen({ x: frame[i * 3]!, y: frame[i * 3 + 1]! })
    const y = sides[i]! < 0 ? p.y - reach : p.y + reach + LABEL * 0.72
    ctx.strokeText(s.label, p.x, y)
    ctx.fillText(s.label, p.x, y)
  })
}

// ───────────────────────── The stands

async function standsPicture(show: Show, media: Media, compiled: Compiled, opts: SceneOptions, height: number): Promise<Picture> {
  // Three.js is large, and most people who open the export window want paper.
  const { StandsEngine: Engine } = await import('@app/stands/StandsEngine')
  const canvas = document.createElement('canvas')
  let engine: StandsEngine
  try {
    engine = new Engine(canvas, { preserveDrawingBuffer: true })
  } catch {
    throw new Error('This computer could not start the 3D view. Choose the chart instead.')
  }
  engine.resize(opts.width, height)
  engine.setMood(opts.mood)
  engine.setCamera(opts.camera, opts.eyes ?? undefined)
  engine.setShowDots(opts.labels)
  engine.setShow(show, media)
  await engine.ready()
  return {
    draw(ctx, count) {
      engine.setFrame(compiled.frame(count), count)
      engine.render()
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.drawImage(canvas, 0, 0)
      ctx.setTransform(opts.height / SHEET, 0, 0, opts.height / SHEET, 0, 0)
    },
    dispose: () => engine.dispose(),
  }
}
