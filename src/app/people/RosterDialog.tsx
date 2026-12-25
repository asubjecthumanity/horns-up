import { useMemo, useState, type ReactNode } from 'react'
import { applyRoster, planRoster } from '@core/roster'
import { listWords, plural } from '@core/words'
import { useStore } from '@app/state/store'
import { Button, Dialog, Switch } from '@app/ui/kit'
import { RosterReader, type Reading } from './RosterReader'
import './people.css'

/** Puts a class list onto the spots in the show. */
export function RosterDialog({ onClose }: { onClose: () => void }): ReactNode {
  const show = useStore((s) => s.show)
  const [reading, setReading] = useState<Reading>({ entries: [], map: {} })
  const [replace, setReplace] = useState(false)
  const [addExtra, setAddExtra] = useState(false)
  const plan = useMemo(() => planRoster(show, reading.entries, reading.map, { replace }), [show, reading, replace])
  const extra = plan.extra.reduce((n, g) => n + g.names.length, 0)
  const any = reading.entries.length > 0
  const named = show.performers.some((p) => p.name)
  const work = plan.seat.length + (addExtra ? extra : 0)

  const save = (): void => {
    useStore.getState().apply('Paste roster', (now) => applyRoster(now, planRoster(now, reading.entries, reading.map, { replace }), { replace, addExtra }))
    useStore.getState().toast(`${plural(work, 'name')} added to the roster.`, 'good')
    onClose()
  }
  return (
    <Dialog
      title="Paste a roster"
      onClose={onClose}
      width={680}
      foot={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button look="primary" disabled={!work} onClick={save}>{work ? `Put ${plural(work, 'name')} on the chart` : 'Put names on the chart'}</Button>
        </>
      }
    >
      <RosterReader sections={show.sections} onRead={setReading} />
      {any && (
        <div className="ro-after" role="status">
          <p>
            <strong>{plural(plan.seat.length, 'name')} {plan.seat.length === 1 ? 'takes a spot' : 'take spots'}</strong>
            {plan.seat[0] && <>, starting with {plan.seat[0].label} {plan.seat[0].name}</>}.
            {plan.same > 0 && ` ${plural(plan.same, 'person is', 'people are')} already where the list puts them.`}
          </p>
          {plan.skipped.length > 0 && <p>{plural(plan.skipped.length, 'person', 'people')} will be left out because their section isn’t matched above.</p>}
          {plan.open.length > 0 && <p>{plan.open.length > 6 ? `${plan.open.length} spots` : listWords(plan.open)} still {plan.open.length === 1 ? 'needs' : 'need'} a name.</p>}
          {named && <div className="line"><Switch on={replace} onChange={setReplace} label="Replace the names already there" /><span>Replace the names already there</span></div>}
          {extra > 0 && (
            <div className="line">
              <Switch on={addExtra} onChange={setAddExtra} label="Add spots for people without one" />
              <span>{plural(extra, 'person has', 'people have')} no spot yet. Add {extra === 1 ? 'one' : 'spots'} at the end of their section’s line in every set.</span>
            </div>
          )}
        </div>
      )}
    </Dialog>
  )
}
