/** The waveform picture: lowest and highest sample in blocks of growing size, so any zoom draws quickly. */
export interface PeakLevel { samplesPerPeak: number; min: Float32Array; max: Float32Array }
export interface Peaks { sampleRate: number; duration: number; levels: PeakLevel[] }

/** The parts of an AudioBuffer that matter here. */
export type Samples = Pick<AudioBuffer, 'sampleRate' | 'length' | 'numberOfChannels' | 'getChannelData'>

const FINEST = 256
const STEP = 4

export function buildPeaks(audio: Samples): Peaks {
  const count = Math.ceil(audio.length / FINEST)
  const min = new Float32Array(count)
  const max = new Float32Array(count)
  for (let c = 0; c < audio.numberOfChannels; c++) {
    const data = audio.getChannelData(c)
    for (let p = 0; p < count; p++) {
      let lo = min[p]!
      let hi = max[p]!
      const end = Math.min(data.length, (p + 1) * FINEST)
      for (let i = p * FINEST; i < end; i++) {
        const v = data[i]!
        if (v < lo) lo = v
        else if (v > hi) hi = v
      }
      min[p] = lo
      max[p] = hi
    }
  }
  const levels: PeakLevel[] = [{ samplesPerPeak: FINEST, min, max }]
  while (levels.at(-1)!.min.length > 256) levels.push(coarser(levels.at(-1)!))
  return { sampleRate: audio.sampleRate, duration: audio.length / audio.sampleRate, levels }
}

function coarser(level: PeakLevel): PeakLevel {
  const count = Math.ceil(level.min.length / STEP)
  const min = new Float32Array(count)
  const max = new Float32Array(count)
  for (let i = 0; i < level.min.length; i++) {
    const p = Math.floor(i / STEP)
    min[p] = Math.min(min[p]!, level.min[i]!)
    max[p] = Math.max(max[p]!, level.max[i]!)
  }
  return { samplesPerPeak: level.samplesPerPeak * STEP, min, max }
}

/** Lowest and highest sample between two moments: one column of the waveform, whatever the tempo there. */
export function peakBetween(peaks: Peaks, from: number, to: number): [min: number, max: number] {
  const wanted = (to - from) * peaks.sampleRate
  const level = peaks.levels.findLast((l) => l.samplesPerPeak <= wanted) ?? peaks.levels[0]!
  const perSecond = peaks.sampleRate / level.samplesPerPeak
  const first = Math.max(0, Math.floor(from * perSecond))
  const last = Math.min(level.min.length, Math.max(first + 1, Math.ceil(to * perSecond)))
  let lo = 0
  let hi = 0
  for (let p = first; p < last; p++) {
    if (level.min[p]! < lo) lo = level.min[p]!
    if (level.max[p]! > hi) hi = level.max[p]!
  }
  return [lo, hi]
}
