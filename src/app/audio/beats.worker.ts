import { trackBeats, type BeatOptions, type BeatResult } from './beats'

export interface BeatJob { samples: Float32Array; sampleRate: number; options: Omit<BeatOptions, 'onProgress'> }
export type BeatReply = { progress: number } | { result: BeatResult }

self.onmessage = ({ data }: MessageEvent<BeatJob>) => {
  const reply = (message: BeatReply): void => self.postMessage(message)
  reply({ result: trackBeats(data.samples, data.sampleRate, { ...data.options, onProgress: (progress) => reply({ progress }) }) })
}
