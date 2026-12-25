/**
 * Where a count sits on the strip. One scale is shared by the frames, the bars and the waveform, so a picture always
 * stands above its own music. Lives outside React: it changes on every wheel tick and on every frame of playback.
 */
const MAX_SCALE = 90
/** Pixels per count that make a usual 16-count set wide enough for its picture. */
const READABLE = 8
/** Room at the end for the frame that adds a set. */
const TAIL = 84

export class TrackScale {
  width = 800
  /** Pixels per count. */
  scale = READABLE
  /** Pixels scrolled off the left edge. */
  scroll = 0
  /** Counts in the drill, and counts there are to show: the music may run on after the last set. */
  total = 0
  end = 0
  /** Pixels before count 0, where the opening picture stands. It takes no counts, so it needs room of its own. */
  lead = 60
  private fitted: 'all' | 'sets' | null = 'all'
  private glide = 0
  private listeners = new Set<() => void>()

  onChange(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  x = (count: number): number => this.lead + count * this.scale - this.scroll
  countAt = (x: number): number => (x + this.scroll - this.lead) / this.scale

  get contentWidth(): number {
    return this.lead + Math.max(this.end * this.scale, this.total * this.scale + TAIL)
  }
  get maxScroll(): number {
    return Math.max(0, this.contentWidth - this.width)
  }
  private fitScale(counts: number): number {
    return Math.max(0.02, (this.width - this.lead - TAIL) / Math.max(1, counts))
  }
  private get minScale(): number {
    return Math.min(READABLE, this.fitScale(this.end), this.fitScale(this.total))
  }

  measure(width: number, lead: number): void {
    if (width === this.width && lead === this.lead) return
    this.width = width
    this.lead = lead
    this.settle()
  }
  /** `fresh` when another show was opened: start with everything in view unless that would make frames unreadable. */
  setLength(total: number, end: number, fresh: boolean): void {
    if (!fresh && total === this.total && end === this.end) return
    this.total = total
    this.end = Math.max(total, end)
    if (fresh) {
      this.scroll = 0
      this.fitted = this.fitScale(this.end) >= READABLE * 0.5 ? 'all' : null
      this.scale = READABLE
    }
    this.settle()
  }
  /** Dragging an edge must not rescale the strip under the pointer. */
  hold(): void {
    this.fitted = null
  }

  /** Everything first; pressed again, just the sets when the music runs on past them. */
  fit(): void {
    this.fitted = this.fitted === 'all' && this.end > this.total + 1 && this.total > 0 ? 'sets' : 'all'
    this.settle()
  }
  zoomBy(factor: number, x = this.width / 2): void {
    const count = this.countAt(x)
    this.fitted = null
    this.scale = Math.max(this.minScale, Math.min(MAX_SCALE, this.scale * factor))
    this.scrollTo(this.lead + count * this.scale - x)
  }
  panBy(dx: number): void {
    this.scrollTo(this.scroll + dx)
  }
  scrollTo(scroll: number): void {
    cancelAnimationFrame(this.glide)
    this.place(scroll)
  }

  /** Scrolls just far enough to show these counts, gently. */
  reveal(from: number, to: number): void {
    const margin = Math.min(90, this.width / 5)
    const a = this.x(from) - margin
    const b = this.x(to) + margin
    if (a >= 0 && b <= this.width) return
    const goal = Math.max(0, Math.min(this.maxScroll, this.scroll + (a < 0 || b - a > this.width ? a : b - this.width)))
    cancelAnimationFrame(this.glide)
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return this.place(goal)
    const start = this.scroll
    const t0 = performance.now()
    const step = (now: number): void => {
      const u = Math.min(1, (now - t0) / 180)
      this.place(start + (goal - start) * (1 - (1 - u) ** 3))
      if (u < 1) this.glide = requestAnimationFrame(step)
    }
    this.glide = requestAnimationFrame(step)
  }

  /** Keeps the playhead a little left of the middle, easing there so the strip never jumps. `dt` in seconds. */
  follow(count: number, dt: number): void {
    if (!this.maxScroll) return
    const goal = Math.max(0, Math.min(this.maxScroll, this.lead + count * this.scale - this.width * 0.42))
    const gap = goal - this.scroll
    if (Math.abs(gap) < 0.05) return
    cancelAnimationFrame(this.glide)
    // Backwards only when the playhead was really moved back, not while easing in from the left edge.
    if (gap < 0 && this.x(count) > 40) return
    this.place(this.scroll + gap * (1 - Math.exp(-dt * 5)))
  }

  private settle(): void {
    if (this.fitted) this.scale = Math.min(MAX_SCALE / 3, this.fitScale(this.fitted === 'all' ? this.end : this.total))
    this.scale = Math.max(this.minScale, this.scale)
    this.scrollTo(this.fitted ? 0 : this.scroll)
  }
  private place(scroll: number): void {
    this.scroll = Math.max(0, Math.min(this.maxScroll, scroll))
    this.listeners.forEach((f) => f())
  }
}

export const trackScale = new TrackScale()
