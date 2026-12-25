/** Reads the clock out of a Standard MIDI File: tempo, time signatures, markers and length. */
import { layOut, MusicFileError, pulsesInQuarters, sum, type Bar, type BarEvent, type ScoreImport } from './score'

interface TrackFacts {
  tempos: { tick: number; bpm: number }[]
  meters: { tick: number; beats: number; unit: number }[]
  markers: { tick: number; label: string }[]
  name: string
  /** Tick at which the last note is let go, and at which the track itself ends. */
  lastNote: number
  end: number
}

const DAMAGED = 'This MIDI file is damaged or cut off. Export it from your music program again.'

export function parseMidi(data: Uint8Array): ScoreImport {
  const header = findChunk(data, 'MThd', 0)
  if (!header || header.end - header.start < 6) throw new MusicFileError('This is not a MIDI file. Choose a file ending in .mid or .midi.')
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const format = view.getUint16(header.start)
  const division = view.getUint16(header.start + 4)
  if (format > 1) throw new MusicFileError('This MIDI file holds several separate songs. Export the one you need as an ordinary MIDI file.')
  if (division & 0x8000 || !division) throw new MusicFileError('This MIDI file is timed in film frames and has no beats to count. Export it again with a normal beat clock.')

  const tracks: TrackFacts[] = []
  for (let chunk = findChunk(data, 'MTrk', header.end); chunk; chunk = findChunk(data, 'MTrk', chunk.end)) tracks.push(readTrack(data.subarray(chunk.start, chunk.end)))
  if (!tracks.length) throw new MusicFileError(DAMAGED)

  const warnings: string[] = []
  const quarters = <T extends { tick: number }>(list: T[]): (Omit<T, 'tick'> & { at: number })[] =>
    list.map(({ tick, ...rest }) => ({ ...rest, at: tick / division })).sort((a, b) => a.at - b.at)
  const tempos = quarters(tracks.flatMap((t) => t.tempos))
  const meters = quarters(tracks.flatMap((t) => t.meters)).filter((m, i, list) => list[i + 1]?.at !== m.at)
  const markers = quarters(tracks.flatMap((t) => t.markers))
  // Tracks often run on in silence. Only a file without notes, such as an exported tempo map, is taken at its full length.
  const end = Math.max(...tracks.map((t) => t.lastNote)) / division || Math.max(...tracks.map((t) => t.end)) / division
  if (!tempos.length) warnings.push('This MIDI file has no tempo, so it is set to 120. Change it in the music panel.')
  if (!meters.length) warnings.push('This MIDI file has no time signature, so it is counted in 4/4.')
  if (!meters.length || meters[0]!.at > 0) meters.unshift({ at: 0, beats: 4, unit: 4 })

  const events: BarEvent[] = [
    ...tempos.map((t) => ({ at: t.at, kind: 'tempo' as const, bpm: t.bpm })),
    ...markers.map((m) => ({ at: m.at, kind: 'mark' as const, label: m.label })),
  ]
  const bars: Bar[] = []
  let tempo = 120
  // A note held a hair past the last barline does not make a new measure.
  for (const [i, m] of meters.entries()) {
    const pulses = pulsesInQuarters(m.beats, m.unit)
    const until = meters[i + 1]?.at ?? Math.max(end, bars.length ? 0 : sum(pulses))
    for (let at = m.at; at < until - (i < meters.length - 1 ? 1e-6 : 0.125); at += sum(pulses)) {
      const length = i < meters.length - 1 ? Math.min(sum(pulses), until - at) : sum(pulses)
      const inside = events.filter((e) => e.at >= at - 1e-6 && e.at < at + length - 1e-6).map((e) => ({ ...e, at: Math.max(0, e.at - at) }))
      bars.push({ number: bars.length + 1, beats: m.beats, unit: m.unit, pulses, length, tempo, events: inside })
      tempo = inside.findLast((e) => e.kind === 'tempo')?.bpm ?? tempo
    }
  }
  markPickup(bars, warnings)
  const conductor = tracks[0]!
  return {
    // The first track is named after an instrument unless it holds only the tempo.
    title: format === 1 && !conductor.lastNote ? conductor.name : '',
    composer: '',
    ...layOut(bars, warnings),
    warnings,
  }
}

/** MIDI has no pickups, only a short first measure with its own time signature. */
function markPickup(bars: Bar[], warnings: string[]): void {
  const [first, second] = bars
  if (!first || !second || first.unit !== second.unit || first.length > sum(second.pulses) - 1e-6 || first.beats === second.beats) return
  bars[0] = { ...first, beats: second.beats, pulses: second.pulses }
  bars.forEach((b, i) => (b.number = i))
  warnings.push('The first measure is shorter than the rest, so it is counted as a pickup.')
}

function findChunk(data: Uint8Array, type: string, from: number): { start: number; end: number } | null {
  const isType = (i: number): boolean => [...type].every((c, k) => data[i + k] === c.charCodeAt(0))
  // The header may sit inside a RIFF wrapper; after it, chunks follow one another.
  for (let i = from; i + 8 <= data.length; ) {
    const size = ((data[i + 4]! << 24) | (data[i + 5]! << 16) | (data[i + 6]! << 8) | data[i + 7]!) >>> 0
    if (isType(i)) return { start: i + 8, end: Math.min(data.length, i + 8 + size) }
    i += type === 'MThd' ? 1 : 8 + size
  }
  return null
}

function readTrack(d: Uint8Array): TrackFacts {
  const facts: TrackFacts = { tempos: [], meters: [], markers: [], name: '', lastNote: 0, end: 0 }
  let i = 0
  let tick = 0
  let status = 0
  const number = (): number => {
    let v = 0
    for (let n = 0; n < 4; n++) {
      const b = d[i++]
      if (b === undefined) throw new MusicFileError(DAMAGED)
      v = v * 128 + (b & 0x7f)
      if (b < 0x80) break
    }
    return v
  }
  while (i < d.length) {
    tick += number()
    facts.end = tick
    if (d[i]! >= 0x80) status = d[i++]!
    if (status === 0xff) {
      const type = d[i++]
      const size = number()
      const body = d.subarray(i, i + size)
      i += size
      if (type === 0x2f) break
      if (type === 0x51 && size === 3) {
        const micros = (body[0]! << 16) | (body[1]! << 8) | body[2]!
        // Tempo is stored as whole microseconds, so 144 comes back as 143.99988.
        if (micros) facts.tempos.push({ tick, bpm: Math.round(6e10 / micros) / 1000 })
      } else if (type === 0x58 && size >= 2 && body[0]) facts.meters.push({ tick, beats: body[0], unit: 2 ** body[1]! })
      else if (type === 0x06 && size) facts.markers.push({ tick, label: readWords(body) })
      else if (type === 0x03 && !facts.name) facts.name = readWords(body)
    } else if (status === 0xf0 || status === 0xf7) i += number()
    else if (status >= 0x80 && status < 0xf0) {
      const kind = status >> 4
      if (kind === 8 || kind === 9) facts.lastNote = tick
      i += kind === 0xc || kind === 0xd ? 1 : 2
    } else throw new MusicFileError(DAMAGED)
    if (i > d.length) throw new MusicFileError(DAMAGED)
  }
  return facts
}

function readWords(body: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(body).trim()
  } catch {
    return new TextDecoder('windows-1252').decode(body).trim()
  }
}
