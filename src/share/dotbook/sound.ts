/** Keeps count: a click track, the recording if it came along, or a silent clock. */
import type { Book } from './format'

type AudioSessionNavigator = Navigator & { audioSession?: { type: string } }

export class Timekeeper {
  rate = 1
  mode: 'click' | 'music' | 'off' = 'click'
  playing = false
  /** Beats still to go before the first step, while counting off. */
  countOff = 0
  private ctx: AudioContext | null = null
  private song: HTMLAudioElement | null = null
  private from = 0
  private until = 0
  private startedAt = 0
  private nextClick = 0
  /** Chosen once per start: switching clocks halfway would make the picture jump. */
  private audioClock = false
  private timer = 0
  /** Set while the recording has not come in yet. */
  private waiting = 0
  private readonly down: Set<number>

  constructor(private readonly book: Book, private readonly loadSong: (() => HTMLAudioElement | null) | null) {
    this.down = new Set(book.downbeats)
  }

  timeAt(count: number): number {
    const { clock } = this.book
    for (let i = 1; i < clock.length; i++) {
      const [c1, t1] = clock[i]!
      const [c0, t0] = clock[i - 1]!
      if (count <= c1 || i === clock.length - 1) return t0 + ((count - c0) * (t1 - t0)) / (c1 - c0)
    }
    return 0
  }
  countAt(time: number): number {
    const { clock } = this.book
    for (let i = 1; i < clock.length; i++) {
      const [c1, t1] = clock[i]!
      const [c0, t0] = clock[i - 1]!
      if (time <= t1 || i === clock.length - 1) return c0 + ((time - t0) * (c1 - c0)) / (t1 - t0)
    }
    return 0
  }

  private now(): number {
    return this.audioClock ? this.ctx!.currentTime : performance.now() / 1000
  }

  /** Must run inside a tap, or phones keep the sound locked. */
  async start(from: number, until: number, countOff: boolean): Promise<void> {
    this.stop()
    this.from = from
    this.until = until
    if (this.mode === 'music' && this.loadSong) {
      this.song = this.song || this.loadSong()
      if (this.song) {
        const { song } = this
        const second = this.book.musicStart + this.timeAt(from)
        song.currentTime = Math.max(0, second)
        song.playbackRate = this.rate
        song.muted = second < 0
        await song.play()
        this.playing = true
        if (second >= 0) return
        // The drill begins before the recording does. The song had to be started inside the tap, so it waits, unheard.
        song.pause()
        song.currentTime = 0
        song.muted = false
        this.startedAt = performance.now() / 1000
        this.waiting = window.setTimeout(() => {
          this.waiting = 0
          void song.play()
        }, (-second / this.rate) * 1000)
        return
      }
    }
    if (!this.ctx) {
      const Context = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      this.ctx = Context ? new Context() : null
      // Lets the click be heard with the iPhone's silent switch on.
      const session = (navigator as AudioSessionNavigator).audioSession
      if (session) session.type = 'playback'
    }
    if (this.ctx && this.ctx.state !== 'running') await Promise.race([this.ctx.resume(), new Promise((done) => setTimeout(done, 400))])
    this.audioClock = !!this.ctx && this.ctx.state === 'running'
    const beat = this.timeAt(from + 1) - this.timeAt(from)
    const lead = countOff && this.mode === 'click' ? 4 : 0
    this.startedAt = this.now() + 0.06 + (lead * beat) / this.rate
    this.nextClick = Math.ceil(from - 1e-6) - lead
    this.playing = true
    this.timer = window.setInterval(() => this.schedule(), 25)
    this.schedule()
  }

  stop(): void {
    this.playing = false
    this.countOff = 0
    window.clearInterval(this.timer)
    window.clearTimeout(this.waiting)
    this.waiting = 0
    if (this.song) this.song.pause()
  }

  /** The count right now. Never past the end. */
  count(): number {
    if (this.waiting) return this.countAt(this.timeAt(this.from) + (performance.now() / 1000 - this.startedAt) * this.rate)
    if (this.song && this.mode === 'music') return Math.min(this.until, Math.max(this.from, this.countAt(this.song.currentTime - this.book.musicStart)))
    const since = (this.now() - this.startedAt) * this.rate
    if (since < 0) {
      const beat = this.timeAt(this.from + 1) - this.timeAt(this.from)
      this.countOff = Math.ceil(-since / beat - 1e-6)
      return this.from
    }
    this.countOff = 0
    return Math.min(this.until, this.countAt(this.timeAt(this.from) + since))
  }

  private schedule(): void {
    if (!this.ctx || this.mode !== 'click' || !this.audioClock) return
    const zero = this.timeAt(this.from)
    const beat = this.timeAt(this.from + 1) - zero
    while (this.nextClick < this.until + 1e-6) {
      const ahead = this.nextClick < this.from ? (this.nextClick - this.from) * beat : this.timeAt(this.nextClick) - zero
      const at = this.startedAt + ahead / this.rate
      if (at > this.ctx.currentTime + 0.15) return
      if (at > this.ctx.currentTime - 0.02 && this.nextClick < this.until) this.click(at, this.nextClick >= this.from && this.down.has(this.nextClick))
      this.nextClick++
    }
  }

  private click(at: number, strong: boolean): void {
    const ctx = this.ctx!
    const tone = ctx.createOscillator()
    const volume = ctx.createGain()
    tone.frequency.value = strong ? 1650 : 1100
    volume.gain.setValueAtTime(0.0001, at)
    volume.gain.exponentialRampToValueAtTime(strong ? 0.9 : 0.55, at + 0.002)
    volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.05)
    tone.connect(volume)
    volume.connect(ctx.destination)
    tone.start(Math.max(at, ctx.currentTime))
    tone.stop(at + 0.06)
  }
}
