/**
 * Plays music slower or faster at its own pitch (WSOLA: overlapping snippets, each slid a few milliseconds to
 * where its wave best continues the one before). Written here rather than left to an <audio> element so that
 * slowed music sits on the same clock as the metronome and the drill: a moment never strays more than SEARCH.
 */
const SNIPPET = 0.04
/** Seconds of the recording. Just enough for a drum hit to land on its own echo in the next snippet at half speed. */
const SEARCH = 0.01
const COARSE = 4

export class Stretcher {
  private readonly hop: number
  private readonly reach: number
  private readonly fade: Float32Array
  /** Tail of the last snippet, already faded, waiting for the next one to overlap it. */
  private tail: Float32Array[]
  private last: number
  private made = 0
  private ready: Float32Array[]

  /** `from` is the sample of the recording to start on; `rate` 0.5 is half speed. */
  constructor(private readonly channels: Float32Array[], sampleRate: number, private readonly rate: number, private readonly from: number) {
    this.hop = COARSE * Math.round((sampleRate * SNIPPET) / 2 / COARSE)
    this.reach = COARSE * Math.round((sampleRate * SEARCH) / COARSE)
    this.fade = Float32Array.from({ length: this.hop }, (_, i) => 0.5 - 0.5 * Math.cos((Math.PI * (i + 0.5)) / this.hop))
    // As if the music had been playing already, so the first attack comes through whole.
    this.last = from - this.hop
    this.tail = this.faded(from)
    this.ready = channels.map(() => new Float32Array(0))
  }

  /** The next `frames` samples of every channel. */
  next(frames: number): Float32Array[] {
    const out = this.channels.map(() => new Float32Array(frames))
    let filled = 0
    while (filled < frames) {
      if (!this.ready[0]!.length) this.ready = this.snippet()
      const n = Math.min(frames - filled, this.ready[0]!.length)
      out.forEach((o, c) => o.set(this.ready[c]!.subarray(0, n), filled))
      this.ready = this.ready.map((r) => r.subarray(n))
      filled += n
    }
    return out
  }

  private snippet(): Float32Array[] {
    const { hop, fade } = this
    // The loudest part of a snippet is its middle, so that is the part put on time.
    const at = this.made ? this.bestNear(Math.round(this.from + (this.made + 1) * hop * this.rate - hop)) : this.from
    this.made++
    const out = this.channels.map((data, c) => this.tail[c]!.map((v, i) => v + (data[at + i] ?? 0) * fade[i]!))
    this.last = at
    this.tail = this.faded(at + hop)
    return out
  }

  private faded(at: number): Float32Array[] {
    return this.channels.map((data) => this.fade.map((_, i) => (data[at + i] ?? 0) * this.fade[this.hop - 1 - i]!))
  }

  /** The start near `ideal` whose sound is most like what would have come next: first roughly, then to the sample. */
  private bestNear(ideal: number): number {
    const { hop, reach } = this
    const target = this.mono(this.last + hop, hop)
    const region = this.mono(ideal - reach, hop + 2 * reach)
    const rough = bestOffset(thin(target), thin(region), 0, (2 * reach) / COARSE) * COARSE
    return ideal - reach + bestOffset(target, region, Math.max(0, rough - COARSE), Math.min(2 * reach, rough + COARSE))
  }

  private mono(at: number, length: number): Float32Array {
    const out = new Float32Array(length)
    for (const data of this.channels) for (let i = 0; i < length; i++) out[i]! += data[at + i] ?? 0
    return out
  }
}

function thin(x: Float32Array): Float32Array {
  const out = new Float32Array(Math.floor(x.length / COARSE))
  for (let i = 0; i < out.length; i++) for (let k = 0; k < COARSE; k++) out[i]! += x[i * COARSE + k]!
  return out
}

function bestOffset(target: Float32Array, region: Float32Array, from: number, to: number): number {
  const middle = (region.length - target.length) / 2
  let best = Math.round(Math.max(from, Math.min(to, middle)))
  let top = 1e-9
  for (let offset = from; offset <= to; offset++) {
    let match = 0
    let energy = 1e-9
    for (let i = 0; i < target.length; i++) {
      const v = region[offset + i]!
      match += v * target[i]!
      energy += v * v
    }
    // Between equally good places, the one nearer the true time wins.
    const score = (match / Math.sqrt(energy)) * (1 - 0.1 * ((offset - middle) / middle) ** 2)
    if (score > top) {
      top = score
      best = offset
    }
  }
  return best
}
