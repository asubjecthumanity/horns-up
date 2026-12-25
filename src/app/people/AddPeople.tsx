import { useState, type ReactNode } from 'react'
import { SECTION_LIBRARY } from '@core/create'
import * as ops from '@core/ops'
import { freeCode } from '@core/roster'
import type { Id, PerformerId } from '@core/types'
import { plural, sectionNoun } from '@core/words'
import { useStore } from '@app/state/store'
import { Button, Dialog, Field, NumberInput } from '@app/ui/kit'
import { SymbolMark } from './SymbolMark'
import './people.css'

/** Adds a whole group at once. For one new student mid-season, the Rewrite guide finds them a place instead. */
export function AddPeople({ sectionId, onClose, onCustom, onAdded }: { sectionId?: Id; onClose: () => void; onCustom: () => void; onAdded: (sectionId: Id) => void }): ReactNode {
  const show = useStore((s) => s.show)
  const have = show.sections
  const missing = SECTION_LIBRARY.filter((l) => !have.some((s) => s.name === l.name))
  const [pick, setPick] = useState(sectionId ?? have[0]?.id ?? 'new:F')
  const [count, setCount] = useState(8)
  const chosen = have.find((s) => s.id === pick) ?? missing.find((l) => `new:${l.code}` === pick)
  const size = (id: Id): number => show.performers.filter((p) => p.sectionId === id).length

  const add = (): void => {
    if (!chosen) return
    let made: PerformerId[] = []
    let into = pick
    useStore.getState().apply(`Add ${count} ${sectionNoun(chosen.name, count)}`, (now) => {
      let next = now
      if (pick.startsWith('new:')) {
        next = ops.addSection(next, { ...chosen, code: freeCode(next.sections, chosen.code) })
        into = next.sections.at(-1)!.id
      }
      const r = ops.addPerformers(next, into, count)
      made = r.ids
      return r.show
    })
    useStore.getState().select(made)
    onAdded(into)
    onClose()
  }
  const card = (value: string, s: { name: string; symbol: (typeof have)[number]['symbol']; color: string }, note: string): ReactNode => (
    <label key={value} className="ap-pick">
      <input type="radio" name="section" data-autofocus={pick === value || undefined} checked={pick === value} onChange={() => setPick(value)} />
      <SymbolMark symbol={s.symbol} color={s.color} />
      <span className="truncate">{s.name}</span>
      <span className="quiet-text">{note}</span>
    </label>
  )
  return (
    <Dialog
      title="Add people"
      onClose={onClose}
      width={560}
      foot={
        <>
          <span className="left quiet-text">They wait together on the field in every set until you place them.</span>
          <Button onClick={onClose}>Cancel</Button>
          <Button look="primary" onClick={add}>Add {chosen ? `${count} ${sectionNoun(chosen.name, count)}` : plural(count, 'person', 'people')}</Button>
        </>
      }
    >
      <div className="ap">
        <Field label="How many"><NumberInput label="How many" value={count} min={1} max={100} onChange={setCount} /></Field>
        {have.length > 0 && <fieldset><legend>Join a section</legend><div className="ap-grid">{have.map((s) => card(s.id, s, String(size(s.id))))}</div></fieldset>}
        <fieldset>
          <legend>{have.length ? 'Or start a new one' : 'Choose a section'}</legend>
          <div className="ap-grid">
            {missing.map((l) => card(`new:${l.code}`, l, ''))}
          </div>
          <Button look="quiet" icon="add" onClick={onCustom}>A section that isn’t listed</Button>
        </fieldset>
      </div>
    </Dialog>
  )
}
