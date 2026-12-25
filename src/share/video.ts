/**
 * Video, one exact frame at a time. Nothing plays in real time: each frame's count comes from the tempo map, so the
 * picture lands on the music however slow the computer is.
 */
import type { Output, Quality, VideoCodec } from 'mediabunny'
import { countToTime, timeToCount } from '@core/music'
import type { Media, Show } from '@core/types'
import { openScene, type SceneOptions } from './scene'

export interface VideoOptions {
  scene: SceneOptions
  fps: 30 | 60
  from: number
  to: number
  /** Exactly as long as the drill between `from` and `to`, or null for a silent video. */
  sound: AudioBuffer | null
  onProgress?: (done: number) => void
  signal?: AbortSignal
}
export interface VideoFile {
  bytes: Uint8Array
  kind: 'mp4' | 'webm'
}

export const videoSeconds = (show: Show, from: number, to: number): number => countToTime(show.music, to) - countToTime(show.music, from)

/** A chart is mostly still, the stands are not. Good on a phone or a projector, small enough to send. */
const bitsPerSecond = ({ view, height }: SceneOptions, fps: number): number =>
  Math.round((view === 'chart' ? 3.2e6 : 9e6) * (height / 1080) ** 1.5 * (fps > 30 ? 1.4 : 1))
export const estimateBytes = (scene: SceneOptions, fps: number, seconds: number, sound: boolean): number => (seconds * (bitsPerSecond(scene, fps) + (sound ? SOUND_BITS : 0))) / 8
const SOUND_BITS = 160_000

export async function makeVideo(show: Show, media: Media, opts: VideoOptions): Promise<VideoFile> {
  const { AudioBufferSource, BufferTarget, CanvasSource, Mp4OutputFormat, Output, Quality, WebMOutputFormat, canEncodeAudio, canEncodeVideo, getFirstEncodableVideoCodec } = await import('mediabunny')
  const { scene: look, fps, from, to, sound, signal } = opts
  const size = { width: look.width, height: look.height, frameRate: fps }
  const quality: Quality = new Quality({ bitrate: bitsPerSecond(look, fps), bitrateMode: 'constant' })
  const soundQuality: Quality = new Quality({ bitrate: SOUND_BITS })

  // MP4 plays everywhere. The other kind is for computers that cannot make H.264 or AAC.
  const mp4 = (await canEncodeVideo('avc', { ...size, quality })) && (!sound || (await canEncodeAudio('aac', { numberOfChannels: sound.numberOfChannels, sampleRate: sound.sampleRate, quality: soundQuality })))
  const codec: VideoCodec | null = mp4 ? 'avc' : await getFirstEncodableVideoCodec(['vp9', 'vp8', 'av1'], { ...size, quality })
  if (!codec) throw new Error('This computer cannot make a video this size. Try 720p.')

  const target = new BufferTarget()
  const output: Output = new Output({ format: mp4 ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat(), target })
  const scene = await openScene(show, media, look)
  try {
    const picture = new CanvasSource(scene.canvas, { codec, quality })
    output.addVideoTrack(picture, { frameRate: fps })
    const track = sound ? new AudioBufferSource({ codec: mp4 ? 'aac' : 'opus', quality: soundQuality }) : null
    if (track) output.addAudioTrack(track)
    await output.start()

    const zero = countToTime(show.music, from)
    const frames = Math.max(1, Math.round(videoSeconds(show, from, to) * fps))
    let rested = performance.now()
    /** Samples of sound already in the file. */
    let heard = 0
    for (let i = 0; i < frames; i++) {
      signal?.throwIfAborted()
      // Sound goes in a second at a time, alongside the picture, so neither piles up waiting for the other.
      if (track && sound && i % fps === 0) {
        const upTo = soundBy(i, fps, frames, sound)
        if (upTo > heard) await track.add(cut(sound, heard, upTo))
        heard = upTo
      }
      scene.draw(Math.min(to, timeToCount(show.music, zero + i / fps)))
      await picture.add(i / fps, 1 / fps)
      if (performance.now() - rested > 60) {
        opts.onProgress?.((i + 1) / frames)
        // Lets the window draw the progress bar and hear the cancel button.
        await new Promise((resume) => setTimeout(resume))
        rested = performance.now()
      }
    }
    await output.finalize()
    opts.onProgress?.(1)
    return { bytes: new Uint8Array(target.buffer!), kind: mp4 ? 'mp4' : 'webm' }
  } catch (error) {
    if (output.state === 'started' || output.state === 'pending') await output.cancel()
    throw error
  } finally {
    scene.dispose()
  }
}

/** How many samples belong in the file by the end of the second that starts at `frame`. The last one takes what is left. */
export const soundBy = (frame: number, fps: number, frames: number, sound: { length: number; sampleRate: number }): number =>
  frame + fps >= frames ? sound.length : Math.min(sound.length, Math.round((frame / fps + 1) * sound.sampleRate))

function cut(sound: AudioBuffer, start: number, end: number): AudioBuffer {
  const { sampleRate, numberOfChannels } = sound
  const out = new AudioBuffer({ length: end - start, numberOfChannels, sampleRate })
  for (let c = 0; c < numberOfChannels; c++) out.copyToChannel(sound.getChannelData(c).subarray(start, end), c)
  return out
}
