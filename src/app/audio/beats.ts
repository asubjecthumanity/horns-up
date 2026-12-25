/**
 * Finds the beats in a recording. Pure arithmetic on samples, so it runs in a worker and in tests.
 *
 *   1. Onset strength: how much new sound starts in each 5 ms frame, over bands spaced like hearing.
 *   2. Tempo over time: autocorrelation of the onsets in 8 s windows, joined into the steadiest likely path.
 *   3. Beats: Ellis (2007), the chain of moments that best trades strong onsets against an even pulse.
 *   4. Each beat is moved from its frame onto the exact attack, then evened out against its neighbours.
 */
export interface BeatOptions {
  /** Roughly how fast it is, if known. Settles half-time and double-time doubts. */
  bpm?: number
  min?: number
  max?: number
  onProgress?: (fraction: number) => void
}

export interface BeatResult {
  /** Seconds into the recording, one per beat. */
  beats: number[]
  /** The middle tempo of the whole recording; 0 when there is no beat to find. */
  bpm: number
  /** 0 to 1: how much more often music starts on these beats than anywhere else. */
  confidence: number
}

const FRAMES_PER_SECOND = 200
/** Marching tempos sit around here; used when the music alone could be counted at two speeds. */
const LIKELY_BPM = 138

export function trackBeats(samples: Float32Array, sampleRate: number, options: BeatOptions = {}): BeatResult {
  const none: BeatResult = { beats: [], bpm: 0, confidence: 0 }
  const hop = sampleRate / FRAMES_PER_SECOND
  const onsets = onsetStrength(samples, sampleRate, hop, (f) => options.onProgress?.(f * 0.9))
  if (!onsets) return none
  const periods = tempoPath(onsets, options)
  options.onProgress?.(0.95)
  const frames = beatFrames(onsets, periods)
  if (frames.length < 2) return none
  const beats = settle(frames.map((f) => peakNear(onsets, f))).map((f) => f / FRAMES_PER_SECOND)
  const gaps = beats.slice(1).map((t, i) => t - beats[i]!).sort((a, b) => a - b)
  options.onProgress?.(1)
  return { beats, bpm: 60 / gaps[gaps.length >> 1]!, confidence: agreement(onsets, frames) }
}

/** Twice as many beats: one added halfway between each pair. For music found at half its marching speed. */
export const doubleBeats = (beats: readonly number[]): number[] =>
  beats.flatMap((t, i) => (i + 1 < beats.length ? [t, (t + beats[i + 1]!) / 2] : [t]))

/** Every other beat, from the first or the second. For music found at twice its marching speed. */
export const halveBeats = (beats: readonly number[], from: 0 | 1 = 0): number[] => beats.filter((_, i) => i % 2 === from)

// ───────────────────────── Fourier transform

/** In-place radix-2 transform. The length must be a power of two. */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length
  const { cos, sin } = twiddles(n)
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      const r = re[i]!
      const m = im[i]!
      re[i] = re[j]!
      im[i] = im[j]!
      re[j] = r
      im[j] = m
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1
    const step = n / size
    for (let block = 0; block < n; block += size) {
      for (let k = 0; k < half; k++) {
        const c = cos[k * step]!
        const s = sin[k * step]!
        const a = block + k
        const b = a + half
        const r = re[b]! * c + im[b]! * s
        const m = im[b]! * c - re[b]! * s
        re[b] = re[a]! - r
        im[b] = im[a]! - m
        re[a]! += r
        im[a]! += m
      }
    }
  }
}

const twiddleCache = new Map<number, { cos: Float64Array; sin: Float64Array }>()
function twiddles(n: number): { cos: Float64Array; sin: Float64Array } {
  let t = twiddleCache.get(n)
  if (!t) {
    const angle = (k: number): number => (2 * Math.PI * k) / n
    t = { cos: Float64Array.from({ length: n / 2 }, (_, k) => Math.cos(angle(k))), sin: Float64Array.from({ length: n / 2 }, (_, k) => Math.sin(angle(k))) }
    twiddleCache.set(n, t)
  }
  return t
}

const powerOfTwo = (n: number): number => 2 ** Math.round(Math.log2(n))

// ───────────────────────── Onsets

const BANDS = 36
/** Sound is compared with this many frames earlier; attacks on real instruments take a moment. */
const LAG = 3

/** One value per frame, about 1 on average where there is music. Null for silence. */
function onsetStrength(samples: Float32Array, sampleRate: number, hop: number, onProgress: (f: number) => void): Float32Array | null {
  let energy = 0
  for (let i = 0; i < samples.length; i++) energy += samples[i]! ** 2
  const loudness = Math.sqrt(energy / samples.length)
  if (!(loudness > 1e-5)) return null

  const size = powerOfTwo(sampleRate * 0.023)
  const hann = Float64Array.from({ length: size }, (_, i) => (0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / size)) / (loudness * size))
  const top = Math.min(11000, sampleRate / 2)
  const edges = Array.from({ length: BANDS + 1 }, (_, b) => 40 * (top / 40) ** (b / BANDS)).map((hz) => (hz * size) / sampleRate)
  const bandOf = Int16Array.from({ length: size / 2 }, (_, bin) => edges.findLastIndex((e) => bin >= e))

  const frames = Math.floor(samples.length / hop)
  const flux = new Float32Array(frames)
  const recent = Array.from({ length: LAG + 1 }, () => new Float32Array(BANDS))
  const re = new Float64Array(size)
  const im = new Float64Array(size)
  const sums = [new Float64Array(BANDS), new Float64Array(BANDS)]
  // Two real frames share one complex transform.
  for (let f = 0; f < frames; f += 2) {
    const a = Math.round(f * hop) - size / 2
    const b = Math.round((f + 1) * hop) - size / 2
    for (let i = 0; i < size; i++) {
      re[i] = (samples[a + i] ?? 0) * hann[i]!
      im[i] = (samples[b + i] ?? 0) * hann[i]!
    }
    fft(re, im)
    sums[0]!.fill(0)
    sums[1]!.fill(0)
    for (let k = 1; k < size / 2; k++) {
      const band = bandOf[k]!
      if (band < 0 || band >= BANDS) continue
      const j = size - k
      sums[0]![band]! += Math.hypot(re[k]! + re[j]!, im[k]! - im[j]!)
      sums[1]![band]! += Math.hypot(im[k]! + im[j]!, re[j]! - re[k]!)
    }
    for (let which = 0; which < 2 && f + which < frames; which++) {
      const t = f + which
      const now = recent[t % recent.length]!
      const then = recent[(t + 1) % recent.length]!
      let rise = 0
      for (let band = 0; band < BANDS; band++) {
        const level = Math.log1p(100 * sums[which]![band]!)
        if (level > then[band]!) rise += level - then[band]!
        now[band] = level
      }
      flux[t] = rise
    }
    if (f % 4000 === 0) onProgress(f / frames)
  }
  return evenOut(smooth(flux, 2))
}

function smooth(x: Float32Array, sigma: number): Float32Array {
  const reach = Math.ceil(sigma * 3)
  const kernel = Array.from({ length: 2 * reach + 1 }, (_, i) => Math.exp(-0.5 * ((i - reach) / sigma) ** 2))
  const total = kernel.reduce((a, b) => a + b, 0)
  return x.map((_, i) => {
    let sum = 0
    for (let k = -reach; k <= reach; k++) sum += (x[i + k] ?? 0) * kernel[k + reach]!
    return sum / total
  })
}

/** Keeps what stands out from the half second around it, and brings quiet passages up to the level of loud ones. */
function evenOut(flux: Float32Array): Float32Array {
  const mean = movingMean(flux, FRAMES_PER_SECOND / 4)
  const out = flux.map((v, i) => Math.max(0, v - mean[i]!))
  const power = movingMean(out.map((v) => v * v), FRAMES_PER_SECOND * 3)
  let overall = 0
  for (const v of out) overall += v * v
  const floor = 0.05 * (overall / out.length)
  return out.map((v, i) => v / Math.sqrt(power[i]! + floor + 1e-12))
}

function movingMean(x: Float32Array, reach: number): Float32Array {
  const sums = new Float64Array(x.length + 1)
  for (let i = 0; i < x.length; i++) sums[i + 1] = sums[i]! + x[i]!
  return x.map((_, i) => {
    const from = Math.max(0, i - reach)
    const to = Math.min(x.length, i + reach + 1)
    return (sums[to]! - sums[from]!) / (to - from)
  })
}

// ───────────────────────── Tempo

/** The likeliest beat length, in frames, at every frame. */
function tempoPath(onsets: Float32Array, options: BeatOptions): Float32Array {
  const min = options.min ?? (options.bpm ? options.bpm / 1.5 : 55)
  const max = options.max ?? (options.bpm ? options.bpm * 1.5 : 220)
  const centre = options.bpm ?? Math.max(min, Math.min(max, LIKELY_BPM))
  const spread = options.bpm ? 0.25 : 0.8
  const count = Math.max(1, Math.ceil(Math.log2(max / min) * 72) + 1)
  const tempos = Array.from({ length: count }, (_, i) => min * 2 ** (i / 72))
  const prior = tempos.map((t) => Math.exp(-0.5 * (Math.log2(t / centre) / spread) ** 2))

  const window = 8 * FRAMES_PER_SECOND
  const step = FRAMES_PER_SECOND
  const size = 4096
  const steps = Math.max(1, Math.ceil(onsets.length / step))
  const re = new Float64Array(size)
  const im = new Float64Array(size)
  let best = new Float64Array(count)
  const from: Int16Array[] = []
  for (let s = 0; s < steps; s++) {
    // Centred on the step; at the ends the window slides inward so it always hears a full stretch of music.
    const start = Math.max(0, Math.min(onsets.length - window, Math.round((s + 0.5) * step - window / 2)))
    re.fill(0)
    im.fill(0)
    for (let i = 0; i < window; i++) re[i] = onsets[start + i] ?? 0
    fft(re, im)
    for (let i = 0; i < size; i++) {
      re[i] = re[i]! ** 2 + im[i]! ** 2
      im[i] = 0
    }
    fft(re, im)
    const alike = (lag: number): number => {
      const i = Math.floor(lag)
      if (i + 1 >= window) return 0
      return ((re[i]! * (i + 1 - lag)) / (window - i) + (re[i + 1]! * (lag - i)) / (window - i - 1)) * (window / (re[0]! + 1e-9))
    }
    const next = new Float64Array(count)
    const back = new Int16Array(count)
    for (let k = 0; k < count; k++) {
      const lag = (60 * FRAMES_PER_SECOND) / tempos[k]!
      const pulse = (alike(lag) + alike(2 * lag) / 2 + alike(3 * lag) / 3 + alike(4 * lag) / 4) / (25 / 12)
      let top = -Infinity
      for (let j = 0; j < count; j++) {
        // Tempo may drift freely, and may jump at a price that does not grow for ever.
        const value = best[j]! - Math.min(0.6, Math.abs(j - k) * 0.03)
        if (value > top) {
          top = value
          back[k] = j
        }
      }
      next[k] = top + pulse * prior[k]!
    }
    best = next
    from.push(back)
  }
  let k = best.indexOf(Math.max(...best))
  const path = new Float32Array(steps)
  for (let s = steps - 1; s >= 0; s--) {
    path[s] = (60 * FRAMES_PER_SECOND) / tempos[k]!
    k = from[s]![k]!
  }
  return Float32Array.from(onsets, (_, i) => path[Math.min(steps - 1, Math.floor(i / step))]!)
}

// ───────────────────────── Beats

/** How strongly an uneven gap counts against a beat. */
const TIGHTNESS = 100
/** The tempo path cannot say to the second when a tempo changes, so this close to a change either tempo will do. */
const CHANGE_REACH = 2.5 * FRAMES_PER_SECOND

function beatFrames(onsets: Float32Array, periods: Float32Array): number[] {
  const n = onsets.length
  const score = new Float32Array(n)
  const previous = new Int32Array(n).fill(-1)
  const logs = Float64Array.from({ length: Math.ceil(2 * Math.max(...new Set(periods))) + 2 }, (_, i) => Math.log(i || 1))
  for (let i = 0; i < n; i++) {
    const before = periods[Math.max(0, i - CHANGE_REACH)]!
    const after = periods[Math.min(n - 1, i + CHANGE_REACH)]!
    const logBefore = Math.log(before)
    const logAfter = Math.log(after)
    const longest = Math.min(i, Math.round(2 * Math.max(before, after)))
    let best = 0
    for (let gap = Math.round(Math.min(before, after) / 2); gap <= longest; gap++) {
      const uneven = Math.min(Math.abs(logs[gap]! - logBefore), Math.abs(logs[gap]! - logAfter))
      const value = score[i - gap]! - TIGHTNESS * uneven * uneven
      if (value > best) {
        best = value
        previous[i] = i - gap
      }
    }
    score[i] = onsets[i]! + best
  }
  let end = n - 1
  for (let i = Math.max(0, n - Math.round(periods[n - 1]! * 1.5)); i < n; i++) if (score[i]! > score[end]!) end = i
  const beats: number[] = []
  for (let i = end; i >= 0; i = previous[i]!) beats.push(i)
  beats.reverse()

  // Beats carried into the silence before and after the music are not beats, nor is a lone sound out there: the
  // music starts where more beats follow close by.
  const strength = beats.map((b) => Math.max(...onsets.subarray(Math.max(0, b - 3), b + 4)))
  const usual = Math.sqrt(strength.reduce((a, s) => a + s * s, 0) / strength.length)
  const strong = strength.map((s) => s > 0.4 * usual)
  const company = (from: number): boolean => strong.slice(Math.max(0, from), from + 4).filter(Boolean).length >= 2
  // A noisy recording being switched on looks just like a beat at second 0.
  const switchedOn = beats[0]! < 0.05 * FRAMES_PER_SECOND && !strong[1]
  const first = strong.findIndex((s, i) => s && company(i + 1) && !(i === 0 && switchedOn))
  const last = strong.findLastIndex((s, i) => s && company(i - 4))
  return first < 0 ? [] : beats.slice(first, last + 1)
}

/** The exact attack beside a beat, between frames. */
function peakNear(onsets: Float32Array, frame: number): number {
  let p = frame
  for (let i = Math.max(1, frame - 5); i <= Math.min(onsets.length - 2, frame + 5); i++) if (onsets[i]! > onsets[p]!) p = i
  const [a, b, c] = [onsets[p - 1] ?? 0, onsets[p]!, onsets[p + 1] ?? 0]
  const bend = a - 2 * b + c
  return b > a && b >= c && bend < 0 ? p + (a - c) / (2 * bend) : frame
}

const NEIGHBOURS = 6

/**
 * Players are a little early or late on every beat; the pulse is not. Each beat moves onto a smooth curve through
 * its neighbours. Where the tempo suddenly changes, only the neighbours on its own side of the change are used.
 */
function settle(at: number[]): number[] {
  return at.map((_, i) => {
    const around = curveAt(at, i, i - NEIGHBOURS, i + NEIGHBOURS)
    const before = curveAt(at, i, i - 2 * NEIGHBOURS, i)
    const after = curveAt(at, i, i, i + 2 * NEIGHBOURS)
    const side = before.error < after.error ? before : after
    return side.error < 0.2 * around.error ? side.value : around.value
  })
}

/** Least-squares parabola through beats from…to, read at beat i, with its mean squared error. */
function curveAt(at: number[], i: number, from: number, to: number): { value: number; error: number } {
  from = Math.max(0, from)
  to = Math.min(at.length - 1, to)
  const n = to - from + 1
  if (n < 5) return { value: at[i]!, error: Infinity }
  // Powers of x and their products with y; x is counted from beat i so the answer is the constant term.
  let [x1, x2, x3, x4, y0, y1, y2] = [0, 0, 0, 0, 0, 0, 0]
  for (let k = from; k <= to; k++) {
    const x = k - i
    const y = at[k]! - at[i]!
    x1 += x
    x2 += x * x
    x3 += x ** 3
    x4 += x ** 4
    y0 += y
    y1 += x * y
    y2 += x * x * y
  }
  const det = (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, j: number): number =>
    a * (e * j - f * h) - b * (d * j - f * g) + c * (d * h - e * g)
  const all = det(n, x1, x2, x1, x2, x3, x2, x3, x4)
  const c = det(y0, x1, x2, y1, x2, x3, y2, x3, x4) / all
  const b = det(n, y0, x2, x1, y1, x3, x2, y2, x4) / all
  const a = det(n, x1, y0, x1, x2, y1, x2, x3, y2) / all
  let error = 0
  for (let k = from; k <= to; k++) error += (at[k]! - at[i]! - (c + (b + a * (k - i)) * (k - i))) ** 2
  return { value: at[i]! + c, error: error / (n - 3) }
}

function agreement(onsets: Float32Array, beats: number[]): number {
  let all = 0
  for (const v of onsets) all += v
  all /= onsets.length
  const on = beats.reduce((a, b) => a + onsets[b]!, 0) / beats.length
  return on / (on + 4 * all)
}
