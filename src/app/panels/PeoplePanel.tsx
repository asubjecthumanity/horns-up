import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import * as ops from '@core/ops'
import { moveSection, renumberSection, type NumberOrder } from '@core/roster'
import { hasWords } from '@core/text'
import type { Id, Performer, PerformerId, Section } from '@core/types'
import { plural, sectionNoun } from '@core/words'
import { AddPeople } from '@app/people/AddPeople'
import { RosterDialog } from '@app/people/RosterDialog'
import { SectionDialog } from '@app/people/SectionDialog'
import { SymbolMark } from '@app/people/SymbolMark'
import { useStore } from '@app/state/store'
import { Button, Field, IconButton, MenuButton, NumberInput, Select, Switch, TextInput, type MenuEntry } from '@app/ui/kit'
import { Icon } from '@app/ui/Icon'
import './people-panel.css'

type Opened = null | { kind: 'add'; sectionId?: Id } | { kind: 'section'; sectionId?: Id } | { kind: 'roster' }

/** Which sections are unfolded, kept while the app runs so switching tabs doesn't fold them again. */
const unfolded = new Set<Id>()

const store = useStore.getState
/** Starts with whoever is selected, but only when they could be meant: nobody loses half the band in one day. */
const FEW = 8
const rewrite = (mode: 'leave' | 'join' | 'switch' | 'trade', selected: PerformerId[]): void =>
  store().setUi({ dialog: { kind: 'rewrite', props: { mode, performerIds: selected.length > FEW ? [] : selected } } })

export function PeoplePanel(): ReactNode {
  const performers = useStore((s) => s.show.performers)
  const sections = useStore((s) => s.show.sections)
  const selection = useStore((s) => s.selection)
  const [query, setQuery] = useState('')
  const [opened, setOpened] = useState<Opened>(null)
  const [details, setDetails] = useState<PerformerId | null>(null)
  const [, refold] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const chosen = useMemo(() => new Set(selection), [selection])
  // Clicking one dot on the chart brings its row into view when its section is unfolded.
  const only = selection.length === 1 ? selection[0] : undefined
  useEffect(() => {
    if (only && !list.current?.contains(document.activeElement)) list.current?.querySelector(`[data-id="${only}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [only])
  const close = (): void => setOpened(null)
  const unfold = (id: Id, open = true): void => {
    if (open) unfolded.add(id)
    else unfolded.delete(id)
    refold((n) => n + 1)
  }
  const q = query.trim()
  const groups = useMemo(() => {
    const by = new Map<Id, Performer[]>(sections.map((s) => [s.id, []]))
    for (const p of performers) by.get(p.sectionId)?.push(p)
    return by
  }, [performers, sections])
  const here = selection.length ? performers.filter((p) => chosen.has(p.id) && !p.vacant).map((p) => p.id) : []
  const open = performers.filter((p) => p.vacant).length

  // Rows keep these for as long as the panel lives, so typing one name doesn't redraw three hundred.
  const pick = useCallback((id: PerformerId, e: MouseEvent) => {
    const s = store()
    if (e.metaKey || e.ctrlKey) return s.select([id], 'toggle')
    const last = s.selection.at(-1)
    if (e.shiftKey && last) {
      const ids = s.show.performers.map((p) => p.id)
      const [a, b] = [ids.indexOf(last), ids.indexOf(id)].sort((x, y) => x - y)
      return s.select(ids.slice(a, b! + 1), 'add')
    }
    s.select([id])
  }, [])
  const toggleDetails = useCallback((id: PerformerId) => setDetails((d) => (d === id ? null : id)), [])

  return (
    <div className="pp">
      <header className="section pp-top">
        <div className="line">
          <h3 className="grow">{performers.length ? <>{plural(performers.length - open, 'person', 'people')}{open > 0 && <span className="pp-open"> and {plural(open, 'open spot')}</span>}</> : 'Nobody yet'}</h3>
          <MenuButton label="Add people" text="Add" icon="add" look="plain" items={[
            { label: 'Add people…', icon: 'people', run: () => setOpened({ kind: 'add' }) },
            { label: 'Paste a roster…', icon: 'sheet', run: () => setOpened({ kind: 'roster' }) },
            { label: 'New section…', icon: 'add', run: () => setOpened({ kind: 'section' }) },
          ]} />
        </div>
        {performers.length > 0 && (
          <>
            <div className="pp-change" role="group" aria-label="When someone changes">
              <Button onClick={() => rewrite('leave', here)}>Someone left…</Button>
              <Button onClick={() => rewrite('join', here.slice(0, 1))}>Someone joined…</Button>
              <Button onClick={() => rewrite('trade', here.slice(0, 2))}>Trade spots…</Button>
              <Button onClick={() => rewrite('switch', here.slice(0, 1))}>Switched instrument…</Button>
            </div>
            <div className="pp-search">
              <Icon name="search" size={14} />
              <input className="input" type="search" aria-label="Filter people" placeholder="Filter by name or label" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setQuery('')} />
            </div>
          </>
        )}
      </header>
      {!performers.length && !sections.length ? (
        <div className="empty">
          <p>Add sections with a number of spots, or paste your class list and get a spot for everyone on it.</p>
          <Button look="primary" icon="add" onClick={() => setOpened({ kind: 'add' })}>Add people</Button>
          <Button icon="sheet" onClick={() => setOpened({ kind: 'roster' })}>Paste a roster</Button>
        </div>
      ) : (
        <div ref={list} className="pp-list" onKeyDown={(e) => walk(e, list.current!)}>
          {sections.map((s, i) => {
            const all = groups.get(s.id)!
            const found = q ? all.filter((p) => hasWords(`${p.label ?? s.code + p.number} ${p.name ?? ''}`, q)) : all
            if (q && !found.length) return null
            return (
              <Group
                key={s.id}
                section={s}
                people={found}
                size={all.length}
                chosen={chosen}
                open={!!q || unfolded.has(s.id)}
                first={i === 0}
                last={i === sections.length - 1}
                details={details}
                onFold={(o) => unfold(s.id, o)}
                onOpen={setOpened}
                onPick={pick}
                onDetails={toggleDetails}
              />
            )
          })}
          {q && ![...groups].some(([id, ps]) => ps.some((p) => hasWords(`${p.label ?? (sections.find((s) => s.id === id)?.code ?? '') + p.number} ${p.name ?? ''}`, q))) && <p className="empty">Nobody matches “{query}”.</p>}
        </div>
      )}
      {opened?.kind === 'add' && <AddPeople sectionId={opened.sectionId} onClose={close} onAdded={(id) => unfold(id)} onCustom={() => setOpened({ kind: 'section' })} />}
      {opened?.kind === 'section' && <SectionDialog sectionId={opened.sectionId} onClose={close} onMade={(id) => queueMicrotask(() => setOpened({ kind: 'add', sectionId: id }))} />}
      {opened?.kind === 'roster' && <RosterDialog onClose={close} />}
    </div>
  )
}

/** Down and Enter go to the next name, Up to the one before; left and right reach the buttons beside it. */
function walk(e: KeyboardEvent, list: HTMLElement): void {
  const el = e.target as HTMLElement
  const row = el.closest('.pp-row')
  if (!row || e.metaKey || e.ctrlKey || e.altKey) return
  const input = el instanceof HTMLInputElement ? el : null
  const names = [...list.querySelectorAll<HTMLInputElement>('.pp-name')]
  const at = names.indexOf(row.querySelector('.pp-name')!)
  const go = (to: HTMLElement | null | undefined): void => {
    if (!to) return
    e.preventDefault()
    to.focus()
  }
  if (e.key === 'ArrowDown' || (e.key === 'Enter' && input)) go(names[at + 1] ?? (e.key === 'Enter' ? null : input))
  else if (e.key === 'ArrowUp') go(names[at - 1] ?? input)
  else if (e.key === 'Tab' && input && names[at + (e.shiftKey ? -1 : 1)]) go(names[at + (e.shiftKey ? -1 : 1)])
  else if (e.key === 'ArrowRight' && (!input || input.selectionStart === input.value.length)) go(input ? row.querySelector<HTMLElement>('.pp-more') : row.querySelector<HTMLElement>('.pp-name'))
  else if (e.key === 'ArrowLeft' && (!input || input.selectionEnd === 0)) go(input ? row.querySelector<HTMLElement>('.pp-label') : row.querySelector<HTMLElement>('.pp-name'))
  // Letters typed here are names, never shortcuts.
  if (input || e.key.startsWith('Arrow')) e.stopPropagation()
}

interface GroupProps {
  section: Section
  people: Performer[]
  size: number
  chosen: ReadonlySet<PerformerId>
  open: boolean
  first: boolean
  last: boolean
  details: PerformerId | null
  onFold: (open: boolean) => void
  onOpen: (o: Opened) => void
  onPick: (id: PerformerId, e: MouseEvent) => void
  onDetails: (id: PerformerId) => void
}

function Group({ section, people, size, chosen, open, first, last, details, onFold, onOpen, onPick, onDetails }: GroupProps): ReactNode {
  const picked = people.reduce((n, p) => n + Number(chosen.has(p.id)), 0)
  const crowd = sectionNoun(section.name, 2)
  const outsiders = [...chosen].filter((id) => !people.some((p) => p.id === id))
  const renumber = (order: NumberOrder): void => store().apply(`Renumber ${crowd}`, (show) => renumberSection(show, section.id, order, store().setIndex))
  const remove = async (): Promise<void> => {
    const notes = store().show.sets.reduce((n, set) => n + set.notes.filter((x) => x.audience === section.id).length, 0)
    if (size || notes) {
      const answer = await window.desk.ask({
        message: size ? `Delete ${section.name} and its ${plural(size, 'person', 'people')}?` : `Delete ${section.name}?`,
        detail: [
          size && 'Their dots come out of every set.',
          notes && `${notes === 1 ? 'The note' : `The ${notes} notes`} written for them ${notes === 1 ? 'stays' : 'stay'} in the Notes tab, for you to give to someone else or delete.`,
          'You can undo this.',
        ].filter(Boolean).join(' '),
        buttons: ['Delete section', 'Cancel'],
      })
      if (answer !== 0) return
    }
    store().apply(`Delete section ${section.name}`, (show) => ops.removeSection(show, section.id))
  }
  const items: MenuEntry[] = [
    { label: `Add ${crowd}…`, icon: 'add', run: () => onOpen({ kind: 'add', sectionId: section.id }) },
    { label: 'Name, symbol and color…', icon: 'pencil', run: () => onOpen({ kind: 'section', sectionId: section.id }) },
    ...(outsiders.length ? [{ label: `Move ${plural(outsiders.length, 'selected person', 'selected people')} here`, icon: 'people' as const, run: () => {
      store().apply(`Move ${plural(outsiders.length, 'person', 'people')} to ${crowd}`, (show) => ops.changeSection(show, outsiders, section.id))
      onFold(true)
    } }] : []),
    'line',
    { label: 'Number from side 1 to side 2', run: () => renumber('field'), disabled: size < 2 },
    { label: 'Number by last name', run: () => renumber('names'), disabled: size < 2 || !people.some((p) => p.name) },
    { label: 'Close holes in the numbers', run: () => renumber('listed'), disabled: people.every((p, i) => p.number === i + 1) },
    'line',
    { label: 'Move up', icon: 'up', disabled: first, run: () => store().apply('Reorder sections', (show) => moveSection(show, section.id, -1)) },
    { label: 'Move down', icon: 'down', disabled: last, run: () => store().apply('Reorder sections', (show) => moveSection(show, section.id, 1)) },
    { label: 'Delete section', icon: 'trash', danger: true, run: () => void remove() },
  ]
  return (
    <section className="pp-group" aria-label={section.name}>
      <header data-picked={picked > 0}>
        <IconButton icon={open ? 'down' : 'right'} label={open ? `Hide ${crowd}` : `Show ${crowd}`} aria-expanded={open} onClick={() => onFold(!open)} />
        <button type="button" className="pp-title" onClick={(e) => store().select(people.map((p) => p.id), e.metaKey || e.ctrlKey || e.shiftKey ? 'toggle' : 'replace')} title={`Select the ${crowd} on the chart`}>
          <SymbolMark symbol={section.symbol} color={section.color} />
          <span className="truncate">{section.name}</span>
          <span className="pp-code">{section.code}</span>
          <span className="pp-size">{picked > 0 && picked < people.length ? `${picked} of ${people.length}` : people.length}</span>
        </button>
        <MenuButton label={`${section.name} options`} icon="more" items={items} />
      </header>
      {open && people.length > 0 && (
        <ul>
          {people.map((p) => <Row key={p.id} person={p} section={section} on={chosen.has(p.id)} open={details === p.id} onPick={onPick} onDetails={onDetails} />)}
        </ul>
      )}
      {open && !people.length && <p className="pp-none">No {crowd} yet. <button type="button" className="rw-link" onClick={() => onOpen({ kind: 'add', sectionId: section.id })}>Add some</button></p>}
    </section>
  )
}

const change = (label: string, id: PerformerId, patch: Partial<Performer>, merge?: string): void => store().apply(label, (show) => ops.updatePerformer(show, id, patch), merge ? { merge } : undefined)

const Row = memo(function Row({ person: p, section, on, open, onPick, onDetails }: { person: Performer; section: Section; on: boolean; open: boolean; onPick: (id: PerformerId, e: MouseEvent) => void; onDetails: (id: PerformerId) => void }): ReactNode {
  const label = p.label ?? `${section.code}${p.number}`
  const [draft, setDraft] = useState<string | null>(null)
  const marks = [p.minStepsToFive && 'own step limit', p.notes && 'note'].filter(Boolean)
  const save = (): void => {
    const name = draft?.trim()
    setDraft(null)
    if (name === undefined || name === (p.name ?? '')) return
    change(name ? `Name ${label}` : `Clear ${label}’s name`, p.id, { name: name || undefined, ...(name ? { vacant: undefined } : {}) })
  }
  return (
    <li className="pp-row" data-id={p.id} data-on={on} data-open={open}>
      <button type="button" className="pp-label" tabIndex={-1} aria-pressed={on} aria-label={`Select ${label} on the chart`} onClick={(e) => onPick(p.id, e)}>{label}</button>
      <input
        className="pp-name"
        aria-label={`Name of ${label}`}
        value={draft ?? p.name ?? ''}
        placeholder={p.vacant ? 'Open spot' : 'Add a name'}
        spellCheck={false}
        autoComplete="off"
        onFocus={(e) => {
          e.target.select()
          // The chart shows whose name is being typed. A bigger selection that includes them stays.
          if (!on) store().select([p.id])
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && draft !== null) {
            e.stopPropagation()
            setDraft(null)
          }
        }}
      />
      <button type="button" className="pp-more" tabIndex={-1} aria-expanded={open} aria-label={`${label} details${marks.length ? `, has ${marks.join(' and ')}` : ''}`} onClick={() => onDetails(p.id)}>
        {p.notes && <Icon name="note" size={13} />}
        {p.minStepsToFive && <Icon name="measure" size={13} />}
        <Icon name={open ? 'up' : 'more'} size={14} />
      </button>
      {open && <Details person={p} label={label} />}
    </li>
  )
})

function Details({ person: p, label }: { person: Performer; label: string }): ReactNode {
  const sections = useStore((s) => s.show.sections)
  const limit = useStore((s) => s.show.limits.minStepsToFive)
  return (
    <div className="pp-details">
      <Field label="Section">
        <Select label={`Section of ${label}`} value={p.sectionId} options={sections.map((s) => ({ value: s.id, label: s.name }))} onChange={(id) => {
          unfolded.add(id)
          store().apply(`Move ${label} to another section`, (show) => ops.changeSection(show, [p.id], id))
        }} />
      </Field>
      <Field label="Own label">
        <TextInput label={`Own label for ${label}`} value={p.label ?? ''} placeholder={label} maxLength={6} onCommit={(v) => change(`Label ${label}`, p.id, { label: v.trim() || undefined })} />
      </Field>
      <div className="pp-line">
        <span id={`own-${p.id}`}>Smaller steps for this person</span>
        <Switch label={`Smaller steps for ${label}`} on={p.minStepsToFive !== undefined} onChange={(on) => change(`Step limit for ${label}`, p.id, { minStepsToFive: on ? limit + 1 : undefined })} />
      </div>
      {p.minStepsToFive !== undefined && (
        <Field row label={`Flag steps bigger than`}>
          <span className="pp-limit"><NumberInput label={`Biggest step for ${label}, in steps to 5 yards`} value={p.minStepsToFive} min={4} max={16} step={0.5} unit="to 5" onChange={(v) => change(`Step limit for ${label}`, p.id, { minStepsToFive: v }, `limit:${p.id}`)} /></span>
        </Field>
      )}
      <div className="pp-line">
        <span>Open spot, nobody marches it now</span>
        <Switch label={`${label} is an open spot`} on={!!p.vacant} onChange={(on) => change(on ? `Open spot ${label}` : `Fill spot ${label}`, p.id, on ? { vacant: true, name: undefined } : { vacant: undefined })} />
      </div>
      <Field label="Private note" help={`Seen by anyone you give this show file to. It never goes on phones, and prints on ${label}’s dot card only if you turn that on.`}>
        <TextInput label={`Private note about ${label}`} value={p.notes ?? ''} lines={2} placeholder="Knee brace, left-handed, shares a horn with…" onCommit={(v) => change(`Note about ${label}`, p.id, { notes: v.trim() || undefined })} />
      </Field>
      <div className="pp-actions">
        {!p.vacant && <Button onClick={() => rewrite('leave', [p.id])}>{label} left…</Button>}
        {!p.vacant && <Button onClick={() => rewrite('trade', [p.id])}>Trade spots…</Button>}
      </div>
    </div>
  )
}
