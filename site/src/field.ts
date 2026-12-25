/** The field at the top of the page. Scrolling is counting: the band marches as far as the page has been read. */
import { ChartCamera } from '@app/chart/camera'
import { drawField, symbolPath } from '@app/chart/draw'
import { themeOf } from '@app/chart/theme'
import { script, SCRIPT_WIDTH } from '@app/screens/script'
import { FIELD_PRESETS } from '@core/field'
import type { Pt } from '@core/types'
import { NAME_LINE, type Sets } from './name'
import data from './sets.json'

const sets = data as unknown as Sets
const MARCH = 2600
const COUNTS = 16
/** Steps of field that must always show, front to back. */
const DEPTH = 62
/** Where in a section the march ends, where the second thing starts, and where that ends. */
const ARRIVE = 0.42
const AGAIN = 0.52
const DONE = 0.8

const clamp = (v: number): number => Math.max(0, Math.min(1, v))
const mix = (a: number, b: number, k: number): number => a + (b - a) * k

export function startField(root: HTMLElement): void {
  const canvas = root.querySelector('canvas')!
  const steps = [...document.querySelectorAll<HTMLElement>('.set')]
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const field = FIELD_PRESETS.highSchool
  const theme = themeOf(document.documentElement, false)
  const cam = new ChartCamera()
  const ground = document.createElement('canvas')
  const word = script()!
  const k = 128 / SCRIPT_WIDTH
  const n = sets.color.length
  const spot = (picture: number, i: number): Pt => ({ x: sets.spots[picture]![i * 2]! / 10, y: sets.spots[picture]![i * 2 + 1]! / 10 })

  /** How far down the page, as section number plus how much of it has been read. Zero is the name. */
  let want = 0
  let now = 0
  let entering = still ? 0 : word.length
  let entered = 0
  let frame = 0

  const fit = (): void => {
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    const dpr = Math.min(3, window.devicePixelRatio || 1)
    cam.width = w
    cam.height = h
    cam.scale = Math.min((w * (w < 700 ? 0.92 : 0.8)) / 128, h / DEPTH)
    // The text below hangs from the ten-yard line.
    document.documentElement.style.setProperty('--edge', `${Math.max(20, Math.round((w - cam.scale * 128) / 2))}px`)
    cam.cx = 0
    cam.cy = h / 2 / cam.scale - 0.4
    for (const c of [canvas, ground]) {
      c.width = Math.round(w * dpr)
      c.height = Math.round(h * dpr)
    }
    const ctx = ground.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    drawField(ctx, cam, field, theme, false)
    read()
    now = want
    paint()
  }

  const read = (): void => {
    const line = root.getBoundingClientRect().bottom
    want = 0
    steps.forEach((el, i) => {
      const r = el.getBoundingClientRect()
      const through = clamp((window.innerHeight - r.top) / r.height)
      if (r.top < window.innerHeight && r.bottom > line) want = Math.max(want, i + through)
      else if (r.bottom <= line) want = Math.max(want, i + 1)
    })
    wake()
  }

  const paint = (): void => {
    const ctx = canvas.getContext('2d')!
    const dpr = canvas.width / canvas.clientWidth
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.drawImage(ground, 0, 0)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    const r = Math.max(cam.scale < 4 ? 1.9 : 2.5, cam.scale * 0.6)

    const section = Math.min(steps.length - 1, Math.floor(now))
    const part = now >= steps.length ? 1 : now - section
    const walk = still ? 1 : clamp(part / ARRIVE)
    const extra = still ? (part > AGAIN ? 1 : 0) : clamp((part - AGAIN) / (DONE - AGAIN))
    // Pictures: the name, flat arcs, deep arcs, diamonds, ranks, ranks closed up.
    const from = [0, 2, 3][section]!
    const to = [1, 3, 4][section]!
    const shown = (i: number): Pt => {
      if (now <= 0) {
        if (!entering) return spot(0, i)
        const at = word.at(sets.stroke[i]! - entering)
        return { x: (at.x - SCRIPT_WIDTH / 2) * k, y: NAME_LINE - at.y * k }
      }
      const [a, b] = [spot(from, i), spot(to, i)]
      if (extra && section !== 1) {
        const c = spot(section ? 5 : 2, i)
        const e = section ? clamp((extra - 0.5) / 0.4) : extra
        // Everyone stays on the arc while it is pulled, so the bend changes and nothing slides.
        return { x: mix(b.x, c.x, e), y: mix(b.y, c.y, e) }
      }
      return { x: mix(a.x, b.x, walk), y: mix(a.y, b.y, walk) }
    }

    if (now > 0 && section === 1 && walk > 0) {
      // The paths the app draws: who goes where, before anyone has moved.
      ctx.lineWidth = 1
      ctx.globalAlpha = 0.34 * (1 - clamp((part - 0.7) / 0.2))
      for (let i = 0; i < n; i++) {
        const [p, q] = [cam.toScreen(spot(from, i)), cam.toScreen(spot(to, i))]
        ctx.strokeStyle = sets.color[i]!
        ctx.beginPath()
        ctx.moveTo(p.x, p.y)
        ctx.lineTo(q.x, q.y)
        ctx.stroke()
      }
      ctx.globalAlpha = 1
    }

    const leaving = now > 0 && section === 2 ? extra : 0
    for (let i = 0; i < n; i++) {
      const p = cam.toScreen(shown(i))
      if (i === sets.leaver && leaving) {
        if (leaving < 0.9) {
          const hole = cam.toScreen(spot(4, i))
          ctx.globalAlpha = 1 - clamp((leaving - 0.5) / 0.4)
          ctx.lineWidth = Math.max(2, r * 0.42)
          ctx.strokeStyle = theme.flag
          ctx.fillStyle = theme.flag
          ctx.beginPath()
          ctx.arc(hole.x, hole.y, r * 2.4, 0, Math.PI * 2)
          ctx.fill()
          ctx.globalAlpha = 1 - clamp(leaving / 0.3)
        } else continue
      }
      symbolPath(ctx, sets.symbol[i]!, p.x, p.y, r)
      ctx.fillStyle = sets.color[i]!
      ctx.fill()
      ctx.globalAlpha = 1
    }

    if (now > 0 && section === 0 && walk === 1) handles(ctx, extra)
    report(section, part)
  }

  /** The front arc as it looks when it is selected in the app, with a pointer on the end that is being pulled. */
  const handles = (ctx: CanvasRenderingContext2D, pulled: number): void => {
    const pts = sets.handles[0].map((p, i) => cam.toScreen({ x: p.x, y: mix(p.y, sets.handles[1][i]!.y, pulled) }))
    const size = Math.max(4, cam.scale * 0.55)
    ctx.lineWidth = 2
    ctx.strokeStyle = theme.ink
    ctx.fillStyle = theme.paper
    for (const p of pts) {
      ctx.beginPath()
      ctx.rect(p.x - size, p.y - size, size * 2, size * 2)
      ctx.fill()
      ctx.stroke()
    }
    const p = pts[2]!
    ctx.beginPath()
    for (const [i, [x, y]] of [[0, 0], [0, 17], [4, 13.4], [6.7, 19.4], [9.4, 18.2], [6.8, 12.4], [12, 12]].entries()) ctx[i ? 'lineTo' : 'moveTo'](p.x + 2 + x!, p.y + 2 + y!)
    ctx.closePath()
    ctx.fillStyle = theme.ink
    ctx.strokeStyle = theme.paper
    ctx.lineWidth = 1.5
    ctx.fill()
    ctx.stroke()
  }

  let said = ''
  const report = (section: number, part: number): void => {
    const count = Math.max(1, Math.min(COUNTS, Math.ceil((part / ARRIVE) * COUNTS)))
    const words = now <= 0 ? '' : part >= ARRIVE || still ? 'hold' : `count ${count} of ${COUNTS}`
    if (words === said) return
    said = words
    steps.forEach((el, i) => (el.querySelector('.count')!.textContent = i === section && words ? words : i < section ? 'hold' : `${COUNTS} counts`))
  }

  const wake = (): void => {
    if (!frame) frame = requestAnimationFrame(tick)
  }
  const tick = (time: number): void => {
    frame = 0
    if (entering) {
      entered ||= time
      const u = clamp((time - entered) / MARCH)
      const v = u < 0.8 ? u * 1.111 : 1 - 2.778 * (1 - u) ** 2
      // Someone who scrolls at once does not have to wait for the name.
      entering = want > 0 ? 0 : word.length * (1 - v)
      if (entering) wake()
    }
    const gap = want - now
    // Wheels jump; a band does not.
    now = still || Math.abs(gap) < 0.0008 ? want : now + gap * 0.22
    if (now !== want) wake()
    paint()
  }

  new ResizeObserver(fit).observe(canvas)
  addEventListener('scroll', read, { passive: true })
  document.fonts?.ready.then(fit)
}
