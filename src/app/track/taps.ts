/** Turning taps into beats: people miss one, hit twice, and land a few hundredths off the attack they mean. */

export interface SettledTaps {
  times: number[]
  /** Taps moved onto an attack in the recording, and counts filled in where one was missed. */
  snapped: number
  filled: number
}

const median = (list: number[]): number => [...list].sort((a, b) => a - b)[list.length >> 1] ?? 0
const gapsOf = (times: number[]): number[] => times.slice(1).map((t, i) => t - times[i]!)

/** Counts per minute over the last few taps; null until there are enough to say. */
export function tappedBpm(taps: number[]): number | null {
  const gap = median(gapsOf(taps.slice(-9)))
  return taps.length > 3 && gap > 0 ? 60 / gap : null
}

export function settleTaps(samples: Float32Array, sampleRate: number, taps: number[]): SettledTaps {
  const usual = median(gapsOf(taps))
  const single = taps.filter((t, i) => i === 0 || t - taps[i - 1]! > usual * 0.4)
  const whole: number[] = []
  const pace: number[] = []
  let filled = 0
  single.forEach((t, i) => {
    if (i > 0) {
      // The last three counts say how fast it is going now, so a slowing ending is not mistaken for missed taps.
      const here = median(pace.slice(-3)) || usual
      const gap = t - single[i - 1]!
      const near = Math.round(gap / here)
      const n = near > 1 && Math.abs(gap / near - here) < here * 0.2 ? near : 1
      for (let k = 1; k < n; k++) whole.push(single[i - 1]! + (gap * k) / n)
      filled += n - 1
      pace.push(gap / n)
    }
    whole.push(t)
  })
  let snapped = 0
  const times = whole.map((t) => {
    const attack = attackNear(samples, sampleRate, t, Math.min(0.07, usual * 0.2))
    if (attack !== null) snapped++
    return attack ?? t
  })
  return { times: times.filter((t, i) => i === 0 || t > times[i - 1]!), snapped, filled }
}

const HOP = 0.004
/** An attack has to stand this far above the sound just before it. */
const RISE = Math.log(1.8)

/** The clearest start of a sound within `reach` seconds, favouring the nearest. Null when nothing starts there. */
export function attackNear(samples: Float32Array, sampleRate: number, time: number, reach: number): number | null {
  const hop = Math.round(HOP * sampleRate)
  const first = Math.max(0, Math.floor((time - reach) * sampleRate) - 6 * hop)
  const frames = Math.floor((2 * reach * sampleRate) / hop) + 8
  const energy: number[] = []
  for (let f = 0; f < frames; f++) {
    let sum = 0
    for (let i = first + f * hop; i < first + (f + 1) * hop; i++) {
      // Differences bring out drums and tongued notes over held chords.
      const d = (samples[i] ?? 0) - 0.9 * (samples[i - 1] ?? 0)
      sum += d * d
    }
    energy.push(Math.sqrt(sum / hop))
  }
  const loudest = Math.max(...energy)
  if (loudest < 1e-4) return null
  const floor = loudest * 0.02
  let best: number | null = null
  let score = 0
  for (let f = 5; f < frames; f++) {
    const at = (first + f * hop) / sampleRate
    if (Math.abs(at - time) > reach || energy[f]! < loudest * 0.25) continue
    const before = (energy[f - 1]! + energy[f - 2]! + energy[f - 3]! + energy[f - 4]!) / 4
    const rise = Math.log((energy[f]! + floor) / (before + floor))
    const worth = rise * (1 - 0.5 * (Math.abs(at - time) / reach) ** 2)
    if (rise > RISE && worth > score) [best, score] = [at, worth]
  }
  return best
}

/** Plays the recording by itself, beyond the last set if need be, and says which second is being heard at any instant. */
export class TapPlayer {
  private ctx = new AudioContext({ latencyHint: 'interactive' })
  private node: AudioBufferSourceNode
  private startedAt = 0

  constructor(buffer: AudioBuffer, private readonly from: number, onEnd: () => void) {
    this.node = new AudioBufferSourceNode(this.ctx, { buffer })
    this.node.connect(this.ctx.destination)
    this.node.onended = onEnd
  }
  async start(): Promise<void> {
    await this.ctx.resume()
    this.startedAt = this.ctx.currentTime + 0.1
    this.node.start(this.startedAt, this.from)
  }
  /** `moment` is an event's timeStamp, so a busy window does not make a tap late. */
  secondAt(moment: number): number {
    const { contextTime = 0, performanceTime = 0 } = this.ctx.getOutputTimestamp()
    const heard = performanceTime ? contextTime + (moment - performanceTime) / 1000 : this.ctx.currentTime - (this.ctx.outputLatency || this.ctx.baseLatency)
    return this.from + heard - this.startedAt
  }
  stop(): void {
    this.node.onended = null
    void this.ctx.close()
  }
}
