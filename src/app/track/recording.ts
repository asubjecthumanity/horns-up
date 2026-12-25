/** The recording behind the show: choosing one, reading it, and its picture for the strip. */
import { useEffect, useMemo, useState, useSyncExternalStore, type DragEvent } from 'react'
import { newId } from '@core/ids'
import { parseMidi } from '@core/import/midi'
import { parseMusicXml } from '@core/import/musicxml'
import { MusicFileError } from '@core/import/score'
import { peakBetween, type Peaks } from '@app/audio/peaks'
import { player } from '@app/audio/player'
import { useStore } from '@app/state/store'
import type { Loudness } from './draw'

/** Every kind the window can play, on Mac and Windows alike. */
const TYPES: Record<string, string> = { mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', ogg: 'audio/ogg' }
export const SCORES = ['musicxml', 'mxl', 'xml', 'mid', 'midi']
export const extensionOf = (name: string): string => name.split('.').pop()?.toLowerCase() ?? ''
export const isRecording = (name: string): boolean => extensionOf(name) in TYPES
export const isScore = (name: string): boolean => SCORES.includes(extensionOf(name))

export type RecordingState = 'none' | 'reading' | 'ready' | 'failed'
export interface Recording { state: RecordingState; loudness: Loudness | null; duration: number; buffer: AudioBuffer | null }

/** Long enough for the longest show on an old laptop. The player says so itself when a file is bad; this ends the waiting. */
const GIVE_UP = 40000

/** The player decodes the show's recording; this follows it, and knows when what it holds is still the previous one. */
export function useRecording(): Recording {
  const bytes = useStore((s) => (s.show?.music.audioId ? (s.media[s.show.music.audioId]?.data ?? null) : null))
  const wanted = useStore((s) => !!s.show?.music.audioId)
  const peaks = useSyncExternalStore(player.subscribeAudio, player.getPeaks)
  const [read, setRead] = useState<{ bytes: Uint8Array | null; peaks: Peaks | null; late: boolean }>({ bytes: null, peaks: null, late: false })
  useEffect(() => {
    // Peaks that were already there when the bytes changed belong to another file, unless this is the first look.
    setRead((old) => (peaks && (old.bytes === bytes || old.bytes === null) ? { bytes, peaks, late: false } : { bytes, peaks: old.peaks === peaks ? null : peaks, late: false }))
    if (!bytes || peaks) return
    const timer = window.setTimeout(() => setRead((old) => ({ ...old, late: true })), GIVE_UP)
    return () => window.clearTimeout(timer)
  }, [bytes, peaks])
  const mine = bytes && read.bytes === bytes && read.peaks === peaks ? peaks : null
  const loudness = useMemo(() => mine && evenLoudness(mine), [mine])
  const state = !wanted ? 'none' : mine ? 'ready' : !bytes || read.late ? 'failed' : 'reading'
  return { state, loudness, duration: mine?.duration ?? 0, buffer: mine ? player.getAudioBuffer() : null }
}

/** Quiet recordings still fill the strip. */
function evenLoudness(peaks: Peaks): Loudness {
  const [low, high] = peakBetween(peaks, 0, peaks.duration)
  const k = 1 / Math.max(0.05, high, -low)
  return (from, to) => {
    const [a, b] = peakBetween(peaks, from, to)
    return [a * k, b * k]
  }
}

async function playable(data: Uint8Array): Promise<boolean> {
  try {
    // Decoding empties the memory it is given.
    await new OfflineAudioContext(1, 1, 48000).decodeAudioData(data.slice().buffer)
    return true
  } catch {
    return false
  }
}

export async function chooseRecording(): Promise<void> {
  const file = await window.desk.openFile({ title: 'Choose a recording', filters: [{ name: 'Recordings', extensions: Object.keys(TYPES) }] })
  if (file) await addRecording(file.name, file.data)
}

/** Puts a recording under the show. Checks that it can be played first, so a bad file changes nothing. */
export async function addRecording(name: string, data: Uint8Array): Promise<boolean> {
  const s = useStore.getState()
  const type = TYPES[extensionOf(name)]
  if (!type) {
    s.toast(`${name} is not a recording this app can play. Use mp3, wav, m4a, aac, flac or ogg.`, 'bad')
    return false
  }
  const showId = s.show.id
  if (!(await playable(data))) {
    s.toast(`${name} could not be read. It may be damaged or copy-protected. Try exporting it as mp3 or wav.`, 'bad')
    return false
  }
  const now = useStore.getState()
  if (now.show?.id !== showId) return false
  const id = newId('audio')
  const { audioId: before, anchors } = now.show.music
  now.addMedia(id, { name, type, data })
  // The old beats belong to the old recording. They can be kept when this is only a better copy of it.
  now.apply(before ? 'Replace recording' : 'Add recording', (show) => ({ ...show, music: { ...show.music, audioId: id, audioName: name, anchors: [] } }))
  if (before && anchors.length)
    now.toast('New recording added. Its beats still need finding.', 'info', {
      label: 'Keep the old beats',
      run: () => useStore.getState().apply('Keep the old beats', (show) => ({ ...show, music: { ...show.music, anchors } })),
    })
  return true
}

/** Lets a part of the window take dropped files. `over` is true while one hangs above it. */
export function useFileDrop(take: (name: string, data: Uint8Array) => void): { over: boolean; handlers: Record<'onDragOver' | 'onDragLeave' | 'onDrop', (e: DragEvent) => void> } {
  const [over, setOver] = useState(false)
  return {
    over,
    handlers: {
      onDragOver: (e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
        setOver(true)
      },
      onDragLeave: (e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
      },
      onDrop: (e) => {
        setOver(false)
        const file = e.dataTransfer.files[0]
        if (!file) return
        e.preventDefault()
        void file.arrayBuffer().then((data) => take(file.name, new Uint8Array(data)))
      },
    },
  }
}

/** A dropped file is either the recording or its score. */
export function takeMusicFile(name: string, data: Uint8Array): void {
  if (isScore(name)) openScore(name, data)
  else void addRecording(name, data)
}

export async function chooseScore(): Promise<void> {
  const file = await window.desk.openFile({ title: 'Choose a score', filters: [{ name: 'MusicXML or MIDI', extensions: SCORES }] })
  if (file) openScore(file.name, file.data)
}

function openScore(name: string, data: Uint8Array): void {
  const s = useStore.getState()
  try {
    const score = ['mid', 'midi'].includes(extensionOf(name)) ? parseMidi(data) : parseMusicXml(data)
    s.setUi({ dialog: { kind: 'score', props: { name, score } } })
  } catch (e) {
    s.toast(e instanceof MusicFileError ? e.message : `${name} could not be read. Export it from your notation program again.`, 'bad')
  }
}
