/** Video and pictures: the chart or the stands, moving or still. */
import { useMemo, useState, type ReactNode } from 'react'
import { player } from '@app/audio/player'
import { useStore } from '@app/state/store'
import { Field, Select } from '@app/ui/kit'
import { compileShow } from '@core/motion'
import { labelOf } from '@core/ops'
import type { Media, PerformerId, Show } from '@core/types'
import { plural } from '@core/words'
import { clock } from '@share/phrases'
import type { SceneOptions } from '@share/scene'
import { estimateBytes, videoSeconds } from '@share/video'
import { useChoices, type Sound } from './choices'
import { Choice, countsOf, fileSize, setsIn, SetsPicker, Toggle, type Job, type Range } from './parts'

const CAMERAS: { value: SceneOptions['camera']; label: string }[] = [
  { value: 'box', label: 'Press box' },
  { value: 'director', label: 'Director on a ladder' },
  { value: 'front', label: 'Front row' },
  { value: 'field', label: 'Sideline' },
  { value: 'top', label: 'Overhead' },
  { value: 'performer', label: 'Through a performer’s eyes' },
]

/** A show without a recording has only clicks to offer. */
const soundFor = (show: Show, sound: Sound): Sound => (sound === 'music' && !show.music.audioId ? 'none' : sound)

export interface ScenePlan { look: SceneOptions; counts: { from: number; to: number }; /** The sets being pictured; a video has none. */ stills?: number[]; facts: string; action: string; job: Job }

/** Waits for a recording that is still being read, so a video made in the first seconds is not silent. */
async function soundOf(show: Show, from: number, to: number, sound: Sound): Promise<AudioBuffer | null> {
  if (sound === 'none') return null
  if (show.music.audioId && !player.getAudioBuffer())
    await new Promise<void>((done) => {
      const stop = player.subscribeAudio(() => finish())
      const late = setTimeout(() => finish(), 20_000)
      const finish = (): void => {
        stop()
        clearTimeout(late)
        done()
      }
    })
  return player.renderMix(from, to, { clicks: sound === 'clicks' })
}

export function useScenePlan(kind: 'video' | 'pictures' | null, show: Show, media: Media, range: Range, eyes: PerformerId | null): ScenePlan | null {
  const { scene, video, pictures } = useChoices()
  return useMemo(() => {
    if (!kind || !show.performers.length) return null
    const counts = countsOf(show, range)
    const height = Number(kind === 'video' ? video.size : pictures.size)
    const { close, ...rest } = scene
    const look: SceneOptions = { ...rest, width: (height * 16) / 9, height, ink: kind === 'pictures', around: close ? counts : null, eyes }
    const name = show.title.trim() || 'Show'
    const span = range.from === range.to ? `set ${show.sets[range.from]!.name}` : range.from === 0 && range.to === show.sets.length - 1 ? '' : `sets ${show.sets[range.from]!.name} to ${show.sets[range.to]!.name}`
    if (kind === 'pictures') {
      const sets = setsIn(range)
      const one = sets.length === 1
      return {
        look, counts, stills: sets,
        facts: one ? 'One picture' : `${plural(sets.length, 'picture')} in a zip file`,
        action: one ? 'Save picture' : 'Save pictures',
        job: {
          title: one ? 'Save picture' : 'Save pictures',
          fileName: [name, span || 'pictures'].join(' '),
          kind: one ? { name: 'Picture', extension: 'png' } : { name: 'Zip file', extension: 'zip' },
          make: async (report, signal) => {
            const { makePictures, zipPictures } = await import('@share/pictures')
            const files = await makePictures(show, media, look, sets, report, signal)
            return one ? files[0]!.bytes : zipPictures(files)
          },
        },
      }
    }
    const fps = Number(video.fps) as 30 | 60
    const seconds = videoSeconds(show, counts.from, counts.to)
    const sound = soundFor(show, video.sound)
    return {
      look, counts,
      facts: `${clock(seconds)} long, about ${fileSize(estimateBytes(look, fps, seconds, sound !== 'none'))}`,
      action: 'Save video',
      job: {
        title: 'Save video',
        fileName: [name, span].filter(Boolean).join(' '),
        kind: { name: 'Video', extension: 'mp4' },
        make: async (report, signal) => {
          const { makeVideo } = await import('@share/video')
          const file = await makeVideo(show, media, { scene: look, fps, ...counts, sound: await soundOf(show, counts.from, counts.to, sound), onProgress: report, signal })
          return { bytes: file.bytes, extension: file.kind }
        },
      },
    }
  }, [kind, show, media, range, eyes, scene, video, pictures])
}

export function SceneChoices({ kind, show, range, onRange, eyes, onEyes }: { kind: 'video' | 'pictures'; show: Show; range: Range; onRange: (r: Range) => void; eyes: PerformerId | null; onEyes: (id: PerformerId) => void }): ReactNode {
  const { scene, video, pictures, choose } = useChoices()
  const still = kind === 'pictures'
  return (
    <>
      <Choice label="Shows" value={scene.view} onChange={(v) => choose('scene', { view: v })} options={[{ value: 'chart', label: 'The chart' }, { value: 'stands', label: 'The stands' }]} />
      <SetsPicker show={show} range={range} onChange={onRange} />
      {scene.view === 'chart' ? (
        <>
          <Choice label="Close in" value={scene.close ? 'band' : 'field'} onChange={(v) => choose('scene', { close: v === 'band' })} options={[{ value: 'field', label: 'Whole field' }, { value: 'band', label: 'Around the band' }]} />
          <Choice label="Background" value={scene.ground} onChange={(v) => choose('scene', { ground: v })} options={[{ value: 'day', label: 'Light' }, { value: 'lot', label: 'Dark' }]} />
          <Toggle label="Labels" on={scene.labels} onChange={(v) => choose('scene', { labels: v })} />
          <Toggle label="Where everyone walks" on={scene.paths} onChange={(v) => choose('scene', { paths: v })} />
        </>
      ) : (
        <>
          <Field label="Camera"><Select value={scene.camera} options={CAMERAS} onChange={(v) => choose('scene', { camera: v })} /></Field>
          {scene.camera === 'performer' && <Field label="Whose eyes"><Select value={eyes ?? ''} options={show.performers.map((p) => ({ value: p.id, label: [labelOf(show, p), p.name].filter(Boolean).join(', ') }))} onChange={onEyes} /></Field>}
          <Choice label="Light" value={scene.mood} onChange={(v) => choose('scene', { mood: v })} options={[{ value: 'night', label: 'Night' }, { value: 'afternoon', label: 'Afternoon' }]} />
          <Toggle label="Section colors under their feet" on={scene.labels} onChange={(v) => choose('scene', { labels: v })} />
        </>
      )}
      <Toggle label={still ? 'Set number underneath' : 'Set and count underneath'} on={scene.strip} onChange={(v) => choose('scene', { strip: v })} />
      {still ? (
        <Choice label="Size" value={pictures.size} onChange={(v) => choose('pictures', { size: v })} options={[{ value: '1080', label: '1920 by 1080' }, { value: '2160', label: '3840 by 2160' }]} />
      ) : (
        <>
          <Choice label="Sound" value={soundFor(show, video.sound)} onChange={(v) => choose('video', { sound: v })} options={[...(show.music.audioId ? [{ value: 'music' as const, label: 'Music' }] : []), { value: 'clicks', label: show.music.audioId ? 'Music and clicks' : 'Clicks' }, { value: 'none', label: 'None' }]} />
          <Choice label="Size" value={video.size} onChange={(v) => choose('video', { size: v })} options={[{ value: '720', label: '720p', hint: 'Smaller file' }, { value: '1080', label: '1080p', hint: 'Sharper' }]} />
          <Choice label="Frames a second" value={video.fps} onChange={(v) => choose('video', { fps: v })} options={[{ value: '30', label: '30' }, { value: '60', label: '60', hint: 'Smoother, takes longer' }]} />
        </>
      )}
    </>
  )
}

/** Whose eyes to look through, starting with whoever is selected. */
export function useEyes(show: Show): [PerformerId | null, (id: PerformerId) => void] {
  const [picked, pick] = useState<PerformerId | null>(null)
  const selected = useStore((s) => s.selection[0])
  const known = compileShow(show).indexOf
  return [[picked, selected, show.performers[0]?.id].find((id) => id && known.has(id)) ?? null, pick]
}
