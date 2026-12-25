import { useState, type FormEvent, type ReactNode } from 'react'
import { insertCounts, offTheRecording, removeCounts, setHold, setsInsideCut } from '@core/counts'
import { compileShow } from '@core/motion'
import { addMark, addTempoChange, bpmAt, measureAt, measureLines, setMeterAt } from '@core/music'
import type { Show } from '@core/types'
import { plural } from '@core/words'
import { useStore } from '@app/state/store'
import { undoThis } from '@app/state/undo'
import { RecordedTempo } from './RecordedTempo'
import { Button, Dialog, Field, NumberInput, Segmented, Select, Switch, TextInput } from '@app/ui/kit'

/** Small questions asked from the strip's menu and the Music tab: how many, and where. */
export type CountsJob =
  | { kind: 'insert' | 'remove' | 'tempo' | 'meter' | 'letter'; at: number }
  | { kind: 'hold'; index: number }

const TITLES: Record<CountsJob['kind'], string> = {
  insert: 'Insert counts', remove: 'Remove counts', hold: 'Set the hold', tempo: 'New tempo', meter: 'New time signature', letter: 'Add a rehearsal letter',
}

export function CountsDialog({ job, onClose }: { job: CountsJob; onClose: () => void }): ReactNode {
  const show = useStore((s) => s.show)
  const Body = job.kind === 'hold' ? HoldBody : job.kind === 'tempo' ? TempoBody : job.kind === 'meter' ? MeterBody : job.kind === 'letter' ? LetterBody : LengthBody
  return <Body show={show} job={job} onClose={onClose} />
}

interface BodyProps { show: Show; job: CountsJob; onClose: () => void }

function Ask({ job, action, disabled, onApply, onClose, children }: { job: CountsJob; action: string; disabled?: boolean; onApply: () => void; onClose: () => void; children: ReactNode }): ReactNode {
  const submit = (e: FormEvent): void => {
    e.preventDefault()
    // A number still being typed is kept when its field loses focus.
    ;(document.activeElement as HTMLElement | null)?.blur()
    requestAnimationFrame(() => document.getElementById('counts-go')?.click())
  }
  return (
    <Dialog title={TITLES[job.kind]} onClose={onClose} width={400} foot={<><Button onClick={onClose}>Cancel</Button><Button id="counts-go" look="primary" disabled={disabled} onClick={() => {
      onApply()
      onClose()
    }}>{action}</Button></>}>
      <form className="counts-ask" onSubmit={submit}>
        {children}
        <button type="submit" className="visually-hidden" tabIndex={-1} aria-hidden="true">{action}</button>
      </form>
    </Dialog>
  )
}

const atOf = (job: CountsJob): number => (job.kind === 'hold' ? 0 : job.at)
const place = (show: Show, count: number): string => {
  const { measure, beat } = measureAt(show.music, count)
  return measure === 0 ? `Pickup, beat ${beat}` : `Bar ${measure}, beat ${beat}`
}

function LengthBody({ show, job, onClose }: BodyProps): ReactNode {
  const adding = job.kind === 'insert'
  const { total, spans } = compileShow(show)
  const [at, setAt] = useState(Math.min(total, atOf(job)))
  const [n, setN] = useState(adding ? 8 : Math.min(8, Math.max(1, total - atOf(job))))
  const [scope, setScope] = useState<'all' | 'sets'>('all')
  const edit = (sh: Show): Show => {
    const next = adding ? insertCounts(sh, at, n) : removeCounts(sh, at, n)
    return scope === 'all' ? next : { ...next, music: sh.music }
  }
  const next = edit(show)
  const gone = adding ? [] : setsInsideCut(show, at, n)
  const cut = Math.min(n, total - at)
  const changed = show.sets.flatMap((set) => {
    const after = next.sets.find((x) => x.id === set.id)
    if (!after || (after.counts === set.counts && after.hold === set.hold)) return []
    const length = after.counts === set.counts ? `holds ${after.hold}` : after.hold !== set.hold ? `is ${after.counts} counts and holds ${after.hold}` : `is ${plural(after.counts, 'count')}`
    return [`Set ${set.name} ${length}`]
  })
  const later = spans.filter((sp) => sp.arrive > at + (adding ? 0 : cut)).length
  const mapped = !!show.music.audioId && scope === 'all' && at > 0 && at < total
  return (
    <Ask job={job} action={adding ? `Insert ${plural(n, 'count')}` : `Remove ${plural(cut, 'count')}`} disabled={next === show} onClose={onClose} onApply={() => {
      const s = useStore.getState()
      s.apply(adding ? 'Insert counts' : 'Remove counts', edit)
      if (gone.length) s.toast(`Removed ${gone.length === 1 ? `set ${gone[0]!.name}` : `${gone.length} sets`} with the cut`, 'info', undoThis())
    }}>
      <div className="pair">
        <Field label="How many counts"><NumberInput label="How many counts" value={n} min={1} max={adding ? 512 : Math.max(1, total - at)} decimals={0} onChange={setN} /></Field>
        <Field label={adding ? 'Before count' : 'From count'} help={place(show, at)}><NumberInput label={adding ? 'Before count' : 'From count'} value={at} min={0} max={adding ? total : Math.max(0, total - 1)} decimals={0} onChange={setAt} /></Field>
      </div>
      <div className="field">
        <span className="field-label" aria-hidden="true">What moves along</span>
        <Segmented label="What moves along" value={scope} onChange={setScope} options={[{ value: 'all', label: 'Sets and music' }, { value: 'sets', label: 'Only the sets' }]} />
      </div>
      <div className="counts-result" role="status">
        {gone.length > 0 && <p className="counts-warn">{gone.length === 1 ? `Set ${gone[0]!.name} is` : `Sets ${gone.map((s) => s.name).join(', ')} are`} inside the cut and will be deleted.</p>}
        {changed.map((line) => <p key={line}>{line}.</p>)}
        {later > 0 && <p>{scope === 'all' ? 'Everything after that, with its bars, letters and tempo,' : 'Every later set'} moves {plural(adding ? n : cut, 'count')} {adding ? 'later' : 'earlier'}.</p>}
        {mapped && <p>{adding ? 'Your recording does not have these counts, so playback steps over them and later sets stay with their music.' : 'Your recording still has this music, so everyone waits there while it plays and later sets stay with their music.'}</p>}
        {scope === 'sets' && show.music.marks.length > 0 && <p>Bars, letters and the recording stay where they are.</p>}
      </div>
    </Ask>
  )
}

function HoldBody({ show, job, onClose }: BodyProps): ReactNode {
  const index = job.kind === 'hold' ? job.index : 0
  const set = show.sets[index]!
  const [n, setN] = useState(set.hold || 8)
  return (
    <Ask job={job} action={n ? `Hold ${plural(n, 'count')}` : 'No hold'} onClose={onClose} onApply={() => useStore.getState().apply('Set hold', (sh) => setHold(sh, index, n))}>
      <Field label={`Counts to stand still in set ${set.name}`} help="Later sets move along by the difference.">
        <NumberInput label="Hold" value={n} min={0} max={512} decimals={0} onChange={setN} />
      </Field>
    </Ask>
  )
}

function TempoBody({ show, job, onClose }: BodyProps): ReactNode {
  const [at, setAt] = useState(atOf(job))
  const now = bpmAt({ ...show.music, anchors: [] }, at)
  const [bpm, setBpm] = useState(offTheRecording(now) ? 120 : Math.round(now))
  const [ramp, setRamp] = useState(false)
  const next = show.music.tempo.find((e) => e.count > at)
  if (show.music.anchors.length > 1)
    return <Dialog title={TITLES.tempo} width={400} onClose={onClose}><RecordedTempo /></Dialog>
  return (
    <Ask job={job} action="Set tempo" onClose={onClose} onApply={() => useStore.getState().apply('Change tempo', (sh) => ({ ...sh, music: addTempoChange(sh.music, at, bpm, ramp) }))}>
      <div className="pair">
        <Field label="Tempo"><NumberInput label="Tempo" unit="bpm" value={bpm} min={20} max={400} decimals={1} onChange={setBpm} /></Field>
        <Field label="From count" help={place(show, at)}><NumberInput label="From count" value={at} min={0} decimals={0} onChange={setAt} /></Field>
      </div>
      <Field row label={next ? `Slide to ${Math.round(next.bpm)} at count ${next.count}` : 'Slide to the next tempo'} help={next ? undefined : 'Add a later tempo first'}>
        <Switch label="Slide to the next tempo" on={ramp && !!next} disabled={!next} onChange={setRamp} />
      </Field>
    </Ask>
  )
}

const UNITS = ['2', '4', '8', '16']
function MeterBody({ show, job, onClose }: BodyProps): ReactNode {
  // Time signatures change on barlines, so start from the nearest one. Any count can still be typed.
  const [at, setAt] = useState(() => measureLines(show.music, atOf(job) + 32).reduce((best, l) => (Math.abs(l.count - atOf(job)) < Math.abs(best - atOf(job)) ? l.count : best), 0))
  const now = show.music.meters.findLast((m) => m.count <= at) ?? { beats: 4, unit: 4 }
  const [beats, setBeats] = useState(now.beats === 4 ? 3 : 4)
  const [unit, setUnit] = useState(String(now.unit))
  const onBar = measureAt(show.music, at).isDownbeat
  return (
    <Ask job={job} action={`Change to ${beats}/${unit}`} onClose={onClose} onApply={() => useStore.getState().apply('Change time signature', (sh) => ({ ...sh, music: setMeterAt(sh.music, at, beats, Number(unit)) }))}>
      <div className="triple">
        <Field label="Beats"><NumberInput label="Beats in a bar" value={beats} min={1} max={32} decimals={0} onChange={setBeats} /></Field>
        <Field label="Note"><Select label="Beat unit" value={unit} options={UNITS.map((v) => ({ value: v, label: v }))} onChange={setUnit} /></Field>
        <Field label="From count"><NumberInput label="From count" value={at} min={0} decimals={0} onChange={setAt} /></Field>
      </div>
      <p className="quiet-text">{onBar ? `${place(show, at)}.` : `${place(show, at)}. This is inside a bar, so that bar is cut short and a new one starts here.`}</p>
    </Ask>
  )
}

function LetterBody({ show, job, onClose }: BodyProps): ReactNode {
  const [at, setAt] = useState(atOf(job))
  const [label, setLabel] = useState('')
  const here = show.music.marks.find((m) => m.count === at)
  return (
    <Ask job={job} action="Add letter" disabled={!label.trim()} onClose={onClose} onApply={() => useStore.getState().apply('Add letter', (sh) => ({ ...sh, music: addMark(sh.music, at, label.trim()) }))}>
      <div className="pair">
        <Field label="Letter or name"><TextInput label="Letter or name" autoFocus value={label} onCommit={setLabel} maxLength={24} spellCheck={false} /></Field>
        <Field label="At count" help={place(show, at)}><NumberInput label="At count" value={at} min={0} decimals={0} onChange={setAt} /></Field>
      </div>
      {here && <p className="quiet-text">This replaces letter {here.label}.</p>}
    </Ask>
  )
}
