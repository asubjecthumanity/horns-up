import type { BeatOptions, BeatResult } from './beats'
import type { BeatJob, BeatReply } from './beats.worker'

const RATE = 22050

/** Finds the beats in a decoded recording without holding up the window. `hint` is a tempo, or a range to stay in. */
export async function detectBeats(
  buffer: AudioBuffer,
  hint?: number | Pick<BeatOptions, 'bpm' | 'min' | 'max'>,
  onProgress?: (fraction: number) => void,
): Promise<BeatResult> {
  // The browser mixes to mono and thins the samples on its own thread, leaving a tenth of the data to hand over.
  const offline = new OfflineAudioContext(1, Math.ceil(buffer.duration * RATE), RATE)
  const source = new AudioBufferSourceNode(offline, { buffer })
  source.connect(offline.destination)
  source.start()
  const samples = (await offline.startRendering()).getChannelData(0).slice()

  const worker = new Worker(new URL('./beats.worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise<BeatResult>((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<BeatReply>) => ('result' in data ? resolve(data.result) : onProgress?.(data.progress))
      worker.onerror = (e) => reject(new Error(e.message || 'Beat detection stopped'))
      const job: BeatJob = { samples, sampleRate: RATE, options: typeof hint === 'number' ? { bpm: hint } : (hint ?? {}) }
      worker.postMessage(job, [samples.buffer])
    })
  } finally {
    worker.terminate()
  }
}
