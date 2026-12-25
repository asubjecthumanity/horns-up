/**
 * The transport. Everything audible is placed ahead of time on one AudioContext clock, and the drill's count is
 * read back from that same clock, at the moment now leaving the speakers. Nothing has to be kept in step because
 * nothing runs on a second clock: slow playback, loops, clicks and a show with no recording at all work alike.
 */
import { bpmAt, countToTime, measureAt, timeToCount } from '@core/music'
import { compileShow, setIndexAt, type SetSpan } from '@core/motion'
import type { Music } from '@core/types'
import { useSettings } from '../state/settings'
import { useStore, type Store } from '../state/store'
import { buildPeaks, type Peaks } from './peaks'
import { Stretcher } from './stretch'

/** One rate everywhere, so a show sounds and lines up the same on every computer, and fits video. */
const SAMPLE_RATE = 48000
/** Seconds between asking for sound and hearing it; enough to line everything up. */
const LEAD = 0.06
/** How far ahead sound is placed. A busy window can stall this long before anything drops out. */
const AHEAD = 1
/** A start or a jump places only this much at once, so dragging the playhead stays light. */
const AHEAD_AT_FIRST = 0.35
/** Crossfade where one stretch of music takes over from another, so jumps and loops do not click. */
const FADE = 0.005
/** Counts added to a finished recording go by in a blink. Clicks closer than this, in seconds, would be a buzz. */
const CLICK_GAP = 0.05
/** Slowed music is made in pieces of this many samples. */
const PIECE = 12000

export interface PlayerNow {
  /** Fractional count now being heard. */
  count: number
  playing: boolean
  /** Clicks still to come before the music starts; 0 once it has. */
  countOff: number
}

export class AudioFileError extends Error {}

interface Outputs { music: AudioNode; clicks: AudioNode }

// ───────────────────────── Clicks

const clickCache = new WeakMap<BaseAudioContext, [AudioBuffer, AudioBuffer]>()

/** Two woodblock-like clicks made from scratch; the downbeat is higher and louder. */
function clickSounds(ctx: BaseAudioContext): [plain: AudioBuffer, accent: AudioBuffer] {
  let pair = clickCache.get(ctx)
  if (!pair) {
    const make = (hz: number, level: number): AudioBuffer => {
      const buffer = new AudioBuffer({ length: Math.round(0.06 * ctx.sampleRate), sampleRate: ctx.sampleRate })
      const data = buffer.getChannelData(0)
      for (let i = 0; i < data.length; i++) {
        const t = i / ctx.sampleRate
        data[i] = level * Math.exp(-t / 0.009) * (Math.sin(2 * Math.PI * hz * t) + 0.4 * Math.sin(2 * Math.PI * hz * 2.76 * t))
      }
      return buffer
    }
    clickCache.set(ctx, (pair = [make(1150, 0.42), make(1750, 0.62)]))
  }
  return pair
}

function placeClick(ctx: BaseAudioContext, to: AudioNode, accent: boolean, when: number): AudioScheduledSourceNode {
  const source = new AudioBufferSourceNode(ctx, { buffer: clickSounds(ctx)[accent ? 1 : 0] })
  source.connect(to)
  source.start(when)
  return source
}

// ───────────────────────── One run of counts

interface PassageSpec { music: Music; buffer: AudioBuffer | null; rate: number; from: number; to: number; start: number }

/** An unbroken run of counts at a fixed place on the clock. A loop or a jump starts another. */
class Passage {
  readonly start: number
  end: number
  private to: number
  private readonly fileStart: number
  private nextClick: number
  private lastClick = -Infinity
  private readonly clicks: { when: number; node: AudioScheduledSourceNode }[] = []
  private readonly sounds: AudioScheduledSourceNode[] = []
  private readonly fader: GainNode
  /** Where the recording comes in on the clock, and which second of it. Later than `start` when the show begins before it. */
  private readonly entry: { when: number; second: number }
  private stretcher: Stretcher | null = null
  private pieces = 0
  private musicPlaced: boolean

  constructor(private readonly ctx: BaseAudioContext, private readonly out: Outputs, private readonly spec: PassageSpec) {
    this.start = spec.start
    this.to = spec.to
    this.fileStart = countToTime(spec.music, spec.from)
    this.end = this.timeOf(spec.to)
    this.nextClick = Math.ceil(spec.from - 1e-6)
    this.fader = new GainNode(ctx)
    this.fader.connect(out.music)
    this.musicPlaced = !spec.buffer || this.fileStart >= spec.buffer.duration
    // Fading in just before the first count keeps its attack whole.
    const early = this.fileStart > FADE ? Math.min(FADE, spec.start - ctx.currentTime) : 0
    this.entry = { when: spec.start + Math.max(-early, -this.fileStart / spec.rate), second: Math.max(0, this.fileStart - early * spec.rate) }
    if (early > 0) {
      this.fader.gain.setValueAtTime(0, this.entry.when)
      this.fader.gain.linearRampToValueAtTime(1, spec.start)
    }
    this.fadeOutBy(this.end)
  }

  timeOf(count: number): number {
    return this.start + (countToTime(this.spec.music, count) - this.fileStart) / this.spec.rate
  }

  countAt(time: number): number {
    const count = timeToCount(this.spec.music, this.fileStart + (time - this.start) * this.spec.rate)
    return Math.max(this.spec.from, Math.min(this.to, count))
  }

  /** Places everything that sounds before `until`. */
  place(until: number): void {
    const { music, buffer, rate } = this.spec
    for (let when = this.timeOf(this.nextClick); when < until && this.nextClick < this.to - 1e-6; when = this.timeOf(++this.nextClick)) {
      if (when - this.lastClick < CLICK_GAP) continue
      this.lastClick = when
      this.clicks.push({ when, node: placeClick(this.ctx, this.out.clicks, measureAt(music, this.nextClick).isDownbeat, when) })
    }
    if (this.musicPlaced || !buffer) return
    if (rate === 1) {
      this.playBuffer(buffer, this.entry.when, this.entry.second)
      this.musicPlaced = true
    } else this.placePieces(buffer, until)
  }

  private placePieces(buffer: AudioBuffer, until: number): void {
    const { rate } = this.spec
    const { sampleRate } = this.ctx
    this.stretcher ??= new Stretcher(
      Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, c) => buffer.getChannelData(c)),
      sampleRate, rate, Math.round(this.entry.second * sampleRate),
    )
    // Pieces meet exactly on a sample, so the joins are silent.
    const first = Math.round(this.entry.when * sampleRate)
    for (;;) {
      const when = (first + this.pieces * PIECE) / sampleRate
      if (when >= this.end || this.entry.second + (when - this.entry.when) * rate > buffer.duration) {
        this.musicPlaced = true
        return
      }
      if (when > until) return
      const channels = this.stretcher.next(PIECE)
      const piece = new AudioBuffer({ length: PIECE, numberOfChannels: channels.length, sampleRate })
      channels.forEach((data, c) => piece.getChannelData(c).set(data))
      this.playBuffer(piece, when)
      this.pieces++
    }
  }

  private playBuffer(buffer: AudioBuffer, when: number, offset = 0): void {
    const node = new AudioBufferSourceNode(this.ctx, { buffer })
    node.connect(this.fader)
    node.start(when, offset)
    node.stop(this.end)
    this.sounds.push(node)
  }

  private fadeOutBy(time: number): void {
    const { gain } = this.fader
    const from = Math.max(0, time - FADE)
    gain.cancelScheduledValues(from)
    gain.setValueAtTime(1, from)
    gain.linearRampToValueAtTime(0, time)
  }

  /** Ends the passage early, at a moment still to come. */
  cut(time: number): void {
    if (time >= this.end) return
    this.to = this.countAt(time)
    this.end = time
    this.musicPlaced = true
    this.fadeOutBy(time)
    for (const node of this.sounds) node.stop(time)
    // A click already ringing is left to ring.
    for (const { when, node } of this.clicks) if (when >= time - 1e-4) node.stop()
  }
}

// ───────────────────────── The transport

class Player {
  private ctx: AudioContext | null = null
  private musicGain!: GainNode
  private clickGain!: GainNode
  private countOffGain!: GainNode

  private music: Music | null = null
  private buffer: AudioBuffer | null = null
  private peaks: Peaks | null = null
  private loading = 0

  private total = 0
  private loop: { from: number; to: number } | null = null
  private rate = 1
  private countOff = 0
  private musicOn = true
  private metronomeOn = false
  private musicVolume = 1
  private metronomeVolume = 0.8

  private passages: Passage[] = []
  private countOffClicks: { when: number; node: AudioScheduledSourceNode }[] = []
  private playing = false
  private count = 0
  /** Settings changed while playing; the next tick carries on from the same moment with the new ones. */
  private stale = false
  private run = 0
  private frame = 0
  private heard = 0
  private timer: ReturnType<typeof setInterval> | undefined
  private sleep: ReturnType<typeof setTimeout> | undefined
  private readonly listeners = new Set<(now: PlayerNow) => void>()
  private readonly audioListeners = new Set<() => void>()

  // ── Settings

  setMusic(music: Music): void {
    if (music === this.music) return
    this.music = music
    this.stale = true
  }
  /** Length of the show in counts; playback stops there. */
  setTotal(total: number): void {
    if (total === this.total) return
    this.total = total
    this.stale = true
  }
  setRate(rate: number): void {
    const next = Math.max(0.5, Math.min(1.25, rate))
    if (next === this.rate) return
    this.rate = next
    this.stale = true
  }
  setLoop(loop: { from: number; to: number } | null): void {
    const next = loop && loop.to > loop.from ? loop : null
    if (next?.from === this.loop?.from && next?.to === this.loop?.to) return
    this.loop = next
    this.stale = true
  }
  /** Clicks to give before starting, at the tempo of the first count. */
  setCountOff(counts: number): void {
    this.countOff = Math.max(0, Math.round(counts))
  }
  setMusicOn(on: boolean): void {
    this.musicOn = on
    this.applyVolumes()
  }
  setMetronomeOn(on: boolean): void {
    this.metronomeOn = on
    this.applyVolumes()
  }
  /** 0 to 1. */
  setMusicVolume(volume: number): void {
    this.musicVolume = volume
    this.applyVolumes()
  }
  setMetronomeVolume(volume: number): void {
    this.metronomeVolume = volume
    this.applyVolumes()
  }

  private applyVolumes(): void {
    if (!this.ctx) return
    const set = (node: GainNode, level: number): void => void node.gain.setTargetAtTime(level, this.ctx!.currentTime, 0.008)
    set(this.musicGain, this.musicOn ? this.musicVolume : 0)
    set(this.clickGain, this.metronomeOn ? this.metronomeVolume : 0)
    set(this.countOffGain, this.metronomeVolume)
  }

  // ── The recording

  /** Decodes a music file for playing and drawing. Resolves to null if another file was loaded meanwhile. */
  async loadAudio(bytes: Uint8Array): Promise<AudioBuffer | null> {
    const turn = ++this.loading
    let buffer: AudioBuffer
    try {
      // Decoding empties the memory it is given, and the show still needs these bytes to save.
      buffer = await this.context().decodeAudioData(bytes.slice().buffer)
    } catch {
      if (turn !== this.loading) return null
      throw new AudioFileError('This music file could not be read. Choose an MP3, M4A or WAV file.')
    }
    if (turn !== this.loading) return null
    this.setBuffer(buffer)
    return buffer
  }
  clearAudio(): void {
    this.loading++
    if (this.buffer) this.setBuffer(null)
  }
  private setBuffer(buffer: AudioBuffer | null): void {
    this.buffer = buffer
    this.peaks = buffer && buildPeaks(buffer)
    this.stale = true
    for (const listener of this.audioListeners) listener()
  }
  /** Arrow functions, so React's useSyncExternalStore can take them as they are. */
  getAudioBuffer = (): AudioBuffer | null => this.buffer
  getPeaks = (): Peaks | null => this.peaks
  subscribeAudio = (listener: () => void): (() => void) => {
    this.audioListeners.add(listener)
    return () => this.audioListeners.delete(listener)
  }

  // ── Transport

  /** Called on every animation frame while playing, and once when playback stops by itself. */
  subscribe = (listener: (now: PlayerNow) => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  get isPlaying(): boolean {
    return this.playing
  }

  async play(fromCount: number): Promise<void> {
    if (!this.music) return
    const run = ++this.run
    const ctx = this.context()
    clearTimeout(this.sleep)
    this.playing = true
    this.count = fromCount
    // Asked even when it seems to be running: it may be just about to go to sleep.
    await ctx.resume()
    if (run !== this.run) return
    this.startAt(fromCount, this.countOff)
    this.timer ??= setInterval(() => this.placeAhead(), 100)
    cancelAnimationFrame(this.frame)
    this.frame = requestAnimationFrame(this.tick)
  }

  pause(): void {
    this.run++
    if (!this.playing) return
    this.playing = false
    clearInterval(this.timer)
    this.timer = undefined
    cancelAnimationFrame(this.frame)
    this.silence(this.ctx!.currentTime + 2 * FADE)
    this.passages = []
    // An open audio device keeps the computer awake and drains its battery.
    this.sleep = setTimeout(() => void this.ctx?.suspend(), 3000)
  }

  seek(count: number): void {
    this.count = count
    // Still waking the audio device: play() picks this up when it is ready.
    if (this.playing && this.passages.length) this.startAt(count, 0)
    else if (this.playing) void this.play(count)
  }

  /** Outside the loop, playback goes to the top of it. */
  private landing(count: number): number {
    const { loop } = this
    return loop && (count < loop.from - 1e-6 || count >= loop.to - 1e-6) ? loop.from : count
  }

  private startAt(from: number, countOff: number): void {
    const count = this.landing(from)
    const ctx = this.ctx!
    const music = this.music!
    const now = ctx.currentTime + LEAD
    this.silence(now)
    this.passages = []
    this.stale = false
    const beat = 60 / (bpmAt(music, count) * this.rate)
    for (let i = 0; i < countOff; i++) {
      const when = now + i * beat
      this.countOffClicks.push({ when, node: placeClick(ctx, this.countOffGain, i === 0, when) })
    }
    this.addPassage(count, now + countOff * beat)
    this.placeAhead(AHEAD_AT_FIRST)
  }

  /** Swaps in changed settings without a gap: the old sound runs up to the moment the new sound takes over. */
  private carryOn(): void {
    const now = this.ctx!.currentTime + LEAD
    const current = this.passageAt(now)
    if (now < current.start) return this.startAt(this.count, this.countOff)
    const count = this.landing(current.countAt(now))
    this.stale = false
    for (const p of this.passages) p.cut(now)
    this.passages = this.passages.filter((p) => p.start < now)
    this.addPassage(count, now)
    this.placeAhead(AHEAD_AT_FIRST)
  }

  private addPassage(from: number, start: number): void {
    const { music, buffer, rate } = this
    const to = Math.max(from, this.loop?.to ?? this.total)
    this.passages.push(new Passage(this.ctx!, { music: this.musicGain, clicks: this.clickGain }, { music: music!, buffer, rate, from, to, start }))
  }

  private silence(time: number): void {
    for (const p of this.passages) p.cut(time)
    for (const { when, node } of this.countOffClicks) if (when >= time - 1e-4) node.stop()
    this.countOffClicks = []
  }

  private passageAt(time: number): Passage {
    return this.passages.findLast((p) => p.start <= time) ?? this.passages[0]!
  }

  private placeAhead(ahead = AHEAD): void {
    if (this.stale) return this.carryOn()
    const until = this.ctx!.currentTime + ahead
    if (this.loop) for (let last = this.passages.at(-1)!; last.end < until; last = this.passages.at(-1)!) this.addPassage(this.loop.from, last.end)
    for (const p of this.passages) p.place(until)
    const heard = this.heardTime()
    this.passages = this.passages.filter((p, i, all) => i === all.length - 1 || p.end >= heard)
    // Animation frames stop while the window is hidden; the end of the show must not wait for them.
    if (!this.loop && heard >= this.passages.at(-1)!.end) this.finish()
  }

  private finish(): void {
    this.count = this.passages.at(-1)!.countAt(Infinity)
    this.pause()
    this.report(0)
  }

  private tick = (): void => {
    if (this.stale) this.carryOn()
    const heard = this.heardTime()
    if (!this.loop && heard >= this.passages.at(-1)!.end) return this.finish()
    this.count = this.passageAt(heard).countAt(heard)
    this.report(this.countOffClicks.filter((c) => c.when > heard).length)
    // A listener may have stopped or restarted playback.
    if (this.playing) {
      cancelAnimationFrame(this.frame)
      this.frame = requestAnimationFrame(this.tick)
    }
  }

  private report(countOff: number): void {
    for (const listener of this.listeners) listener({ count: this.count, playing: this.playing, countOff })
  }

  /** The moment on the audio clock that is leaving the speakers right now. */
  private heardTime(): number {
    const ctx = this.ctx!
    const { contextTime = 0, performanceTime = 0 } = ctx.getOutputTimestamp()
    const now =
      ctx.state === 'running' && performanceTime
        ? Math.min(ctx.currentTime, contextTime + (performance.now() - performanceTime) / 1000)
        : ctx.currentTime - (ctx.outputLatency || ctx.baseLatency)
    // The two clocks are read a hair apart; the drill must never twitch backwards.
    return (this.heard = Math.max(this.heard, now))
  }

  private context(): AudioContext {
    if (!this.ctx) {
      const ctx = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: 'interactive' })
      this.ctx = ctx
      this.musicGain = new GainNode(ctx)
      this.clickGain = new GainNode(ctx, { gain: 0 })
      this.countOffGain = new GainNode(ctx)
      for (const node of [this.musicGain, this.clickGain, this.countOffGain]) node.connect(ctx.destination)
      this.applyVolumes()
    }
    return this.ctx
  }

  // ── For video

  /** The sound between two counts at full speed, exactly as long as the drill between them. */
  renderMix(fromCount: number, toCount: number, options: { clicks?: boolean } = {}): Promise<AudioBuffer> {
    if (!this.music) throw new Error('No music set')
    const seconds = countToTime(this.music, toCount) - countToTime(this.music, fromCount)
    const ctx = new OfflineAudioContext(2, Math.max(1, Math.round(seconds * SAMPLE_RATE)), SAMPLE_RATE)
    const clicks = new GainNode(ctx, { gain: options.clicks ? this.metronomeVolume : 0 })
    const music = new GainNode(ctx, { gain: this.musicVolume })
    for (const node of [clicks, music]) node.connect(ctx.destination)
    new Passage(ctx, { music, clicks }, { music: this.music, buffer: this.buffer, rate: 1, from: fromCount, to: toCount, start: 0 }).place(Infinity)
    return ctx.startRendering()
  }
}

export const player = new Player()

// ───────────────────────── The store

/** Looping repeats the move into one set and its hold. The opening set has no move, so the next one is used. */
function loopFor(spans: SetSpan[], setIndex: number): { from: number; to: number } | null {
  const span = spans.slice(setIndex).find((s) => s.end > s.start)
  return span ? { from: span.start, to: span.end } : null
}

/** Ties the transport to the window's state. Call once when the window opens; returns a function that unties it. */
export function bindPlayerToStore(): () => void {
  /** The count this binding last wrote; any other value came from someone moving the playhead. */
  let written = NaN
  let loaded: Uint8Array | null = null

  const loadAudio = (bytes: Uint8Array | null): void => {
    if (bytes === loaded) return
    loaded = bytes
    if (!bytes) return player.clearAudio()
    player.loadAudio(bytes).catch((error: unknown) => {
      player.clearAudio()
      useStore.getState().toast(error instanceof Error ? error.message : 'This music file could not be read.', 'bad')
    })
  }

  const follow = (s: Store, before: Store | null): void => {
    if (s.rate !== before?.rate) player.setRate(s.rate)
    if (s.metronome !== before?.metronome) player.setMetronomeOn(s.metronome)
    if (s.music !== before?.music) player.setMusicOn(s.music)
    if (!s.show) {
      player.pause()
      return loadAudio(null)
    }
    const { spans, total } = compileShow(s.show)
    player.setMusic(s.show.music)
    player.setTotal(total)
    loadAudio((s.show.music.audioId && s.media[s.show.music.audioId]?.data) || null)

    if (!s.playing) return before?.playing ? player.pause() : undefined
    const started = !before?.playing
    const moved = s.count !== before?.count && s.count !== written
    if (started || moved || s.loop !== before?.loop || s.show.sets !== before.show?.sets) player.setLoop(s.loop ? loopFor(spans, s.setIndex) : null)
    // Pressing play at the end of the show starts it again from the top.
    if (started) void player.play(s.count < total - 1e-6 || s.loop ? s.count : 0)
    else if (moved) player.seek(s.count)
  }

  const stopReporting = player.subscribe(({ count, playing }) => {
    const s = useStore.getState()
    if (!s.show) return
    const { spans } = compileShow(s.show)
    written = count
    if (!playing) useStore.setState({ count, setIndex: spans.length - 1, playing: false })
    else if (count !== s.count) useStore.setState({ count, setIndex: setIndexAt(spans, count) })
  })
  follow(useStore.getState(), null)
  const stopFollowing = useStore.subscribe(follow)
  player.setCountOff(useSettings.getState().countOff)
  const stopSettings = useSettings.subscribe((s) => player.setCountOff(s.countOff))
  return () => {
    stopSettings()
    stopFollowing()
    stopReporting()
    player.pause()
  }
}
