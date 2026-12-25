import { useState, type ReactNode } from 'react'
import { formLength, reshapeForm, roundForm, seatForm, type Seating } from '@core/arrange'
import { formInterval, formMembers, formSpots, FORM_LABELS, isClosed } from '@core/forms'
import { gapsBetween } from '@core/rows'
import * as ops from '@core/ops'
import type { Form, FormKind, Show } from '@core/types'
import { labelWords, plural, stepsWords, tidy } from '@core/words'
import { useStore } from '@app/state/store'
import { Button, Field, IconButton, MenuButton, NumberInput, Segmented, Select, Switch } from '@app/ui/kit'
import { edit, editSpots } from './actions'
import { Block } from './parts'

const KINDS = (Object.keys(FORM_LABELS) as FormKind[]).map((value) => ({ value, label: FORM_LABELS[value] }))
const tenth = (v: number): string => tidy(Math.round(v * 10) / 10)
const CORNERED = new Set<FormKind>(['polygon', 'star'])

export function FormInspector({ show, index, form }: { show: Show; index: number; form: Form }): ReactNode {
  const members = formMembers(form)
  const holes = form.slots.length - members.length
  const update = (label: string, patch: Partial<Form>, merge?: string): void => editSpots(label, (s, i) => ops.updateForm(s, i, form.id, patch), merge && `${merge}:${form.id}`)
  const selection = useStore((s) => s.selection)
  const joining = selection.filter((id) => !members.includes(id))
  const leaving = members.filter((id) => !selection.includes(id))
  const block = form.kind === 'block'
  const files = Math.max(1, Math.min(form.files ?? 8, form.slots.length))
  const interval = formInterval(form)
  const room = formLength(form)
  const needed = form.interval * (form.slots.length - (isClosed(form) ? 0 : 1))

  const seat = (how: Seating): void => editSpots('Change who stands where', (s, i) => seatForm(s, i, form.id, how))
  const kinds = form.kind === 'freehand' ? KINDS : KINDS.filter((k) => k.value !== 'freehand')

  return (
    <>
      <Block title={FORM_LABELS[form.kind]} aside={plural(members.length, 'person', 'people')}>
        <div className="sp-row">
          <Field label="Shape"><Select label="Shape" value={form.kind} options={kinds} onChange={(kind) => editSpots('Change shape', (s, i) => reshapeForm(s, i, form.id, kind))} /></Field>
          {form.kind === 'spiral' && <Field label="Turns"><NumberInput label="Turns" value={form.turns ?? 2} min={0.25} max={6} step={0.25} onChange={(turns) => update('Change turns', { turns }, 'turns')} /></Field>}
          {CORNERED.has(form.kind) && <Field label={form.kind === 'star' ? 'Points' : 'Sides'}><NumberInput label={form.kind === 'star' ? 'Points' : 'Sides'} value={form.sides ?? (form.kind === 'star' ? 5 : 4)} min={3} max={12} decimals={0} onChange={(sides) => update('Change sides', { sides }, 'sides')} /></Field>}
          {block && <Field label="People across"><NumberInput label="People across the front" value={files} min={1} max={form.slots.length} decimals={0} onChange={(n) => update('Change block', { files: n, fileGap: form.fileGap ?? fileGapOf(form) }, 'files')} /></Field>}
        </div>

        {block ? (
          <>
            <p className="quiet-text">{`${files} across, ${plural(Math.ceil(form.slots.length / files), 'row')} deep${form.slots.length % files ? `, ${form.slots.length % files} in the last row` : ''}.`}</p>
            <div className="pair">
              <Field label="Side to side"><NumberInput label="Steps side to side" unit="steps" value={form.fileGap ?? fileGapOf(form)} min={0.5} max={24} step={0.5} onChange={(fileGap) => update('Change block', { fileGap, rowGap: form.rowGap ?? fileGapOf(form) }, 'filegap')} /></Field>
              <Field label="Front to back"><NumberInput label="Steps front to back" unit="steps" value={form.rowGap ?? form.fileGap ?? fileGapOf(form)} min={0.5} max={24} step={0.5} onChange={(rowGap) => update('Change block', { rowGap, fileGap: form.fileGap ?? fileGapOf(form) }, 'rowgap')} /></Field>
            </div>
            <Field label="Offset every other row" row><Switch label="Offset every other row" on={!!form.staggered} onChange={(staggered) => update(staggered ? 'Offset rows' : 'Square rows', { staggered })} /></Field>
          </>
        ) : (
          <>
            <Segmented label="Spacing" value={form.spacing} onChange={(spacing) => update('Change spacing', spacing === 'fit' ? { spacing } : { spacing, interval: Math.round(interval * 2) / 2 || 2 })} options={[{ value: 'fit', label: 'Fill the shape' }, { value: 'interval', label: 'Exact steps' }]} />
            <Field label={form.spacing === 'fit' ? 'Steps apart (type to set exactly)' : 'Steps apart'}><NumberInput label="Steps apart" unit="steps" value={interval} min={0.25} max={40} step={0.5} onChange={(v) => update('Change spacing', { spacing: 'interval', interval: v }, 'interval')} /></Field>
            {form.spacing === 'interval' && Math.abs(needed - room) > 0.1 && (
              <p className="quiet-text">
                {needed > room
                  ? `They need ${tenth(needed)} steps and the shape is ${tenth(room)}, so ${isClosed(form) ? 'they lap round and crowd the start' : 'the ends run past it'}.`
                  : `They take up ${tenth(needed)} of its ${tenth(room)} steps${isClosed(form) ? ', which leaves a gap before the first person' : ', centred'}.`}
              </p>
            )}
            {(form.kind === 'curve' || form.kind === 'freehand') && <Field label="Join the ends" row><Switch label="Join the ends" on={!!form.closed} onChange={(closed) => update(closed ? 'Join ends' : 'Open ends', { closed })} /></Field>}
          </>
        )}
      </Block>

      <Block title="Who stands where">
        <div className="wrap">
          {index > 0 && <Button onClick={() => seat('easy')}>Easiest walk</Button>}
          {index > 0 && <Button onClick={() => seat('fair')}>Nobody walks far</Button>}
          {index > 0 && <Button onClick={() => seat('order')}>Keep neighbours</Button>}
          <Button onClick={() => seat('section')}>By section</Button>
          <Button onClick={() => seat('label')}>By label</Button>
        </div>
        <div className="line">
          <span className="quiet-text grow">Along the shape</span>
          <IconButton icon="left" label="Everyone back one place" onClick={() => update('Shift along', { slots: [...form.slots.slice(1), form.slots[0]!] }, 'shift')} />
          <IconButton icon="right" label="Everyone on one place" onClick={() => update('Shift along', { slots: [form.slots.at(-1)!, ...form.slots.slice(0, -1)] }, 'shift')} />
          <Button icon="swap" onClick={() => update('Reverse order', { slots: form.slots.slice().reverse() })}>Reverse</Button>
        </div>
        {joining.length > 0 && <Button icon="add" wide onClick={() => {
          update('Add to shape', { slots: [...form.slots, ...joining] })
          useStore.getState().setUi({ selection: [...members, ...joining] })
        }}>{`Add ${labelWords(show, joining, 2)} to the ${FORM_LABELS[form.kind].toLowerCase()}`}</Button>}
        {holes > 0 && <Button icon="spread" wide onClick={() => update('Close holes', { slots: members })}>{`Close ${plural(holes, 'hole')}`}</Button>}
        <Roll key={members.join()} show={show} form={form} marked={leaving.length && leaving.length < members.length && !joining.length ? leaving : []} onRemove={(ids, close) => {
          const gone = new Set(ids)
          const slots = close ? form.slots.filter((s) => !s || !gone.has(s)) : form.slots.map((s) => (s && gone.has(s) ? null : s))
          update('Take off shape', { slots })
          useStore.getState().setUi({ selection: slots.filter((s): s is string => !!s) })
        }} />
        <p className="quiet-text">Shift-click people on the field to add them here.</p>
      </Block>

      <Finish show={show} index={index} form={form} />
    </>
  )
}

/** Until a gap is typed, a block's file gap comes from the width it was drawn at. */
function fileGapOf(form: Form): number {
  const spots = formSpots(form)
  return spots.length > 1 ? Math.round(Math.hypot(spots[1]!.x - spots[0]!.x, spots[1]!.y - spots[0]!.y) * 100) / 100 : 2
}

/** Everyone on the shape in order. Press people to mark them, then take them off. */
function Roll({ show, form, marked: start, onRemove }: { show: Show; form: Form; marked: string[]; onRemove: (ids: string[], close: boolean) => void }): ReactNode {
  const [marked, setMarked] = useState<ReadonlySet<string>>(() => new Set(start))
  const people = new Map(show.performers.map((p) => [p.id, p]))
  const toggle = (id: string): void => setMarked((old) => {
    const next = new Set(old)
    if (!next.delete(id)) next.add(id)
    return next
  })
  return (
    <>
      <div className="sp-chips" role="group" aria-label="People on this shape, in order">
        {form.slots.map((id, i) => id && people.has(id)
          ? <button key={id} type="button" aria-pressed={marked.has(id)} onClick={() => toggle(id)}>{ops.labelOf(show, people.get(id)!)}</button>
          : <span key={i} className="sp-hole">hole</span>)}
      </div>
      {marked.size > 0 && marked.size < form.slots.filter(Boolean).length && (
        <div className="sp-grid2">
          <Button onClick={() => onRemove([...marked], true)}>Take off, close up</Button>
          <Button onClick={() => onRemove([...marked], false)}>Take off, leave hole</Button>
        </div>
      )}
    </>
  )
}

const GRIDS = [{ value: '1', label: 'whole steps' }, { value: '0.5', label: 'half steps' }, { value: '0.25', label: 'quarter steps' }]

/** Letting go of the shape: as it is, or rounded to dots people can find on a field. */
function Finish({ show, index, form }: { show: Show; index: number; form: Form }): ReactNode {
  const [grid, setGrid] = useState('0.5')
  const ids = formMembers(form)
  const spots = (s: Show): { x: number; y: number }[] => ids.map((id) => s.sets[index]!.positions[id]!)
  const rounded = roundForm(show, index, form.id, Number(grid))
  const before = gapsBetween(spots(show))
  const after = gapsBetween(spots(rounded))
  const same = spots(show).every((p, i) => Math.hypot(p.x - spots(rounded)[i]!.x, p.y - spots(rounded)[i]!.y) < 0.01)
  const uneven = before && after && after.max - after.min > Math.max(0.3, before.max - before.min + 0.2)
  return (
    <Block title="Finish with the shape">
      <div className="sp-row">
        <Field label="Round every dot to"><Select label="Round every dot to" value={grid} options={GRIDS} onChange={setGrid} /></Field>
        <Button disabled={same} onClick={() => editSpots('Round dots', (s, i) => roundForm(s, i, form.id, Number(grid)))}>Round</Button>
      </div>
      <p className="quiet-text" data-warn={!!uneven && !same}>
        {same
          ? `Everyone already stands on ${GRIDS.find((g) => g.value === grid)!.label}.`
          : uneven
            ? `This makes the spacing uneven: gaps would run from ${tidy(after.min)} to ${stepsWords(after.max)}, and are ${tidy(before.typical)} now.`
            : 'Rounding lets go of the shape, so its handles go away.'}
      </p>
      <div className="line">
        <span className="quiet-text grow">To place people one by one</span>
        <MenuButton label="Let go of the shape" text="Let go" look="plain" items={[
          { label: 'In this set', run: () => edit('Release form', (s, i) => ops.releaseForm(s, i, form.id)) },
          { label: 'Let go of every shape in this set', run: () => edit('Release forms', (s, i) => ops.updateSet(s, i, { forms: [] })) },
        ]} />
      </div>
    </Block>
  )
}
