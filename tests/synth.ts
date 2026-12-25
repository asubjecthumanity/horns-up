/** Made-up music with beats at known times, for testing the beat tracker. */
export const RATE = 22050

const noise = (seed: number) => () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 31) - 1

/** Beat times for a list of [tempo, beats] stretches after `lead` seconds of silence. */
export function beatTimes(lead: number, ...stretches: [bpm: number, beats: number][]): number[] {
  const out: number[] = []
  let t = lead
  for (const [bpm, beats] of stretches) {
    for (let i = 0; i < beats; i++) {
      out.push(t)
      t += 60 / bpm
    }
  }
  return out
}

/** A short click on every beat. */
export function clicks(times: number[]): Float32Array {
  const out = new Float32Array(Math.ceil((times.at(-1)! + 1) * RATE))
  for (const t of times) strike(out, t, 0.03, (s) => 0.7 * Math.sin(2 * Math.PI * 1200 * s) * Math.exp(-s / 0.008))
  return out
}

function strike(out: Float32Array, at: number, seconds: number, sound: (s: number) => number): void {
  const from = Math.ceil(at * RATE)
  for (let i = Math.max(0, from); i < Math.min(out.length, (at + seconds) * RATE); i++) out[i]! += sound(i / RATE - at)
}

/** One turn of a brassy wave: eight harmonics, looked up rather than worked out for every sample. */
const BRASS = Float32Array.from({ length: 2048 }, (_, i) => {
  let v = 0
  for (let h = 1; h <= 8; h++) v += Math.sin((2 * Math.PI * h * i) / 2048) / h ** 1.2
  return v
})

/**
 * A small marching band: bass drum, snare, cymbal, low brass and a tune that is often off the beat, with players
 * a little early or late, a slow swell, quiet passages without drums, and a noisy stadium underneath.
 */
export function band(times: number[], opts: { seed?: number; sloppy?: number; crowd?: number; drums?: boolean } = {}): Float32Array {
  const { seed = 1, sloppy = 0.008, crowd = 0.02, drums = true } = opts
  const rand = noise(seed)
  const out = new Float32Array(Math.ceil((times.at(-1)! + 1.5) * RATE))
  const chords = [[58, 62, 65], [55, 58, 62], [51, 55, 58], [53, 57, 60]]
  const hz = (key: number): number => 440 * 2 ** ((key - 69) / 12)
  const late = (): number => rand() * sloppy
  const horn = (at: number, seconds: number, key: number, level: number): void => {
    const f = hz(key) * (1 + rand() * 0.004)
    strike(out, at, seconds, (s) => level * Math.min(1, s / 0.025, (seconds - s) / 0.03) * BRASS[Math.floor(f * s * 2048) & 2047]!)
  }
  const hiss = (at: number, level: number, decay: number): void => strike(out, at, decay * 6, (s) => level * rand() * Math.exp(-s / decay))
  times.forEach((t, i) => {
    const beat = (times[i + 1] ?? t + (t - times[i - 1]!)) - t
    const bar = i >> 2
    const swell = 0.6 + 0.4 * Math.sin((2 * Math.PI * i) / 37)
    const soft = bar % 16 >= 12
    const chord = chords[bar % 4]!
    if (i % 4 === 0) for (const key of chord) horn(t + late(), beat * 3.5, key, 0.03 * swell)
    horn(t + late(), beat * 0.8, chord[0]! - 12 - (i % 2 ? 5 : 0), 0.07 * swell)
    if (drums && !soft) {
      if (i % 2 === 0) strike(out, t + late(), 0.25, (s) => 0.4 * Math.sin(2 * Math.PI * (55 * s + 1.5 * (1 - Math.exp(-s / 0.02)))) * Math.exp(-s / 0.07))
      else hiss(t + late(), 0.25, 0.04)
      if (rand() > 0.2) hiss(t + beat / 2 + late(), 0.09, 0.02)
      if (rand() > 0.6) for (const q of [0.25, 0.75]) hiss(t + beat * q + late(), 0.08, 0.015)
      if (i % 16 === 0) hiss(t + late(), 0.15, 0.4)
    }
    const tune = chord[(i * 7) % 3]! + 12
    const push = rand()
    if (push > 0) horn(t + late(), beat * 0.9, tune, 0.08 * swell)
    else {
      horn(t + late(), beat * 0.4, tune, 0.07 * swell)
      horn(t + beat / 2 + late(), beat * 0.9, tune + 2, 0.08 * swell)
    }
  })
  for (let i = 0; i < out.length; i++) out[i]! += crowd * rand()
  return out
}

/** How well found beats match the real ones. Errors are in milliseconds. */
export function grade(found: number[], real: number[], tolerance = 0.07): { hit: number; extra: number; median: number; bias: number; p95: number } {
  const errors: number[] = []
  let j = 0
  for (const t of real) {
    while (j + 1 < found.length && Math.abs(found[j + 1]! - t) <= Math.abs(found[j]! - t)) j++
    if (found.length && Math.abs(found[j]! - t) <= tolerance) errors.push((found[j]! - t) * 1000)
  }
  const size = errors.map(Math.abs).sort((a, b) => a - b)
  const pick = (q: number): number => size[Math.min(size.length - 1, Math.floor(q * size.length))] ?? Infinity
  return { hit: errors.length / real.length, extra: (found.length - errors.length) / real.length, median: pick(0.5), p95: pick(0.95), bias: errors.reduce((a, b) => a + b, 0) / (errors.length || 1) }
}
