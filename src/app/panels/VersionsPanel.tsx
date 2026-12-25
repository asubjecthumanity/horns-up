import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { restoreRevision } from '@core/arrange'
import { shortCoordinate } from '@core/coords'
import { labelOf, takeRevision } from '@core/ops'
import type { DrillSet, PerformerId, Revision, Show } from '@core/types'
import { plural } from '@core/words'
import { openBackup } from '@app/state/documents'
import { useSettings } from '@app/state/settings'
import { useStore } from '@app/state/store'
import { Button, MenuButton } from '@app/ui/kit'
import { undoThis } from '@app/state/undo'
import { strideLabel } from '@share/phrases'
import { isSame } from '@share/versions'
import { changedSince, makeSheet, ownWords, type Changes, type Dot, type Sheet } from '@share/words'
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
  const rounding = useSettings((s) => s.rounding)
  const { sheet, changes } = useMemo(() => {
    const sheet = makeSheet(show, rounding)
    return { sheet, changes: changedSince(sheet, rev) }
  }, [show, rev, rounding])
  const same = useMemo(() => isSame(show, rev), [show, rev])
  const gone = rev.performers.filter((p) => !show.performers.some((q) => q.id === p.id)).length
  const need = changes.people.size
  const moved = JSON.stringify(rev.field) !== JSON.stringify(show.field)
  const apply = useStore.getState().apply
  return (
    <Block title={rev.name} aside={when(rev.date)}>
      <div className="line">
        <p className="quiet-text grow">
          {same ? 'Nothing has changed since.' : [
            need ? `${plural(need, 'person needs', 'people need')} a new sheet` : 'Nobody needs a new sheet',
            gone ? `${plural(gone, 'person is', 'people are')} no longer in the show` : '',
            moved ? `The field was ${rev.field.name}` : '',
          ].filter(Boolean).join('. ') + '.'}
        </p>
        <MenuButton label={`More for ${rev.name}`} icon="more" items={[
          { label: 'Go back to this version', icon: 'history', disabled: same, run: () => {
            apply(`Go back to ${rev.name}`, (s) => restoreRevision(s, rev), { exact: true })
            useStore.getState().toast(`The drill is back to ${rev.name}${moved ? `, and so is the field: ${rev.field.name}` : ''}. Undo brings your later work back.`, 'good', undoThis())
          } },
          { label: 'Delete this version', icon: 'trash', danger: true, run: () => {
            apply('Delete version', (s) => ({ ...s, revisions: s.revisions.filter((r) => r.id !== rev.id) }))
            useStore.getState().toast(`Deleted ${rev.name}. The drill itself is untouched.`, 'info', undoThis())
          } },
        ]} />
      </div>
      {need > 0 && (
        <div className="wrap">
          <Button aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide changes' : 'See what changed'}</Button>
          <Button icon="print" onClick={() => useStore.getState().setUi({ dialog: { kind: 'export', props: { changedSince: rev.id } } })}>Print only those</Button>
        </div>
      )}
      {open && need > 0 && <ChangeList sheet={sheet} changes={changes} />}
    </Block>
  )
}

const length = (s: DrillSet): string => `${plural(s.counts, 'count')}${s.hold ? ` and hold ${s.hold}` : ''}`

/** What differs for this one person: the dot if that moved, otherwise the first other thing their sheet says. */
function difference(before: Dot | undefined, after: Dot, was: Show, now: Show): [string, string] | null {
  if (!before) return ['not in this set', shortCoordinate(after.spot)]
  const [old, own] = [ownWords(before, was), ownWords(after, now)]
  if (old[0] !== own[0] || old[1] !== own[1]) return [shortCoordinate(before.spot), shortCoordinate(after.spot)]
  if (before.facing !== after.facing) return [before.facing ?? 'No turn', after.facing ?? 'No turn']
  if (before.how.join() !== after.how.join()) return [before.how.join('. ') || 'Straight there', after.how.join('. ') || 'Straight there']
  // New counts change everyone's step. The line above the list has said so already.
  if (before.set.counts !== after.set.counts || old.join() === own.join()) return null
  const [a, b] = [before, after].map((d) => strideLabel(d.step))
  return a === b ? ['Same dot', 'a new spot halfway'] : [a!, `${b!}, same dot`]
}

function ChangeList({ sheet, changes }: { sheet: Sheet; changes: Changes }): ReactNode {
  const { show } = sheet
  const { since } = changes
  const was = useMemo(() => ({ ...show, field: since.field, sets: since.sets, performers: since.performers }), [show, since])
  const old = new Map(since.sets.map((s) => [s.id, s]))
  const oldLabels = new Map(since.performers.map((p) => [p.id, labelOf(was, p)]))
  const renamed = sheet.people.filter((p) => oldLabels.has(p.id) && oldLabels.get(p.id) !== p.label)
  return (
    <div className="sp-changes">
      {renamed.length > 0 && (
        <details>
          <summary><b>New labels</b> {plural(renamed.length, 'person', 'people')}</summary>
          <ul className="sp-list">{renamed.map((p) => <Changed key={p.id} label={p.label} ids={[p.id]} was={oldLabels.get(p.id)!} now={p.label} />)}</ul>
        </details>
      )}
      {show.sets.map((set, at) => {
        const people = sheet.people.filter((p) => changes.sets.get(p.id)?.has(set.id))
        if (!people.length) return null
        const before = old.get(set.id)
        const rows = before ? people.flatMap((p) => {
          const words = difference(changes.was(p.id, set.id), sheet.dots(p.id)[at]!, was, show)
          return words ? [{ id: p.id, label: p.label, words }] : []
        }) : []
        const told = !before ? 'is new' : [
          before.name !== set.name && `was set ${before.name}`,
          (before.counts !== set.counts || before.hold !== set.hold) && `${length(before)}, now ${length(set)}`,
          rows.length > 0 && plural(rows.length, 'person', 'people'),
        ].filter(Boolean).join(', ')
        return (
          <details key={set.id}>
            <summary><b>Set {set.name}</b> {told}</summary>
            {rows.length > 0 && <Button onClick={() => { useStore.getState().goToSet(at); focusOn(rows.map((r) => r.id)) }}>{`Show ${rows.length === 1 ? 'them' : `these ${rows.length}`} on the field`}</Button>}
            {rows.length > 0 && <ul className="sp-list">{rows.map((r) => <Changed key={r.id} label={r.label} ids={[r.id]} at={at} was={r.words[0]} now={r.words[1]} />)}</ul>}
          </details>
        )
      })}
      {changes.removed.length > 0 && <p className="quiet-text">{changes.removed.length === 1 ? `Set ${changes.removed[0]} was removed.` : `Sets ${changes.removed.join(', ')} were removed.`}</p>}
    </div>
  )
}

function Changed({ label, ids, at, was, now }: { label: string; ids: PerformerId[]; at?: number; was: string; now: string }): ReactNode {
  return (
    <li>
      <button type="button" className="sp-change" onClick={() => {
        if (at !== undefined) useStore.getState().goToSet(at)
        focusOn(ids)
      }}>
        <b>{label}</b>
        <span><s>{was}</s><span className="visually-hidden"> is now </span><span>{now}</span></span>
      </button>
    </li>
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
      {!path ? <p className="quiet-text">Save the show once. After that, the last 10 saves are kept here, and the last one of each day for 30 days.</p>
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
