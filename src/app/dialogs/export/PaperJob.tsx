/** Dot cards, drill charts, storyboard and count sheet: options beside the real pages. */
import { useMemo, type ReactNode } from 'react'
import { useStore } from '@app/state/store'
import { useSettings } from '@app/state/settings'
import { Field, NumberInput, Select } from '@app/ui/kit'
import type { Show } from '@core/types'
import { plural } from '@core/words'
import { makeCards } from '@share/cards'
import { makeCharts, makeStoryboard } from '@share/charts'
import { makeCountSheet } from '@share/countsheet'
import type { Sheets } from '@share/page'
import { rasterText } from '@share/paint'
import { dated, stampOf } from '@share/versions'
import { changedSince, makeSheet } from '@share/words'
import { useChoices, type What } from './choices'
import { Choice, peopleOf, setsIn, SetsPicker, Toggle, WhoPicker, type Job, type Range, type Who } from './parts'

export type PaperKind = Extract<What, 'cards' | 'charts' | 'storyboard' | 'countsheet'>

export interface PaperPlan { sheets: Sheets; facts: string; empty: string; action: string; job: Job }
export interface PaperState {
  who: Who
  range: Range
  since: string
  version: string | null
  /** Asked for each time and never remembered, so nobody's injury prints because of a switch thrown last month. */
  privateNotes: boolean
}

const VIEWS = [
  { value: 'director' as const, label: 'From the stands', hint: 'Audience at the bottom of the page' },
  { value: 'performer' as const, label: 'From the field', hint: 'Turned around, the way performers see it' },
]

export function usePaperPlan(kind: PaperKind | null, show: Show, state: PaperState): PaperPlan | null {
  const rounding = useSettings((s) => s.rounding)
  const selection = useStore((s) => s.selection)
  const { page, cards, charts, storyboard, countsheet } = useChoices()
  const { who, range, since, version, privateNotes } = state
  const sheet = useMemo(() => makeSheet(show, rounding), [show, rounding])
  return useMemo(() => {
    if (!kind) return null
    const people = peopleOf(show, who, selection)
    const sets = setsIn(range)
    const stamp = stampOf(show, version)
    const { paper } = page
    const name = show.title.trim() || 'Show'
    const pdf = (what: string, sheets: Sheets): Job => ({
      title: `Save ${what}`,
      fileName: `${name} ${what}`,
      kind: { name: 'PDF', extension: 'pdf' },
      make: async (report, signal) => {
        const { writePdf } = await import('@share/pdf')
        return writePdf(sheets, { author: show.designer, signal, raster: rasterText, onProgress: (done, total) => report(done / total) })
      },
    })
    const pages = (s: Sheets): string => `${plural(s.count, 'page')} of ${paper === 'a4' ? 'A4' : 'letter'} paper`
    const nobody = !show.performers.length ? 'Add people to the show and their pages appear here.' : 'Nobody is chosen. Pick a section or choose everyone.'

    if (kind === 'cards') {
      const revision = show.revisions.find((r) => r.id === since)
      const changes = revision && changedSince(sheet, revision)
      const sheets = makeCards(sheet, { ...cards, paper, people, sets, stamp, changes, privateNotes, changedOnly: !!changes && cards.changedOnly })
      const who = new Set(changes ? people.filter((id) => changes.people.has(id)) : people).size
      return {
        sheets,
        facts: sheets.count ? `${plural(sheets.cards, 'card')} for ${plural(who, 'person', 'people')} on ${pages(sheets)}` : '',
        empty: people.length && revision ? `Nobody here needs a new card. Every dot reads the same as in ${revision.name}.` : nobody,
        action: 'Save cards',
        job: pdf(changes ? 'changed dot cards' : 'dot cards', sheets),
      }
    }
    if (kind === 'charts') {
      const sheets = makeCharts(sheet, { ...charts, paper, people, sets, stamp })
      return { sheets, facts: pages(sheets), empty: nobody, action: 'Save charts', job: pdf('drill charts', sheets) }
    }
    if (kind === 'storyboard') {
      const sheets = makeStoryboard(sheet, { ...storyboard, across: Number(storyboard.across) as 2 | 3 | 4 | 5, paper, sets, stamp })
      return { sheets, facts: pages(sheets), empty: nobody, action: 'Save storyboard', job: pdf('storyboard', sheets) }
    }
    const sheets = makeCountSheet(sheet, { ...countsheet, paper, sets, stamp })
    return { sheets, facts: pages(sheets), empty: nobody, action: 'Save count sheet', job: pdf('count sheet', sheets) }
  }, [kind, show, sheet, who, range, since, version, privateNotes, selection, page, cards, charts, storyboard, countsheet])
}

export function PaperOptions({ kind, show, state, onState }: { kind: PaperKind; show: Show; state: PaperState; onState: (patch: Partial<PaperState>) => void }): ReactNode {
  const { page, cards, charts, storyboard, countsheet, choose } = useChoices()
  const anyNotes = show.sets.some((s) => s.notes.length)
  const about = show.performers.filter((p) => p.notes?.trim()).length
  const anyInk = show.sets.some((s) => s.ink?.length)
  const paper = <Choice label="Paper" value={page.paper} options={[{ value: 'letter', label: 'Letter' }, { value: 'a4', label: 'A4' }]} onChange={(v) => choose('page', { paper: v })} />
  const who = <WhoPicker show={show} who={state.who} onChange={(v) => onState({ who: v })} />
  const sets = <SetsPicker show={show} range={state.range} onChange={(range) => onState({ range })} />

  if (kind === 'cards')
    return (
      <>
        {show.revisions.length > 0 && (
          <Field label="Print">
            <Select value={state.since || 'all'} onChange={(v) => onState({ since: v === 'all' ? '' : v })} options={[{ value: 'all', label: 'Every card' }, ...[...show.revisions].reverse().map((r) => ({ value: r.id, label: `Changed since ${dated(r.name, new Date(r.date))}` }))]} />
          </Field>
        )}
        {state.since && <Toggle label="Leave out sets that did not change" on={cards.changedOnly} onChange={(v) => choose('cards', { changedOnly: v })} />}
        {who}
        {sets}
        <Choice label="Cards on a page" value={cards.size} onChange={(v) => choose('cards', { size: v })} options={[{ value: 'quarter', label: '4' }, { value: 'half', label: '2' }, { value: 'full', label: '1' }]} />
        {cards.size !== 'full' && (
          <>
            <Choice label="After cutting" value={cards.order} onChange={(v) => choose('cards', { order: v })} options={[{ value: 'stack', label: 'Piles in order' }, { value: 'across', label: 'Pages in order' }]} />
            <p className="ex-note">{cards.order === 'across' ? 'Neighbors print side by side. Best when each page is cut by itself.' : cards.size === 'quarter' ? 'Cut the whole pile at once. Stack the four piles from the top: top left, top right, bottom left, bottom right. The cards are in order.' : 'Cut the whole pile at once and put the left pile on the right one. The cards are in order.'}</p>
          </>
        )}
        {paper}
        <Choice label="Step size" value={cards.steps} onChange={(v) => choose('cards', { steps: v })} options={[{ value: 'here', label: 'Into this dot', hint: 'Beside each dot, the walk that gets there. Phones show it this way too' }, { value: 'next', label: 'To the next dot', hint: 'Beside each dot, the walk that leaves it' }, { value: 'off', label: 'Off' }]} />
        <Toggle label="Bar numbers" on={cards.bars} onChange={(v) => choose('cards', { bars: v })} />
        <Toggle label="Halfway points" help="Where they are at the middle count" on={cards.mids} onChange={(v) => choose('cards', { mids: v })} />
        <Toggle label="Notes and facings" help="What you wrote for the set, and how to get there" on={cards.notes} onChange={(v) => choose('cards', { notes: v })} />
        {about > 0 && <Toggle label="Private notes about people" help={`${about === 1 ? '1 person has' : `${about} people have`} one in the People tab, such as an injury. Whoever sees the card can read it.`} on={state.privateNotes} onChange={(v) => onState({ privateNotes: v })} />}
        <Field row label="Blank lines to write on"><span className="ex-small"><NumberInput label="Blank lines to write on" value={cards.blankRows} min={0} max={30} decimals={0} onChange={(v) => choose('cards', { blankRows: v })} /></span></Field>
      </>
    )
  if (kind === 'charts')
    return (
      <>
        {who}
        {sets}
        <Choice label="Pages" value={charts.split} onChange={(v) => choose('charts', { split: v })} options={[{ value: 'together', label: 'One per set' }, { value: 'caption', label: 'One per caption', hint: 'Woodwinds, brass, percussion and guard each get their own, with the others faint' }]} />
        <Choice label="Seen" value={charts.view} onChange={(v) => choose('charts', { view: v })} options={VIEWS} />
        <Choice label="Shows" value={charts.zoom} onChange={(v) => choose('charts', { zoom: v })} options={[{ value: 'field', label: 'The whole field' }, { value: 'people', label: 'Close in' }]} />
        <Choice label="Beside each symbol" value={charts.labels} onChange={(v) => choose('charts', { labels: v })} options={[{ value: 'label', label: 'Label' }, { value: 'name', label: 'Name' }, { value: 'none', label: 'Nothing' }]} />
        {paper}
        <Toggle label="Walks from the set before" on={charts.paths} onChange={(v) => choose('charts', { paths: v })} />
        <Toggle label="Next set, faintly" on={charts.ghostNext} onChange={(v) => choose('charts', { ghostNext: v })} />
        {anyNotes && <Toggle label="Notes" on={charts.notes} onChange={(v) => choose('charts', { notes: v })} />}
        {anyInk && <Toggle label="Pencil marks" on={charts.ink} onChange={(v) => choose('charts', { ink: v })} />}
        <Toggle label="Black and white" help="Clear on a school copier" on={charts.plain} onChange={(v) => choose('charts', { plain: v })} />
      </>
    )
  if (kind === 'storyboard')
    return (
      <>
        {sets}
        <Choice label="Pictures across" value={storyboard.across} onChange={(v) => choose('storyboard', { across: v })} options={(['2', '3', '4', '5'] as const).map((v) => ({ value: v, label: v }))} />
        <Choice label="Seen" value={storyboard.view} onChange={(v) => choose('storyboard', { view: v })} options={VIEWS} />
        {paper}
        {anyNotes && <Toggle label="Notes" on={storyboard.notes} onChange={(v) => choose('storyboard', { notes: v })} />}
        {anyInk && <Toggle label="Pencil marks" on={storyboard.ink} onChange={(v) => choose('storyboard', { ink: v })} />}
        <Toggle label="Black and white" on={storyboard.plain} onChange={(v) => choose('storyboard', { plain: v })} />
      </>
    )
  return (
    <>
      {sets}
      {paper}
      <Toggle label="Times and tempo" help="When each move starts, from the top of the show" on={countsheet.times} onChange={(v) => choose('countsheet', { times: v })} />
      <Toggle label="How people move" help="Follow the leader, gates, late starts" on={countsheet.moves} onChange={(v) => choose('countsheet', { moves: v })} />
      <Toggle label="Room to write" on={countsheet.roomy} onChange={(v) => choose('countsheet', { roomy: v })} />
    </>
  )
}
