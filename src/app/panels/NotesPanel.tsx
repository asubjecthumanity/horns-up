import { useMemo, useState, type ReactNode } from 'react'
import { newId } from '@core/ids'
import { mapSet, updateSet } from '@core/ops'
import type { DrillSet, Show, TextNote } from '@core/types'
import { NOTE_GROUPS, plural } from '@core/words'
import { useStore } from '@app/state/store'
import { Button, Field, IconButton, Select, Switch, TextInput } from '@app/ui/kit'
import { audienceName, isHeard } from '@share/words'
import { edit } from './actions'
import { Block } from './parts'

const audiences = (show: Show): { value: string; label: string }[] => [
  ...NOTE_GROUPS.filter((g) => g.value !== 'guard' || show.sections.some((s) => s.family === 'guard')).map(({ value, label }) => ({ value, label })),
  ...show.sections.map((s) => ({ value: s.id, label: s.name })),
]

export function NotesPanel(): ReactNode {
  const show = useStore((s) => s.show)
  const index = useStore((s) => s.setIndex)
  const set = show.sets[index]!
  return (
    <>
      <SetNotes key={set.id} show={show} set={set} />
      <Elsewhere show={show} index={index} />
      <Pencil set={set} />
      <ShowNotes show={show} />
    </>
  )
}

function SetNotes({ show, set }: { show: Show; set: DrillSet }): ReactNode {
  const [draft, setDraft] = useState('')
  // Several notes in a row are usually for the same people.
  const [audience, setAudience] = useState('all')
  const change = (label: string, f: (notes: TextNote[]) => TextNote[]): void => edit(label, (s, i) => mapSet(s, i, (x) => ({ ...x, notes: f(x.notes) })))
  const add = (): void => {
    const text = draft.trim()
    if (!text) return
    change('Add note', (notes) => [...notes, { id: newId('note'), audience, text }])
    setDraft('')
  }
  const move = (from: number, by: number): void => change('Reorder notes', (notes) => {
    const next = notes.slice()
    next.splice(from + by, 0, ...next.splice(from, 1))
    return next
  })
  return (
    <Block title={`Notes for set ${set.name}`} aside={set.notes.length ? 'Printed on cards' : undefined}>
      <div className="sp-add-note">
        <textarea className="input" rows={2} aria-label="New note" placeholder="Horns up on count 13" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            add()
          }
        }} />
        <div className="line">
          <span className="grow"><Select label="Who the note is for" value={audience} options={audiences(show)} onChange={setAudience} /></span>
          <Button look="primary" disabled={!draft.trim()} onClick={add}>Add note</Button>
        </div>
      </div>
      {set.notes.length > 0 ? (
        <ul className="sp-list">
          {set.notes.map((n, i) => (
            <li key={n.id} className="sp-note">
              <TextInput label={`Note for ${audienceName(n.audience, show)}`} lines={Math.min(5, Math.max(1, Math.ceil(n.text.length / 40)))} value={n.text} onCommit={(text) => change(text.trim() ? 'Edit note' : 'Delete note', (notes) => (text.trim() ? notes.map((x) => (x.id === n.id ? { ...x, text: text.trim() } : x)) : notes.filter((x) => x.id !== n.id)))} />
              <div className="line">
                <span className="grow"><Select label="Who this note is for" value={n.audience} options={audiences(show).some((a) => a.value === n.audience) ? audiences(show) : [{ value: n.audience, label: audienceName(n.audience, show) }, ...audiences(show)]} onChange={(to) => change('Change note', (notes) => notes.map((x) => (x.id === n.id ? { ...x, audience: to } : x)))} /></span>
                <IconButton icon="up" label="Move note up" disabled={i === 0} onClick={() => move(i, -1)} />
                <IconButton icon="down" label="Move note down" disabled={i === set.notes.length - 1} onClick={() => move(i, 1)} />
                <IconButton icon="trash" label="Delete note" onClick={() => change('Delete note', (notes) => notes.filter((x) => x.id !== n.id))} />
              </div>
              {show.performers.length > 0 && !isHeard(n.audience, show) && <p className="quiet-text" data-warn="true">Nobody gets this note now. Choose who it is for, or delete it.</p>}
            </li>
          ))}
        </ul>
      ) : (
        <p className="quiet-text">Notes print on the dot cards of the people they are for: horn moves, visuals, who guides, when to breathe.</p>
      )}
    </Block>
  )
}

/** A way through every set that has notes, so a read-through does not mean opening sets one by one. */
function Elsewhere({ show, index }: { show: Show; index: number }): ReactNode {
  const others = show.sets.flatMap((s, i) => (i !== index && s.notes.length ? [{ s, i }] : []))
  const lost = useMemo(() => {
    const audiences = new Set(show.sets.flatMap((s) => s.notes.map((n) => n.audience)))
    return new Set(show.performers.length ? [...audiences].filter((a) => !isHeard(a, show)) : [])
  }, [show])
  if (!others.length) return null
  return (
    <Block title="Other sets with notes" fold aside={String(others.length)}>
      <ul className="sp-list">
        {others.map(({ s, i }) => (
          <li key={s.id}>
            <button type="button" className="sp-row-btn" onClick={() => useStore.getState().goToSet(i)}>
              <b>Set {s.name}{s.notes.some((n) => lost.has(n.audience)) && ', a note nobody gets'}</b>
              <span className="sp-clip">{s.notes.map((n) => n.text).join('. ')}</span>
            </button>
          </li>
        ))}
      </ul>
    </Block>
  )
}

function Pencil({ set }: { set: DrillSet }): ReactNode {
  const shown = useStore((s) => s.overlays.ink)
  const drawing = useStore((s) => s.tool === 'ink')
  const { setOverlay, setUi } = useStore.getState()
  const marks = set.ink?.length ?? 0
  return (
    <Block title="Pencil" aside={marks ? `${plural(marks, 'mark')} on this set` : undefined}>
      <Field label="Show pencil marks" row><Switch label="Show pencil marks" on={shown} onChange={(ink) => setOverlay({ ink })} /></Field>
      <div className="line">
        <Button icon="pencil" aria-pressed={drawing} onClick={() => {
          setUi({ tool: drawing ? 'select' : 'ink' })
          if (!drawing) setOverlay({ ink: true })
        }}>{drawing ? 'Stop drawing' : 'Draw on the field'}</Button>
        <Button look="quiet" disabled={!marks} onClick={() => edit('Erase pencil', (s, i) => updateSet(s, i, { ink: [] }))}>Erase this set</Button>
      </div>
    </Block>
  )
}

function ShowNotes({ show }: { show: Show }): ReactNode {
  const set = (label: string, patch: Partial<Show>): void => useStore.getState().apply(label, (s) => ({ ...s, ...patch }))
  return (
    <Block title="About the show">
      <Field label="Title"><TextInput label="Show title" value={show.title} onCommit={(v) => v.trim() && set('Rename show', { title: v.trim() })} /></Field>
      <div className="pair">
        <Field label="Band"><TextInput label="Band" value={show.ensemble} onCommit={(v) => set('Change band name', { ensemble: v.trim() })} /></Field>
        <Field label="Season"><TextInput label="Season" value={show.season} onCommit={(v) => set('Change season', { season: v.trim() })} /></Field>
      </div>
      <Field label="Drill by"><TextInput label="Drill by" value={show.designer} onCommit={(v) => set('Change designer', { designer: v.trim() })} /></Field>
      <Field label="Notes for the whole show"><TextInput label="Notes for the whole show" lines={5} value={show.notes} onCommit={(v) => set('Edit show notes', { notes: v })} /></Field>
    </Block>
  )
}
