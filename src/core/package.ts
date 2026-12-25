/** The saved file: a zip holding show.json plus a media folder, so audio and prop images travel with the show. */
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import type { DrillSet, Media, Show } from './types'

export const FORMAT_VERSION = 1

export class ShowFileError extends Error {}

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
  try {
    files = unzipSync(bytes)
  } catch {
    throw new ShowFileError('This file is damaged or is not a show file.')
  }
  const json = files['show.json']
  if (!json) throw new ShowFileError('This file has no show inside it.')
  let raw: unknown
  try {
    raw = JSON.parse(strFromU8(json))
  } catch {
    throw new ShowFileError('The show inside this file could not be read.')
  }
  const show = repairShow(raw)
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

/** Accepts older or hand-edited documents: fills in what is missing and drops references to people who are gone. */
export function repairShow(raw: unknown): Show {
  const s = raw as Show
  if (!s || typeof s !== 'object' || s.format !== 'drill-show') throw new ShowFileError('This file is not a show.')
  if (s.version > FORMAT_VERSION) throw new ShowFileError('This show was saved by a newer version of the app. Update the app to open it.')
  if (!Array.isArray(s.sets) || !Array.isArray(s.performers) || !s.field) throw new ShowFileError('This show is missing its sets or performers.')
  const people = new Set(s.performers.map((p) => p.id))
  const known = (id: string | null): boolean => id === null || people.has(id)
  const finite = (p: { x: number; y: number } | undefined): boolean => !!p && Number.isFinite(p.x) && Number.isFinite(p.y)
  let prev: DrillSet | undefined
  const sets = s.sets.map((set, i): DrillSet => {
    const positions: DrillSet['positions'] = {}
    for (const p of s.performers) {
      const here = set.positions?.[p.id]
      positions[p.id] = finite(here) ? { x: here!.x, y: here!.y } : (prev?.positions[p.id] ?? { x: 0, y: 0 })
    }
    const next: DrillSet = {
      ...set,
      name: String(set.name ?? i + 1),
      counts: i === 0 ? 0 : Math.max(1, Math.round(set.counts) || 8),
      hold: Math.max(0, Math.round(set.hold) || 0),
      positions,
      facings: Object.fromEntries(Object.entries(set.facings ?? {}).filter(([id, f]) => people.has(id) && Number.isFinite(f))),
      forms: (set.forms ?? []).map((f) => ({ ...f, slots: f.slots.filter(known) })).filter((f) => f.slots.length > 0),
      moves: (set.moves ?? []).map((m) => ({ ...m, performerIds: m.performerIds.filter((id) => people.has(id)) })).filter((m) => m.performerIds.length > 0),
      props: set.props ?? {},
      notes: set.notes ?? [],
      ink: set.ink ?? [],
    }
    prev = next
    return next
  })
  return {
    ...s,
    version: FORMAT_VERSION,
    sections: s.sections ?? [],
    props: s.props ?? [],
    revisions: s.revisions ?? [],
    notes: s.notes ?? '',
    sets,
  }
}
