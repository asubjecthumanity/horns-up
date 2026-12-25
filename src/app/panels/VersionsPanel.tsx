import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { restoreRevision } from '@core/arrange'
import { coordinateOf, shortCoordinate } from '@core/coords'
import { changesSince, labelOf, takeRevision, type DotChange } from '@core/ops'
import type { Revision, Show } from '@core/types'
import { plural } from '@core/words'
import { openBackup } from '@app/state/documents'
import { useSettings } from '@app/state/settings'
import { useStore } from '@app/state/store'
import { Button, MenuButton } from '@app/ui/kit'
import { undoThis } from '@app/state/undo'
import { focusOn, useSettledShow } from './actions'
import { Block } from './parts'

export function VersionsPanel(): ReactNode {
  const show = useSettledShow()
  return (
    <>
      <Mark show={show} />
      {show.revisions.slice().reverse().map((rev) => <Version key={rev.id} show={show} rev={rev} />)}
      <EarlierSaves />
      <UndoList />
    </>
  )
}

// ───────────────────────── Versions the writer marked

const shortDate = (d: Date): string => d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
const when = (iso: string): string => {
  const d = new Date(iso)
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  return d.toDateString() === new Date().toDateString() ? `Today, ${time}` : `${shortDate(d)}${d.getFullYear() === new Date().getFullYear() ? '' : ` ${d.getFullYear()}`}, ${time}`
}

function Mark({ show }: { show: Show }): ReactNode {
  const [name, setName] = useState<string | null>(null)
  const suggested = `Handed out ${shortDate(new Date())}`
  const mark = (): void => {
    useStore.getState().apply('Mark version', (s) => takeRevision(s, (name ?? suggested).trim() || suggested))
    setName(null)
  }
  return (
    <Block title="Mark a version">
      <p className="quiet-text">Mark one each time you hand out dots. Later you can see exactly whose dots changed and print only those.</p>
      <div className="line">
        <input className="input grow" aria-label="Version name" value={name ?? suggested} maxLength={60} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.target.select()} onKeyDown={(e) => e.key === 'Enter' && mark()} />
        <Button look="primary" onClick={mark}>Mark</Button>
      </div>
      {!show.revisions.length && <p className="quiet-text">No versions marked yet.</p>}
    </Block>
  )
}

function Version({ show, rev }: { show: Show; rev: Revision }): ReactNode {
  const [open, setOpen] = useState(false)
  const changes = useMemo(() => changesSince(show, rev), [show, rev])
  const lengths = useMemo(() => lengthChanges(show, rev), [show, rev])
  const gone = rev.performers.filter((p) => !show.performers.some((q) => q.id === p.id)).length
  const people = new Set(changes.map((c) => c.performerId)).size
  const same = !changes.length && !lengths.length && !gone
  const apply = useStore.getState().apply
  return (
    <Block title={rev.name} aside={when(rev.date)}>
      <div className="line">
        <p className="quiet-text grow">
          {same ? 'Nothing has changed since.' : [
            changes.length ? `${plural(changes.length, 'dot')} changed for ${plural(people, 'person', 'people')}` : 'No dots changed',
            lengths.length ? `${plural(lengths.length, 'set')} with new counts` : '',
            gone ? `${plural(gone, 'person', 'people')} no longer in the show` : '',
          ].filter(Boolean).join(', ') + '.'}
        </p>
        <MenuButton label={`More for ${rev.name}`} icon="more" items={[
          { label: 'Go back to this version', icon: 'history', disabled: same, run: () => {
            apply(`Go back to ${rev.name}`, (s) => restoreRevision(s, rev))
            useStore.getState().toast(`The drill is back to ${rev.name}. Undo brings your later work back.`, 'good', undoThis())
          } },
          { label: 'Delete this version', icon: 'trash', danger: true, run: () => {
            apply('Delete version', (s) => ({ ...s, revisions: s.revisions.filter((r) => r.id !== rev.id) }))
            useStore.getState().toast(`Deleted ${rev.name}. The drill itself is untouched.`, 'info', undoThis())
          } },
        ]} />
      </div>
      {!same && <Button aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide changes' : 'See what changed'}</Button>}
      {open && !same && <Changes show={show} changes={changes} lengths={lengths} />}
    </Block>
  )
}

interface LengthChange { setId: string; text: string }

/** Counts are printed on cards too, so a longer set matters as much as a moved dot. */
function lengthChanges(show: Show, rev: Revision): LengthChange[] {
  const old = new Map(rev.sets.map((s) => [s.id, s]))
  return show.sets.flatMap((s) => {
    const was = old.get(s.id)
    if (!was || (was.counts === s.counts && was.hold === s.hold)) return []
    const say = (x: { counts: number; hold: number }): string => `${x.counts}${x.hold ? ` and hold ${x.hold}` : ''}`
    return [{ setId: s.id, text: `${say(was)} counts, now ${say(s)}` }]
  })
}

function Changes({ show, changes, lengths }: { show: Show; changes: DotChange[]; lengths: LengthChange[] }): ReactNode {
  const rounding = useSettings((s) => s.rounding)
  const people = useMemo(() => new Map(show.performers.map((p) => [p.id, p])), [show.performers])
  const order = [...show.sets.map((s) => s.id), ...new Set(changes.filter((c) => !show.sets.some((s) => s.id === c.setId)).map((c) => c.setId))]
  const bySet = new Map<string, DotChange[]>()
  for (const c of changes) bySet.set(c.setId, [...(bySet.get(c.setId) ?? []), c])
  const say = (p: DotChange['before'], none: string): string => (p ? shortCoordinate(coordinateOf(p, show.field, rounding)) : none)
  return (
    <div className="sp-changes">
      {order.map((id) => {
        const list = bySet.get(id) ?? []
        const longer = lengths.find((l) => l.setId === id)
        if (!list.length && !longer) return null
        const at = show.sets.findIndex((s) => s.id === id)
        const isNew = list.length > 0 && list.every((c) => !c.before)
        const name = `Set ${show.sets[at]?.name ?? list[0]!.setName}`
        return (
          <details key={id}>
            <summary>
              <b>{name}</b> {at < 0 ? 'was removed' : isNew ? 'is new' : [list.length ? plural(list.length, 'dot') : '', longer?.text ?? ''].filter(Boolean).join(', ')}
            </summary>
            {at >= 0 && list.length > 0 && <Button onClick={() => { useStore.getState().goToSet(at); focusOn(list.map((c) => c.performerId)) }}>{`Show ${list.length === 1 ? 'them' : `these ${list.length}`} on the field`}</Button>}
            {!isNew && at >= 0 && (
              <ul className="sp-list">
                {list.map((c) => (
                  <li key={c.performerId}>
                    <button type="button" className="sp-change" onClick={() => { useStore.getState().goToSet(at); focusOn([c.performerId]) }}>
                      <b>{people.has(c.performerId) ? labelOf(show, people.get(c.performerId)!) : '?'}</b>
                      <span><s>{say(c.before, 'not in the show')}</s><span className="visually-hidden"> is now </span><span>{say(c.after, 'gone')}</span></span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </details>
        )
      })}
    </div>
  )
}

// ───────────────────────── Earlier saves of the file

function EarlierSaves(): ReactNode {
  const path = useStore((s) => s.path)
  const saved = useStore((s) => s.savedShow)
  const [list, setList] = useState<{ id: string; savedAt: string; size: number }[] | null>(null)
  useEffect(() => {
    if (!path) return setList(null)
    let live = true
    window.desk.listBackups(path).then((l) => live && setList(l), () => live && setList([]))
    return () => { live = false }
  }, [path, saved])
  return (
    <Block title="Earlier saves of this file" fold startOpen aside={list?.length ? String(list.length) : undefined}>
      {!path ? <p className="quiet-text">Save the show once, and the last 20 saves are kept here.</p>
        : !list ? <p className="quiet-text">Looking</p>
        : !list.length ? <p className="quiet-text">Nothing yet. Each time you save, the save before it is kept here.</p>
        : (
          <>
            <ul className="sp-list">
              {list.map((b) => (
                <li key={b.id} className="line">
                  <span className="grow">{when(b.savedAt)}</span>
                  <Button aria-label={`Open a copy from ${when(b.savedAt)}`} onClick={() => void openBackup(path, b.id)}>Open a copy</Button>
                </li>
              ))}
            </ul>
            <p className="quiet-text">A copy opens as a new show, so the current file stays as it is.</p>
          </>
        )}
    </Block>
  )
}

// ───────────────────────── Undo, as a list

const RECENT = 12

function UndoList(): ReactNode {
  const past = useStore((s) => s.past)
  const future = useStore((s) => s.future)
  const jump = useStore((s) => s.jumpToHistory)
  const [all, setAll] = useState(false)
  // Step k is the show after k edits; step 0 is how it was when opened.
  const steps = [
    { k: 0, label: 'Opened', at: 0 },
    ...past.map((e, i) => ({ k: i + 1, label: e.label, at: e.at })),
    ...future.map((e, i) => ({ k: past.length + 1 + i, label: e.label, at: e.at })),
  ].reverse()
  const now = past.length
  const near = all ? steps : steps.filter((s) => s.k > now - RECENT)
  return (
    <Block title="Undo list" fold startOpen aside={past.length ? plural(past.length, 'step') : undefined}>
      {steps.length < 2 ? <p className="quiet-text">Everything you do from here is listed, and you can go back to any step.</p> : (
        <ol className="sp-list sp-undo" reversed>
          {near.map((s) => (
            <li key={s.k}>
              <button type="button" className="sp-step" aria-current={s.k === now ? 'step' : undefined} data-undone={s.k > now} onClick={() => jump(s.k)}>
                <span className="grow truncate">{s.label}</span>
                {s.k === now ? <span>You are here</span> : s.at ? <span>{new Date(s.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</span> : null}
              </button>
            </li>
          ))}
        </ol>
      )}
      {near.length < steps.length && <button type="button" className="sp-more" onClick={() => setAll(true)}>{`Show ${steps.length - near.length} earlier`}</button>}
    </Block>
  )
}
