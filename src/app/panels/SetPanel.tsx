import type { ReactNode } from 'react'
import { loadOf } from '@core/arrange'
import { duplicateSet, resizeSet, setHold, setSubset } from '@core/counts'
import { problemsInto } from '@core/checks'
import { compileShow } from '@core/motion'
import { countToTime, measureAt } from '@core/music'
import { labelOf, updateSet } from '@core/ops'
import type { Show } from '@core/types'
import { plural, stepsWords, strideWords } from '@core/words'
import { run } from '@app/state/commands'
import { useStore } from '@app/state/store'
import { Button, Field, IconButton, NumberInput, Switch, TextInput } from '@app/ui/kit'
import { edit, focusOn } from './actions'
import { FormInspector } from './FormInspector'
import { MoveInspector, MoveList } from './MoveInspector'
import { Block, Facts } from './parts'
import { PropInspector } from './PropInspector'
import { SelectionInspector } from './SelectionInspector'

export function SetPanel(): ReactNode {
  const show = useStore((s) => s.show)
  const index = useStore((s) => s.setIndex)
  const selection = useStore((s) => s.selection)
  const formId = useStore((s) => s.selectedFormId)
  const moveId = useStore((s) => s.selectedMoveId)
  const propId = useStore((s) => s.selectedPropId)
  const set = show.sets[index]!
  const form = set.forms.find((f) => f.id === formId)
  const move = set.moves.find((m) => m.id === moveId)
  const prop = show.props.find((p) => p.id === propId)

  let body: ReactNode
  if (prop) body = <PropInspector key={prop.id} show={show} index={index} prop={prop} />
  else if (form) body = <><FormInspector key={form.id} show={show} index={index} form={form} /><SelectionInspector show={show} index={index} ids={selection} within="form" /></>
  else if (move) body = <><MoveInspector key={move.id} show={show} index={index} move={move} />{selection.length > 0 && <SelectionInspector show={show} index={index} ids={selection} within="move" />}</>
  else if (selection.length) body = <SelectionInspector show={show} index={index} ids={selection} />
  else body = <Summary show={show} index={index} />

  return (
    <>
      <SetHead show={show} index={index} />
      {body}
      {!prop && <MoveList show={show} index={index} selected={moveId} />}
    </>
  )
}

function SetHead({ show, index }: { show: Show; index: number }): ReactNode {
  const set = show.sets[index]!
  const first = index === 0
  return (
    <section className="section sp-set">
      <div className="line">
        <label className="sp-set-name">
          <span>Set</span>
          <TextInput key={set.id} label="Set name" value={set.name} maxLength={8} onCommit={(v) => v.trim() && edit('Rename set', (s, i) => updateSet(s, i, { name: v.trim() }))} />
        </label>
        <span className="grow" />
        <IconButton icon="add" label="Add a set after this one" keys="Mod+Enter" onClick={() => run('set.add')} />
        <IconButton icon="split" label="Split the move into this set in two" keys="Mod+Shift+Enter" disabled={first || set.counts < 2} onClick={() => run('set.split')} />
        <IconButton icon="copy" label="Duplicate this set" onClick={() => {
          edit('Duplicate set', duplicateSet)
          useStore.getState().goToSet(index + 1)
        }} />
        <IconButton icon="trash" label="Delete this set" keys="Mod+Backspace" disabled={show.sets.length < 2} onClick={() => run('set.delete')} />
      </div>
      <div className="sp-counts">
        <Field label="Counts to get here"><NumberInput label="Counts to get here" value={set.counts} min={first ? 0 : 1} max={512} decimals={0} disabled={first} onChange={(v) => edit('Change counts', (s, i) => resizeSet(s, i, v), 'counts')} /></Field>
        <Field label="Then hold"><NumberInput label="Counts to hold" value={set.hold} min={0} max={512} decimals={0} onChange={(v) => edit('Change hold', (s, i) => setHold(s, i, v), 'hold')} /></Field>
        {!first && <Field label="Subset"><span className="sp-switch-cell"><Switch label="Subset" on={!!set.subset} onChange={(on) => edit(on ? 'Make subset' : 'Make full set', (s, i) => setSubset(s, i, on))} /></span></Field>}
      </div>
      <p className="quiet-text">{whenWords(show, index)}</p>
    </section>
  )
}

/** "Bars 33 to 36, 6.7 seconds, from letter C" */
function whenWords(show: Show, index: number): string {
  const { start, end } = compileShow(show).spans[index]!
  if (end - start < 1) return 'Where everyone starts. The first count begins the move into the next set.'
  const { music } = show
  const from = measureAt(music, start)
  const to = measureAt(music, end - 1)
  const whole = from.isDownbeat && to.beat === to.beatsInMeasure
  const bars = whole
    ? from.measure === to.measure ? `Bar ${from.measure}` : `Bars ${from.measure} to ${to.measure}`
    : `Bar ${from.measure} beat ${from.beat} to bar ${to.measure} beat ${to.beat}`
  const mark = music.marks.find((m) => m.count >= start - 1e-6 && m.count < end - 1e-6)
  return `${bars}, ${(countToTime(music, end) - countToTime(music, start)).toFixed(1)} seconds${mark ? `. ${Math.abs(mark.count - start) < 1e-6 ? 'Starts at' : 'Passes'} ${/^[A-Z0-9]{1,3}$/i.test(mark.label) ? `letter ${mark.label}` : mark.label}` : ''}`
}

/** Nothing selected: what this set asks of people, and what to do next. */
function Summary({ show, index }: { show: Show; index: number }): ReactNode {
  const set = show.sets[index]!
  const everyone = show.performers.map((p) => p.id)
  const load = loadOf(show, index, everyone)
  const problems = problemsInto(show, index)
  const setUi = useStore.getState().setUi

  if (!everyone.length)
    return (
      <div className="empty">
        <p>There is nobody on the field yet.</p>
        <Button look="primary" icon="people" onClick={() => setUi({ panel: 'people' })}>Add people</Button>
      </div>
    )

  const facts: [string, ReactNode][] = []
  if (index > 0) {
    const farthest = load.who && show.performers.find((p) => p.id === load.who)
    facts.push(['On the move', load.moving === everyone.length ? 'Everyone' : load.moving ? `${load.moving} of ${everyone.length}` : 'Nobody'])
    if (farthest) {
      facts.push(['Biggest step', <button type="button" className="sp-link" onClick={() => focusOn([farthest.id])}>{strideWords(load.biggestStep)}, {labelOf(show, farthest)}</button>])
      facts.push(['Longest walk', stepsWords(Math.round(load.farthest * 10) / 10)])
    }
  }
  if (set.forms.length) facts.push(['Shapes', String(set.forms.length)])
  const loose = everyone.length - new Set(set.forms.flatMap((f) => f.slots.filter(Boolean))).size
  if (set.forms.length && loose) facts.push(['Not on a shape', plural(loose, 'person', 'people')])
  facts.push(['Problems', problems.length
    ? <button type="button" className="sp-link" onClick={() => setUi({ panel: 'check' })}>{problems.length} to look at</button>
    : 'None'])

  return (
    <>
      <Block title="This set"><Facts items={facts} /></Block>
      <Block title={index > 0 && !load.moving ? 'Nobody moves yet' : 'What next'}>
        <p className="quiet-text">
          {index === 0
            ? 'Drag around a group on the field, then pick a shape from the left to stand them on it.'
            : load.moving
              ? 'Click someone to see their dot, or drag around a group to space, turn or reshape it.'
              : 'Drag a group to its next spot, or select people and draw the shape they should make. Everyone walks there straight until you give them another way in.'}
        </p>
        <div className="wrap">
          <Button icon="search" onClick={() => run('edit.find')}>Find someone</Button>
          <Button icon="people" onClick={() => run('edit.selectAll')}>Select everyone</Button>
        </div>
      </Block>
    </>
  )
}
