/** Pictures of sets, from the same scene as the video. */
import { zipSync } from 'fflate'
import { compileShow } from '@core/motion'
import type { Media, Show } from '@core/types'
import { openScene, type SceneOptions } from './scene'
import { fileSafe } from './names'

export async function makePictures(show: Show, media: Media, look: SceneOptions, sets: number[], report?: (done: number) => void, signal?: AbortSignal): Promise<{ name: string; bytes: Uint8Array }[]> {
  const { spans } = compileShow(show)
  const scene = await openScene(show, media, look)
  const out: { name: string; bytes: Uint8Array }[] = []
  try {
    for (const i of sets) {
      signal?.throwIfAborted()
      scene.draw(spans[i]!.arrive, i)
      const blob = await new Promise<Blob | null>((done) => scene.canvas.toBlob(done, 'image/png'))
      if (!blob) throw new Error('The picture could not be made. Try a smaller size.')
      // The number in front keeps 2, 2A and 10 in show order in any folder.
      out.push({ name: `${String(i + 1).padStart(String(show.sets.length).length, '0')} Set ${fileSafe(show.sets[i]!.name)}.png`, bytes: new Uint8Array(await blob.arrayBuffer()) })
      report?.(out.length / sets.length)
    }
  } finally {
    scene.dispose()
  }
  return out
}

/** Pictures are already squeezed, so the zip only gathers them. */
export const zipPictures = (files: { name: string; bytes: Uint8Array }[]): Uint8Array => zipSync(Object.fromEntries(files.map((f) => [f.name, f.bytes])), { level: 0 })
