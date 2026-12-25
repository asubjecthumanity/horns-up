import { useMemo, useState, type KeyboardEvent, type ReactNode } from 'react'
import { APP_NAME } from '@core/brand'
import { coordinateOf, describeX, describeY, type Rounding } from '@core/coords'
import { FIELD_PRESETS } from '@core/field'
import { outsideLines, refield } from '@core/refield'
import type { FieldSpec, Limits, Show, Uniform } from '@core/types'
import { plural, stepInches, tidy } from '@core/words'
import { ShowPicture } from '@app/people/ShowPicture'
import { useSettings, type Settings } from '@app/state/settings'
import { useStore } from '@app/state/store'
import { Button, ColorInput, Dialog, Field, NumberInput, Segmented, Select, Switch, TextInput } from '@app/ui/kit'
import { FIELD_HINTS, FIELD_OPTIONS, type PresetId } from './fields'
import { UniformFigure } from './UniformFigure'
import './settings.css'

const PAGES = [
  { id: 'show', name: 'Show', Page: ShowPage },
  { id: 'field', name: 'Field', Page: FieldPage },
  { id: 'uniform', name: 'Uniform', Page: UniformPage },
  { id: 'limits', name: 'Step limits', Page: LimitsPage },
  { id: 'app', name: 'This computer', Page: AppPage },
] as const
type PageId = (typeof PAGES)[number]['id']

/** Settings that belong to the show, and the few that belong to the person using it. Everything but the field applies at once. */
export function SettingsDialog({ onClose, page: first = 'show' }: { onClose: () => void; page?: PageId }): ReactNode {
  const [page, setPage] = useState<PageId>(first)
  const at = PAGES.findIndex((p) => p.id === page)
  const { Page } = PAGES[at]!
  const onKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    const by = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0
    if (!by) return
    e.preventDefault()
    const next = PAGES[(at + by + PAGES.length) % PAGES.length]!
    setPage(next.id)
    document.getElementById(`st-tab-${next.id}`)?.focus()
  }
  return (
    <Dialog title="Show settings" onClose={onClose} width={860} foot={<Button look="primary" onClick={onClose}>Done</Button>}>
      <div className="st">
        <div className="st-tabs" role="tablist" aria-label="Settings" aria-orientation="vertical" onKeyDown={onKey}>
          {PAGES.map((p) => (
            <button key={p.id} id={`st-tab-${p.id}`} type="button" role="tab" aria-selected={p.id === page} aria-controls="st-page" data-autofocus={p.id === first || undefined} tabIndex={p.id === page ? 0 : -1} onClick={() => setPage(p.id)}>{p.name}</button>
          ))}
        </div>
        <div id="st-page" className="st-page" role="tabpanel" aria-labelledby={`st-tab-${page}`}><Page /></div>
      </div>
    </Dialog>
  )
}

function ShowPage(): ReactNode {
  const show = useStore((s) => s.show)
  const set = (label: string, patch: Partial<Show>): void => useStore.getState().apply(label, (s) => ({ ...s, ...patch }))
  return (
    <div className="st-form">
      <Field label="Show title"><TextInput value={show.title} maxLength={120} onCommit={(v) => set('Rename show', { title: v.trim() || 'Untitled show' })} /></Field>
      <Field label="Band or ensemble"><TextInput value={show.ensemble} maxLength={120} onCommit={(v) => set('Change ensemble', { ensemble: v.trim() })} /></Field>
      <div className="pair">
        <Field label="Season"><TextInput value={show.season} maxLength={40} onCommit={(v) => set('Change season', { season: v.trim() })} /></Field>
        <Field label="Drill written by"><TextInput value={show.designer} maxLength={120} onCommit={(v) => set('Change drill writer', { designer: v.trim() })} /></Field>
      </div>
      <Field label="Notes about the show" help="For you and your staff. Notes for a set belong in the Notes tab."><TextInput lines={6} value={show.notes} onCommit={(v) => set('Edit show notes', { notes: v })} /></Field>
      <p className="quiet-text">The title and ensemble are printed on every chart and dot sheet.</p>
    </div>
  )
}

// ───────────────────────── Field

const FEET = 22.5 / 12

function FieldPage(): ReactNode {
  const show = useStore((s) => s.show)
  const [draft, setDraft] = useState<FieldSpec>(show.field)
  const [from, setFrom] = useState<'front' | 'hash'>('front')
  const [shrink, setShrink] = useState(true)
  const [unit, setUnit] = useState<'steps' | 'feet'>(show.field.kind === 'floor' ? 'feet' : 'steps')
  const custom = draft.preset === 'custom'
  const hashMoves = !!show.field.hashes[0] && !!draft.hashes[0] && Math.abs(show.field.hashes[0].y - draft.hashes[0].y) > 0.01
  const changed = JSON.stringify(draft) !== JSON.stringify(show.field)
  const line = hashMoves ? from : 'front'
  const plain = useMemo(() => refield(show, draft, { from: line, shrink: false }), [show, draft, line])
  const out = useMemo(() => outsideLines(plain), [plain])
  const next = useMemo(() => (shrink && out.people.length ? refield(show, draft, { from: line, shrink: true }) : plain), [show, draft, line, shrink, out, plain])
  // The set with the widest reach says most about whether the drill still fits.
  const telling = useMemo(() => show.sets.reduce((best, s, i) => {
    const reach = (k: number): number => Math.max(0, ...Object.values(show.sets[k]!.positions).map((p) => Math.max(Math.abs(p.x) / 80, p.y / 84)))
    return s && reach(i) > reach(best) ? i : best
  }, 0), [show])

  const patch = (p: Partial<FieldSpec>): void => setDraft((d) => ({ ...d, ...p, preset: 'custom' }))
  const size = (label: string, value: number, change: (v: number) => void, min: number, max: number): ReactNode => (
    <Field label={label}>
      <NumberInput label={label} value={unit === 'feet' ? value * FEET : value} min={unit === 'feet' ? min * FEET : min} max={unit === 'feet' ? max * FEET : max} unit={unit === 'feet' ? 'ft' : 'steps'} step={unit === 'feet' ? 1 : 1} onChange={(v) => change(unit === 'feet' ? v / FEET : v)} />
    </Field>
  )
  const hashes = (y: number, depth = draft.depth): FieldSpec['hashes'] => [
    { name: 'front hash', short: 'FH', y },
    { name: 'back hash', short: 'BH', y: depth - y },
  ]
  const apply = (): void => {
    useStore.getState().apply('Change field', (s) => refield(s, draft, { from: line, shrink: shrink && out.people.length > 0 }))
    useStore.getState().toast(`The field is now ${draft.name}.`, 'good')
  }
  return (
    <div className="st-field">
      <div className="st-form">
        <Field label="Field" help={custom ? 'Any size you like, measured in steps of 22.5 inches or in feet.' : FIELD_HINTS[draft.preset as PresetId]}>
          <Select label="Field" value={draft.preset} options={[...FIELD_OPTIONS, { value: 'custom', label: 'My own size' }]} onChange={(id) => setDraft(id === 'custom' ? { ...draft, preset: 'custom', name: 'My field' } : FIELD_PRESETS[id])} />
        </Field>
        {custom && (
          <>
            <Field label="Name"><TextInput value={draft.name} maxLength={40} onCommit={(v) => patch({ name: v.trim() || 'My field' })} /></Field>
            <div className="line">
              <Segmented label="Kind of field" value={draft.kind} options={[{ value: 'football', label: 'Yard lines' }, { value: 'floor', label: 'Floor' }]} onChange={(kind) => patch(kind === 'floor' ? { kind, hashes: [], endZone: 0, numbers: false } : { kind, endZone: 16, numbers: true, hashes: hashes(draft.depth / 3) })} />
              <Segmented label="Measure in" value={unit} options={[{ value: 'steps', label: 'Steps' }, { value: 'feet', label: 'Feet' }]} onChange={setUnit} />
            </div>
            <div className="pair">
              {size(draft.kind === 'floor' ? 'Width' : 'Goal line to goal line', draft.width, (width) => patch({ width }), 16, 240)}
              {size('Front to back', draft.depth, (depth) => patch({ depth, ...(draft.hashes[0] ? { hashes: hashes(Math.min(draft.hashes[0].y, depth / 2), depth) } : {}) }), 16, 160)}
              {draft.kind === 'football' && size('End zone', draft.endZone, (endZone) => patch({ endZone }), 0, 48)}
              {draft.kind === 'football' && size('Front hash from the sideline', draft.hashes[0]?.y ?? draft.depth / 3, (y) => patch({ hashes: hashes(y) }), 4, draft.depth / 2)}
            </div>
          </>
        )}
        {changed && show.performers.length > 0 && (
          <div className="st-move">
            <h3>Where people go</h3>
            <p className="quiet-text">Everyone keeps their distance from the {draft.kind === 'floor' ? 'center line' : '50'}{hashMoves ? ' and from:' : ' and the front line.'}</p>
            {hashMoves && <Segmented label="People keep their distance from" value={from} onChange={setFrom} options={[{ value: 'front', label: 'Front sideline' }, { value: 'hash', label: 'Front hash' }]} />}
            {out.people.length > 0 ? (
              <>
                <p className="st-warn" role="status">{plural(out.people.length, 'person', 'people')} would stand outside the lines in {plural(out.sets, 'set')}.</p>
                <div className="line"><Switch label="Shrink the drill to fit" on={shrink} onChange={setShrink} /><span>Shrink the whole drill to fit. Intervals shrink with it.</span></div>
              </>
            ) : <p className="quiet-text" role="status">Everyone fits in every set.</p>}
          </div>
        )}
      </div>
      <div className="st-preview">
        <ShowPicture show={changed ? next : show} setIndex={telling} label={`Set ${show.sets[telling]!.name} on ${draft.name}`} />
        <div className="line">
          <span className="quiet-text grow">Set {show.sets[telling]!.name}, the widest in the show</span>
          <Button disabled={!changed} onClick={() => setDraft(show.field)}>Put back</Button>
          <Button look="primary" disabled={!changed} onClick={apply}>Change the field</Button>
        </div>
      </div>
    </div>
  )
}

// ───────────────────────── Uniform

const PARTS: [Exclude<keyof Uniform, 'hatStyle'>, string][] = [
  ['jacket', 'Jacket'], ['accent', 'Trim'], ['trousers', 'Trousers'], ['hat', 'Hat'], ['plume', 'Plume'], ['guard', 'Guard uniform'], ['silk', 'Flags'],
]

function UniformPage(): ReactNode {
  const uniform = useStore((s) => s.show.uniform)
  const set = (patch: Partial<Uniform>, key: string): void => useStore.getState().apply('Change uniform', (s) => ({ ...s, uniform: { ...s.uniform, ...patch } }), { merge: `uniform:${key}` })
  return (
    <div className="st-uniform">
      <div className="st-form">
        <Field label="Hat">
          <Segmented label="Hat" value={uniform.hatStyle} options={[{ value: 'shako', label: 'Shako' }, { value: 'aussie', label: 'Aussie' }, { value: 'cap', label: 'Cap' }, { value: 'none', label: 'No hat' }]} onChange={(hatStyle) => set({ hatStyle }, 'style')} />
        </Field>
        <div className="st-colors">
          {PARTS.map(([key, name]) => (
            <label key={key} data-off={uniform.hatStyle === 'none' && (key === 'hat' || key === 'plume')}>
              <ColorInput label={`${name} color`} value={uniform[key]} onChange={(v) => set({ [key]: v }, key)} />
              {name}
            </label>
          ))}
        </div>
        <p className="quiet-text">These are the colors in the stands view and in videos. Dots on the chart keep their section colors.</p>
      </div>
      <UniformFigure uniform={uniform} />
    </div>
  )
}

// ───────────────────────── Limits

function LimitsPage(): ReactNode {
  const limits = useStore((s) => s.show.limits)
  const own = useStore((s) => s.show.performers.reduce((n, p) => n + Number(p.minStepsToFive !== undefined), 0))
  const set = (patch: Partial<Limits>): void => useStore.getState().apply('Change limits', (s) => ({ ...s, limits: { ...s.limits, ...patch } }), { merge: 'limits' })
  return (
    <div className="st-form st-limits">
      <p className="quiet-text">Bigger steps than these are flagged on the chart and in the Check tab. Nothing stops you from writing them.</p>
      <div className="st-limit">
        <Field label="Biggest step forward"><NumberInput label="Biggest step forward, steps to 5" unit="to 5" value={limits.minStepsToFive} min={4} max={16} step={0.5} onChange={(v) => set({ minStepsToFive: v })} /></Field>
        <Stride steps={limits.minStepsToFive} />
      </div>
      <div className="st-limit">
        <Field label="Biggest step backing up"><NumberInput label="Biggest step backing up, steps to 5" unit="to 5" value={limits.minStepsToFiveBack} min={4} max={16} step={0.5} onChange={(v) => set({ minStepsToFiveBack: v })} /></Field>
        <Stride steps={limits.minStepsToFiveBack} />
      </div>
      <div className="st-limit">
        <Field label="Closest two people may pass"><NumberInput label="Closest two people may pass, in steps" unit="steps" value={limits.clearance} min={0.25} max={4} step={0.25} onChange={(v) => set({ clearance: v })} /></Field>
        <p className="quiet-text">{tidy(Math.round(limits.clearance * 22.5))} inches from the middle of one person to the middle of the other. Lines with big horns need more.</p>
      </div>
      <p className="quiet-text">{own ? `${plural(own, 'person has', 'people have')} their own step limit, set in the People tab.` : 'Someone who needs smaller steps can have their own limit in the People tab.'}</p>
    </div>
  )
}

/** Five yards of field with a mark for every step, so the number can be seen instead of worked out. */
function Stride({ steps }: { steps: number }): ReactNode {
  const w = 300
  const marks = Array.from({ length: Math.floor(steps + 1e-6) + 1 }, (_, i) => (i * w) / steps)
  return (
    <svg className="st-stride" viewBox={`-8 0 ${w + 16} 46`} role="img" aria-label={`${tidy(steps)} steps in five yards, ${tidy(Math.round(stepInches(steps) * 2) / 2)} inches each`}>
      <path className="yard" d={`M0 4V30M${w} 4V30`} />
      <path className="ground" d={`M0 24H${w}`} />
      {marks.map((x, i) => <ellipse key={i} cx={x} cy={i % 2 ? 20 : 27} rx="5" ry="2.4" />)}
      <text x={w / 2} y="43">{tidy(Math.round(stepInches(steps) * 2) / 2)} inches a step</text>
    </svg>
  )
}

// ───────────────────────── The app

const ROUNDINGS: [Rounding, string][] = [[1, 'Whole step'], [0.5, 'Half step'], [0.25, 'Quarter step'], [0.125, 'Eighth of a step'], [0.1, 'Tenth of a step'], [0.01, 'Hundredth of a step']]

function AppPage(): ReactNode {
  const { theme, rounding, size, set } = useSettings()
  const field = useStore((s) => s.show.field)
  const example = coordinateOf({ x: -18.63, y: 36.27 }, field, rounding)
  return (
    <div className="st-form">
      <p className="quiet-text">These follow you, not the show. Other people who open the show keep their own.</p>
      <Field label="Colors">
        <Segmented label="Colors" value={theme} options={[{ value: 'day', label: 'Day', icon: 'sun' }, { value: 'lot', label: 'Lot at night', icon: 'moon' }, { value: 'system', label: 'Same as the computer' }]} onChange={(v) => set({ theme: v })} />
      </Field>
      <Field label="Size of words and buttons">
        <Segmented label="Size of words and buttons" value={String(size)} options={[{ value: '1', label: 'Normal' }, { value: '1.15', label: 'Large' }, { value: '1.3', label: 'Larger' }, { value: '1.5', label: 'Largest' }]} onChange={(v) => set({ size: Number(v) as Settings['size'] })} />
      </Field>
      <Field label="Round coordinates to the nearest" help={`For example: ${describeX(example, field)}, ${describeY(example)}`}>
        <Select label="Round coordinates to the nearest" value={String(rounding)} options={ROUNDINGS.map(([v, label]) => ({ value: String(v), label }))} onChange={(v) => set({ rounding: Number(v) as Rounding })} />
      </Field>
      <p className="quiet-text">{APP_NAME} {window.desk.version}</p>
    </div>
  )
}
