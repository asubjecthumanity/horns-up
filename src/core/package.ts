/** The saved file: a zip holding show.json plus a media folder, so audio and prop images travel with the show. */
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import { repairShow } from './repair'
import type { Media, Show } from './types'

export const FORMAT_VERSION = 1

export class ShowFileError extends Error {}

/** Far beyond any real show, and well within what a computer can hold. A small file can claim to unpack to anything. */
const MOST = { show: 200e6, media: 2e9 }

export function packShow(show: Show, media: Media = {}): Uint8Array {
  const files: Zippable = {
    'show.json': [strToU8(JSON.stringify(show)), { level: 6 }],
    'media.json': strToU8(JSON.stringify(Object.fromEntries(Object.entries(media).map(([id, m]) => [id, { name: m.name, type: m.type }])))),
  }
  // Audio and images are already compressed.
  for (const [id, m] of Object.entries(media)) files[`media/${id}`] = [m.data, { level: 0 }]
  return zipSync(files)
}

export function unpackShow(bytes: Uint8Array): { show: Show; media: Media } {
  let files: Record<string, Uint8Array>
  let room = MOST.media
  let tooBig = false
  try {
    files = unzipSync(bytes, {
      filter: (file) => {
        const fits = file.name.startsWith('media/') ? (room -= file.originalSize) >= 0 : file.originalSize <= MOST.show
        tooBig ||= !fits
        return fits
      },
    })
  } catch {
    throw new ShowFileError('This file is damaged or is not a show file.')
  }
  if (tooBig) throw new ShowFileError('This file claims to hold far more than any show does, so it was not opened. It may be damaged.')
  const json = files['show.json']
  if (!json) throw new ShowFileError('This file has no show inside it.')
  let raw: unknown
  try {
    raw = JSON.parse(strFromU8(json))
  } catch {
    throw new ShowFileError('The show inside this file could not be read.')
  }
  if (typeof raw === 'object' && raw && (raw as Show).version > FORMAT_VERSION) throw new ShowFileError('This show was saved by a newer version of the app. Update the app to open it.')
  const repaired = repairShow(raw)
  if (!repaired) throw new ShowFileError('This file has no show inside it.')
  const show = { ...repaired, version: FORMAT_VERSION }
  const media: Media = {}
  try {
    const index = JSON.parse(strFromU8(files['media.json'] ?? strToU8('{}'))) as Record<string, { name: string; type: string }>
    for (const [id, m] of Object.entries(index)) {
      const data = files[`media/${id}`]
      if (data) media[id] = { name: String(m.name), type: String(m.type), data }
    }
  } catch {
    // A show without its audio is still worth opening.
  }
  return { show, media }
}
