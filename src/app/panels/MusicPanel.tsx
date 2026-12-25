import { useEffect, useRef, useState, type ReactNode } from 'react'
import { pickupOf, setPickup } from '@core/counts'
import { compileShow } from '@core/motion'
import {
  addMark, addTempoChange, applyBeats, bpmAt, countsPerMeasure, countToTime, measureAt, removeMark, removeTempoChange, setMeterAt, setTempo, shiftAudio, timeToCount,
} from '@core/music'
import type { Music } from '@core/types'
import { plural } from '@core/words'
import { doubleBeats, halveBeats, type BeatResult } from '@app/audio/beats'
import { detectBeats } from '@app/audio/detectBeats'
import { useStore } from '@app/state/store'
import { undoThis } from '@app/state/undo'
import { CountsDialog, type CountsJob } from '@app/track/CountsDialog'
import { chooseRecording, chooseScore, takeMusicFile, useFileDrop, useRecording, type Recording } from '@app/track/recording'
import { RecordedTempo } from '@app/track/RecordedTempo'
import { nextLetter } from '@app/track/StripMenu'
import { seconds } from '@app/track/words'
import { Button, Field, IconButton, NumberInput, Select, Switch, TextInput } from '@app/ui/kit'
import { Icon } from '@app/ui/Icon'
import { Block } from './parts'
import { TapAlong } from './TapAlong'
import './music-panel.css'

const editMusic = (label: string, edit: (m: Music) => Music, merge?: string): void =>
  useStore.getState().apply(label, (show) => ({ ...show, music: edit(show.music) }), merge ? { merge } : undefined)

export function MusicPanel(): ReactNode {
  const recording = useRecording()
  const drop = useFileDrop(takeMusicFile)
  const has = useStore((s) => !!s.show.music.audioId)
  const [job, setJob] = useState<CountsJob | null>(null)
  const [tapping, setTapping] = useState(false)
  useEffect(() => {
    if (!recording.buffer) setTapping(false)
  }, [recording.buffer])
  return (
    <div className="mp" data-drop={drop.over} {...drop.handlers}>
      {tapping && recording.buffer ? (
        <TapAlong buffer={recording.buffer} onClose={() => setTapping(false)} />
      ) : (
        <>
          {has ? <RecordingBlock recording={recording} onTap={() => setTapping(true)} /> : <NoRecording />}
          <TempoBlock onJob={setJob} />
          <BarsBlock onJob={setJob} />
          <LettersBlock onJob={setJob} />
        </>
      )}
      {job && <CountsDialog job={job} onClose={() => setJob(null)} />}
    </div>
  )
}

function NoRecording(): ReactNode {
  return (
    <section className="section mp-start">
      <div className="mp-drop">
        <Icon name="music" size={26} />
        <h3>Drop your recording here</h3>
        <p className="quiet-text">The app finds the beats, so counts, sets and playback follow the music as it is really played.</p>
        <Button look="primary" onClick={() => void chooseRecording()}>Choose a recording</Button>
        <p className="quiet-text">mp3, wav, m4a, aac, flac or ogg</p>
      </div>
      <div className="mp-or">
        <p className="quiet-text">Written the music down? Bring in its bars, letters and tempo.</p>
        <Button icon="sheet" wide onClick={() => void chooseScore()}>Import from MusicXML or MIDI</Button>
      </div>
      <p className="quiet-text">With neither, set a tempo below and start writing.</p>
    </section>
  )
}

// ───────────────────────── The recording

interface Found extends BeatResult {
  /** The beats left out when it was halved, in case those were the right ones. */
  between?: number[]
}
/** What each lining-up came from, so half and double time need no second listen. Kept by identity, so undo finds the right one. */
const foundFrom = new WeakMap<Music['anchors'], Found>()

function RecordingBlock({ recording, onTap }: { recording: Recording; onTap: () => void }): ReactNode {
  const music = useStore((s) => s.show.music)
  const total = useStore((s) => compileShow(s.show).total)
  const mapped = music.anchors.length > 1
  const counts = recording.duration ? Math.max(0, Math.floor(timeToCount(music, recording.duration))) : 0
  const remove = (): void => {
    editMusic('Remove recording', (m) => {
      const { audioId: _file, audioName: _name, ...rest } = m
      return { ...rest, anchors: [] }
    })
    useStore.getState().toast('Recording removed', 'info', undoThis())
  }
  return (
    <section className="section mp-recording">
      <header>
        <Icon name="music" size={16} />
        <h3 className="truncate" title={music.audioName}>{music.audioName ?? 'Recording'}</h3>
        <IconButton icon="folder" label="Replace the recording" onClick={() => void chooseRecording()} />
        <IconButton icon="trash" label="Remove the recording" onClick={remove} />
      </header>
      {recording.state === 'reading' && <p className="quiet-text" role="status">Reading the recording…</p>}
      {recording.state === 'failed' && (
        <>
          <p className="mp-warn">This recording could not be read. Replace it with an mp3 or wav copy.</p>
          <Button onClick={() => void chooseRecording()}>Choose another file</Button>
        </>
      )}
      {recording.buffer && (
        <>
          <p className="quiet-text">
            {seconds(recording.duration)}{mapped ? `, ${plural(counts, 'count')}. ${total === 0 ? 'No sets are on it yet.' : counts > total + 1 ? `Your sets cover the first ${total}.` : 'Your sets cover all of it.'}` : '. The counts follow the tempo list until the beats are found.'}
          </p>
          <FindBeats key={music.audioId} buffer={recording.buffer} music={music} onTap={onTap} />
          <FirstCount music={music} />
        </>
      )}
      <div className="mp-or">
        <Button icon="sheet" wide onClick={() => void chooseScore()}>Import bars and letters from a score</Button>
      </div>
    </section>
  )
}

/** The tempo the show was given narrows the search. 144 alone is only where every new show starts, so it says nothing. */
function tempoHint({ tempo }: Music): Parameters<typeof detectBeats>[1] {
  const bpms = tempo.map((t) => t.bpm)
  if (bpms.length === 1) return bpms[0] === 144 ? undefined : bpms[0]
  return { min: Math.min(...bpms) / 1.25, max: Math.max(...bpms) * 1.25 }
}

function FindBeats({ buffer, music, onTap }: { buffer: AudioBuffer; music: Music; onTap: () => void }): ReactNode {
  const { audioId } = music
  const mapped = music.anchors.length > 1
  const found = foundFrom.get(music.anchors)
  const [progress, setProgress] = useState<number | null>(null)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const put = (result: Found, label: string): void =>
    editMusic(label, (m) => {
      const beats = applyBeats({ ...m, anchors: [] }, result.beats, 0)
      foundFrom.set(beats.anchors, result)
      // One plain tempo is a guess; keep it honest for when the recording is gone. A score's own tempo marks stay.
      return m.tempo.length === 1 ? { ...beats, tempo: [{ count: 0, bpm: Math.round(result.bpm) }] } : beats
    })
  const find = async (): Promise<void> => {
    setProgress(0)
    try {
      const result = await detectBeats(buffer, tempoHint(useStore.getState().show.music), (f) => alive.current && setProgress(f))
      if (!alive.current || useStore.getState().show?.music.audioId !== audioId) return
      if (result.beats.length < 4) useStore.getState().toast('No steady beat was found in this recording. Tap along instead.', 'bad')
      else put(result, 'Find the beats')
    } catch {
      useStore.getState().toast('Finding the beats stopped partway. Try again, or tap along instead.', 'bad')
    }
    if (alive.current) setProgress(null)
  }
  const nudge = (by: number): void =>
    editMusic('Move the first count', (m) => {
      const anchors = m.anchors.map((a) => ({ ...a, count: a.count + by }))
      if (found) foundFrom.set(anchors, found)
      return { ...m, anchors }
    })

  if (progress !== null)
    return (
      <div className="mp-progress">
        <span>Listening for the beats</span>
        <div role="progressbar" aria-label="Finding the beats" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}><i style={{ width: `${progress * 100}%` }} /></div>
      </div>
    )
  if (!mapped || !found)
    return (
      <>
        {mapped && <p className="quiet-text">The counts are lined up with this recording.</p>}
        <div className="pair">
          <Button look={mapped ? 'plain' : 'primary'} onClick={() => void find()}>{mapped ? 'Find again' : 'Find the beats'}</Button>
          <Button onClick={onTap}>Tap along</Button>
        </div>
      </>
    )
  const { bpm, beats, between } = found
  const halve = (): void => put({ ...found, beats: halveBeats(beats), between: halveBeats(beats, 1), bpm: bpm / 2 }, 'Half as many beats')
  const double = (): void => put({ ...found, beats: between ? [...beats, ...between].sort((a, b) => a - b) : doubleBeats(beats), between: undefined, bpm: bpm * 2 }, 'Twice as many beats')
  return (
    <>
      <div className="mp-found">
        <span className="mp-bpm">{Math.round(bpm)}</span>
        <span>beats a minute<span className="quiet-text">{plural(beats.length, 'beat')} found</span></span>
      </div>
      {found.confidence < 0.55 && <p className="mp-warn">The beat was hard to hear in places. Play it with the metronome on, and tap along where it drifts.</p>}
      <Choice label="Wrong speed?">
        <span className="pair">
          <Button disabled={bpm < 40} onClick={halve}>Half, {Math.round(bpm / 2)}</Button>
          <Button disabled={bpm > 240} onClick={double}>Double, {Math.round(bpm * 2)}</Button>
        </span>
      </Choice>
      {between && <Button onClick={() => put({ ...found, beats: between, between: beats }, 'Use the beats between')}>Use the beats in between instead</Button>}
      <Choice label="Is count 1 on the wrong beat?">
        <span className="pair">
          <Button icon="left" onClick={() => nudge(1)}>One earlier</Button>
          <Button icon="right" onClick={() => nudge(-1)}>One later</Button>
        </span>
      </Choice>
      <div className="pair">
        <Button onClick={() => void find()}>Find again</Button>
        <Button onClick={onTap}>Tap along</Button>
      </div>
    </>
  )
}

/** A question answered with buttons. Not a Field: that is a label, and pressing its words would press the first button. */
const Choice = ({ label, children }: { label: string; children: ReactNode }): ReactNode => (
  <div className="field" role="group" aria-label={label}>
    <span className="field-label" aria-hidden="true">{label}</span>
    {children}
  </div>
)

function FirstCount({ music }: { music: Music }): ReactNode {
  const start = countToTime(music, 0)
  return (
    <Field row label="Count 1 starts at" help="Seconds into the recording. Moves every count.">
      <span className="mp-number">
        <NumberInput label="Second of the recording where count 1 starts" unit="s" value={start} step={0.01} decimals={2} onChange={(v) => editMusic('Move the first count', (m) => shiftAudio(m, v - countToTime(m, 0)), 'first-count')} />
      </span>
    </Field>
  )
}

// ───────────────────────── Tempo, bars and letters

/** Jumps the playhead there. Says the place the way a director would. */
function Place({ count, music }: { count: number; music: Music }): ReactNode {
  const { measure, beat } = measureAt(music, count)
  const words = `${measure === 0 ? 'Pickup' : `Bar ${measure}`}${beat === 1 ? '' : `, beat ${beat}`}`
  return <button type="button" className="sp-link mp-place" aria-label={`Go to ${words}`} onClick={() => useStore.getState().goToCount(count)}>{words}</button>
}

const here = (): number => Math.round(useStore.getState().count)

function TempoBlock({ onJob }: { onJob: (job: CountsJob) => void }): ReactNode {
  const music = useStore((s) => s.show.music)
  const recorded = music.anchors.length > 1
  if (recorded) {
    const speeds = music.anchors.slice(1).map((_, i) => bpmAt(music, music.anchors[i]!.count + 0.01)).filter((b) => b > 20 && b < 400)
    const [low, high] = [Math.round(Math.min(...speeds)), Math.round(Math.max(...speeds))]
    return (
      <Block title="Tempo" aside={low === high ? `${low} bpm` : `${low} to ${high} bpm`} fold startOpen>
        <RecordedTempo />
        <p className="quiet-text">To correct one spot, tap along from there, or zoom in on the count track and drag a pin on the waveform.</p>
      </Block>
    )
  }
  const only = music.tempo.length <= 1
  return (
    <Block title="Tempo" aside={only ? undefined : plural(music.tempo.length, 'tempo mark')}>
      <ul className="mp-list">
        {music.tempo.map((e, i) => {
          const next = music.tempo[i + 1]
          return (
            <li key={e.count}>
              <div className="mp-line">
                {only ? <span className="grow">Whole show</span> : <Place count={e.count} music={music} />}
                <span className="mp-number"><NumberInput label={`Tempo at count ${e.count}`} unit="bpm" value={e.bpm} min={20} max={400} decimals={1} onChange={(v) => editMusic('Change tempo', (m) => setTempo(m, v, e.count), `tempo${e.count}`)} /></span>
                {i > 0 && <IconButton icon="close" label={`Remove the tempo at count ${e.count}`} onClick={() => editMusic('Remove tempo', (m) => removeTempoChange(m, e.count))} />}
              </div>
              {next && (
                <label className="mp-line mp-slide">
                  <span className="grow">Slide to {Math.round(next.bpm)} over {plural(next.count - e.count, 'count')}</span>
                  <Switch label={`Slide to ${Math.round(next.bpm)}`} on={!!e.ramp} onChange={(on) => editMusic(on ? 'Slide tempo' : 'Hold tempo', (m) => addTempoChange(m, e.count, e.bpm, on))} />
                </label>
              )}
            </li>
          )
        })}
      </ul>
      <Button icon="add" onClick={() => onJob({ kind: 'tempo', at: here() })}>New tempo at the playhead</Button>
    </Block>
  )
}

const UNITS = ['2', '4', '8', '16'].map((v) => ({ value: v, label: v }))

function BarsBlock({ onJob }: { onJob: (job: CountsJob) => void }): ReactNode {
  const music = useStore((s) => s.show.music)
  const pickup = pickupOf(music)
  // The pickup is a bar of the first time signature, not a change of its own.
  const list = pickup ? music.meters.slice(1) : music.meters
  const first = list[0]!
  const summary = [...new Set(list.map((m) => `${m.beats}/${m.unit}`))]
  return (
    <Block title="Time signature" aside={summary.length > 3 ? `${summary.slice(0, 3).join(', ')}…` : summary.join(', ')} fold>
      <ul className="mp-list">
        {list.map((m, i) => {
          const set = (beats: number, unit: number): void =>
            editMusic('Change time signature', (mu) => {
              const next = setMeterAt(mu, m.count, beats, unit)
              return i === 0 && pickup ? { ...next, meters: next.meters.map((x, k) => (k === 0 ? { ...x, beats, unit } : x)) } : next
            })
          const before = list[i - 1]
          return (
            <li key={m.count}>
              <div className="mp-line">
                {list.length === 1 ? <span className="grow">Whole show</span> : <Place count={m.count} music={music} />}
                <span className="mp-meter">
                  <NumberInput label={`Beats in a bar from bar ${m.measure}`} value={m.beats} min={1} max={32} decimals={0} onChange={(v) => set(v, m.unit)} />
                  <span aria-hidden="true">/</span>
                  <Select label={`Beat unit from bar ${m.measure}`} value={String(m.unit)} options={UNITS} onChange={(v) => set(m.beats, Number(v))} />
                </span>
                {before && <IconButton icon="close" label={`Remove the change at bar ${m.measure}`} onClick={() => editMusic('Remove time signature', (mu) => setMeterAt(mu, m.count, before.beats, before.unit))} />}
              </div>
            </li>
          )
        })}
      </ul>
      <Field row label="Pickup" help="Counts before bar 1">
        <span className="mp-number"><NumberInput label="Pickup counts before bar 1" value={pickup} min={0} max={Math.max(0, countsPerMeasure(first) - 1)} decimals={0} onChange={(v) => editMusic('Change pickup', (m) => setPickup(m, v))} /></span>
      </Field>
      <Button icon="add" onClick={() => onJob({ kind: 'meter', at: here() })}>New time signature at the playhead</Button>
    </Block>
  )
}

function LettersBlock({ onJob }: { onJob: (job: CountsJob) => void }): ReactNode {
  const music = useStore((s) => s.show.music)
  return (
    <Block title="Rehearsal letters" aside={music.marks.length ? String(music.marks.length) : undefined} fold startOpen>
      {music.marks.length > 0 && (
        <ul className="mp-list mp-letters">
          {music.marks.map((mark) => (
            <li key={mark.count} className="mp-line">
              <span className="mp-letter">
                <TextInput label={`Letter at count ${mark.count}`} value={mark.label} maxLength={24} spellCheck={false} onCommit={(v) => editMusic(v.trim() ? 'Rename letter' : 'Remove letter', (m) => (v.trim() ? addMark(m, mark.count, v.trim()) : removeMark(m, mark.count)))} />
              </span>
              <Place count={mark.count} music={music} />
              <IconButton icon="close" label={`Remove letter ${mark.label}`} onClick={() => editMusic('Remove letter', (m) => removeMark(m, mark.count))} />
            </li>
          ))}
        </ul>
      )}
      <div className="pair">
        <Button icon="add" onClick={() => editMusic('Add letter', (m) => addMark(m, here(), nextLetter(m)))}>{nextLetter(music)} at the playhead</Button>
        <Button onClick={() => onJob({ kind: 'letter', at: here() })}>Another name…</Button>
      </div>
      {!music.marks.length && <p className="quiet-text">Letters show above the bars on the count track, and on every count sheet and dot card.</p>}
    </Block>
  )
}
