import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { labelOf, takeRevision } from '@core/ops'
import {
  choicesFor, costInWords, describeSituation, makeRewriter, optionsFor, recommend, sideEffects, sparePeople, suggestTakers,
  type Choice, type Option, type RewritePlan, type SetPlan, type Situation, type Standing,
} from '@core/rewrite'
import type { Id, Performer, PerformerId, Show } from '@core/types'
import { describeProblem, listWords, plural, sectionNoun, stepsWords } from '@core/words'
import { PersonPicker, personText } from '@app/people/PersonPicker'
import { ShowPicture } from '@app/people/ShowPicture'
import { SymbolMark } from '@app/people/SymbolMark'
import { useSettings } from '@app/state/settings'
import { useStore } from '@app/state/store'
import { Button, Dialog, Field, IconButton, NumberInput, Segmented, Select } from '@app/ui/kit'
import { Icon } from '@app/ui/Icon'
import { changedSince, makeSheet } from '@share/words'
import { RewritePicture } from './rewrite/RewritePicture'
import { SetStrip } from './rewrite/SetStrip'
import './rewrite/rewrite.css'

type Mode = Situation['kind']
interface Props { onClose: () => void; performerIds?: PerformerId[]; mode?: Mode }

const MODES: { value: Mode; label: string }[] = [
  { value: 'leave', label: 'Left' },
  { value: 'join', label: 'Joined' },
  { value: 'switch', label: 'Switched' },
  { value: 'trade', label: 'Trading' },
]

/** The same words as the buttons in the People tab, for as long as nobody has been chosen. */
const TITLES: Record<Mode, string> = { leave: 'Someone left', join: 'Someone joined', switch: 'Switched instrument', trade: 'Trade spots' }

interface Form {
  leaving: PerformerId[]
  takers: Record<PerformerId, PerformerId>
  sectionId: Id
  count: number
  names: string
  beside: PerformerId | null
  mover: PerformerId | null
  into: Id
  a: PerformerId | null
  b: PerformerId | null
}

export function RewriteDialog({ onClose, performerIds = [], mode: first = 'leave' }: Props): ReactNode {
  // The guide works on the show as it was when opened; nothing else can edit it while the dialog is up.
  const [show] = useState(() => useStore.getState().show)
  const [mode, setMode] = useState<Mode>(first)
  const [form, setForm] = useState<Form>(() => firstForm(show, performerIds, first))
  const [chosen, setChosen] = useState<Option | null>(null)
  const [overrides, setOverrides] = useState<Record<Id, Choice>>({})
  const [setIndex, setSetIndex] = useState(() => useStore.getState().setIndex)
  const [view, setView] = useState<'before' | 'after'>('after')
  const [zoom, setZoom] = useState<'changes' | 'field'>('changes')
  const [done, setDone] = useState<{ revisionId: Id; title: string; was: string } | null>(null)
  const here = setIndex

  const patch = (p: Partial<Form>): void => {
    setForm((f) => ({ ...f, ...p }))
    setOverrides({})
  }
  const situation = useMemo(() => situationOf(show, mode, form, here), [show, mode, form, mode === 'trade' ? here : 0])
  const { plans, rewriter } = usePlans(show, situation)
  const options = situation ? optionsFor(situation) : []
  const ready = options.length > 0 && options.every((o) => plans[o])
  const advice = useMemo(() => (situation && ready ? recommend(show, situation, options.map((o) => plans[o]!)) : null), [show, situation, plans, ready])
  const option = chosen && options.includes(chosen) ? chosen : (advice?.option ?? options[0] ?? null)
  const own = Object.keys(overrides).length > 0
  const plan = useMemo(() => {
    if (!option || !rewriter) return null
    return own ? rewriter.plan(option, overrides) : (plans[option] ?? null)
  }, [option, overrides, own, rewriter, plans])
  const mine = useMemo(() => new Set(Object.keys(overrides)), [overrides])

  const apply = (): void => {
    if (!plan || !situation) return
    const title = sentence(describeSituation(show, situation))
    const was = `Before ${describeSituation(show, situation, 'past')}`
    let revisionId = ''
    // The plan shown is the plan applied: sets it leaves alone stay exactly as they are.
    useStore.getState().apply(title, (now) => {
      const marked = takeRevision(now, was)
      revisionId = marked.revisions.at(-1)!.id
      return { ...plan.show, revisions: marked.revisions }
    }, { exact: true })
    useStore.getState().select(plan.people)
    setDone({ revisionId, title, was })
  }

  // Start on the answer when we know who, and on the question when we don't. The close button is nobody's first choice.
  const focused = useRef(false)
  useEffect(() => {
    if (focused.current || (situation && !option)) return
    focused.current = true
    document.querySelector<HTMLElement>(situation ? '.rw-options [aria-checked="true"]' : '.rw-what .person-picker input')?.focus()
  }, [situation, option])

  useEffect(() => () => void (focused.current = false), [])

  if (done) return <Applied {...done} onClose={onClose} />

  return (
    <Dialog
      title={situation ? sentence(describeSituation(show, situation)) : TITLES[mode]}
      onClose={onClose}
      width="min(96vw, 1360px)"
      foot={
        <>
          <span className="left quiet-text" role="status">{plan && situation ? summary(plan, situation) : 'Nothing changes until you apply it.'}</span>
          <Button onClick={onClose}>Cancel</Button>
          <Button look="primary" disabled={!plan} onClick={apply}>Apply to the show</Button>
        </>
      }
    >
      <div className="rw">
        <div className="rw-side">
          <section className="rw-what">
            <Segmented<Mode> label="What happened" value={mode} options={MODES} onChange={(m) => {
              setMode(m)
              setChosen(null)
              setOverrides({})
              setForm((f) => firstForm(show, performerIds.length ? performerIds : peopleIn(f, mode), m))
            }} />
            <What show={show} mode={mode} form={form} patch={patch} setIndex={here} />
          </section>
          {situation && option && (
            <section className="rw-options" role="radiogroup" aria-label="What to do">
              {options.map((o) => (
                <OptionCard
                  key={o}
                  show={show}
                  situation={situation}
                  option={o}
                  plan={o === option && plan ? plan : plans[o]}
                  on={o === option}
                  advice={advice?.option === o ? advice.reason : undefined}
                  onPick={() => {
                    setChosen(o)
                    setOverrides({})
                  }}
                  move={(by) => {
                    const next = options[(options.indexOf(o) + by + options.length) % options.length]!
                    setChosen(next)
                    setOverrides({})
                    return next
                  }}
                >
                  {o === 'fill' && situation.kind === 'leave' && <Takers show={show} situation={situation} onChange={(takers) => patch({ takers })} />}
                  {o === 'beside' && situation.kind === 'join' && (
                    <PersonPicker show={show} label="Stand beside" value={situation.beside} people={show.performers.filter((p) => !p.vacant)} onPick={(beside) => patch({ beside })} />
                  )}
                </OptionCard>
              ))}
            </section>
          )}
        </div>
        {plan && situation && option ? (
          <div className="rw-main">
            <header className="rw-head">
              <IconButton icon="left" label="Previous set" disabled={here === 0} onClick={() => setSetIndex(here - 1)} />
              <h3>Set {show.sets[here]!.name}</h3>
              <IconButton icon="right" label="Next set" disabled={here === show.sets.length - 1} onClick={() => setSetIndex(here + 1)} />
              <NextTouched plan={plan} at={here} onGo={setSetIndex} />
              <span className="grow" />
              <Segmented label="Picture" value={view} onChange={setView} options={[{ value: 'before', label: 'Before' }, { value: 'after', label: 'After' }]} />
              <Segmented label="Zoom" value={zoom} onChange={setZoom} options={[{ value: 'changes', label: 'Changes' }, { value: 'field', label: 'Whole field' }]} />
            </header>
            <RewritePicture before={show} after={plan.show} set={plan.sets[here]!} view={view} zoom={zoom} />
            <div className="rw-below">
              <SetWords show={show} plan={plan} set={plan.sets[here]!} situation={situation} />
              <div className="rw-own">
                <span className="quiet-text" id="rw-own-label">In this set</span>
                <Segmented<Choice>
                  label="In this set"
                  value={plan.sets[here]!.choice}
                  options={choicesFor(situation, option).map((c) => ({ value: c, label: choiceName(show, situation, c) }))}
                  onChange={(c) => {
                    const id = show.sets[here]!.id
                    const usual = plans[option]?.sets[here]!.choice
                    setOverrides((o) => {
                      const { [id]: _, ...rest } = o
                      return c === usual ? rest : { ...rest, [id]: c }
                    })
                  }}
                />
                {own && <Button look="quiet" onClick={() => setOverrides({})}>Same in every set</Button>}
              </div>
            </div>
            <SetStrip show={show} plan={plan} at={here} onGo={setSetIndex} changed={mine} />
          </div>
        ) : (
          <div className="rw-main rw-wait">
            {situation ? <p>Trying each way through {plural(show.sets.length, 'set')}…</p> : (
              <>
                <Prompt mode={mode} />
                {mode !== 'join' && show.performers.length > 0 && <ShowPicture show={show} setIndex={here} labels label={`Chart of set ${show.sets[here]!.name}`} onPick={(id) => patch(picked(show, mode, form, id))} />}
              </>
            )}
          </div>
        )}
      </div>
    </Dialog>
  )
}

// ───────────────────────── State

const sentence = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

function firstForm(show: Show, ids: PerformerId[], mode: Mode): Form {
  const people = ids.map((id) => show.performers.find((p) => p.id === id)).filter((p): p is Performer => !!p && !p.vacant)
  const one = people[0]
  const elsewhere = show.sections.find((s) => s.id !== one?.sectionId)
  const leaving = mode === 'leave' ? people.map((p) => p.id) : []
  return {
    leaving,
    takers: suggestTakers(show, leaving),
    sectionId: one?.sectionId ?? show.sections[0]?.id ?? '',
    count: 1,
    names: '',
    beside: mode === 'join' && one ? one.id : null,
    mover: one?.id ?? null,
    into: elsewhere?.id ?? '',
    a: one?.id ?? null,
    b: people[1]?.id ?? null,
  }
}

/** Someone was clicked in the picture before the question was fully answered. */
function picked(show: Show, mode: Mode, f: Form, id: PerformerId): Partial<Form> {
  if (mode === 'leave') return { leaving: [id], takers: suggestTakers(show, [id]) }
  if (mode === 'trade') return f.a && f.a !== id ? { b: id } : { a: id }
  const from = show.performers.find((p) => p.id === id)?.sectionId
  return { mover: id, into: f.into === from ? (show.sections.find((s) => s.id !== from)?.id ?? '') : f.into }
}

/** Who the question is about so far, so changing the kind of change doesn't mean picking them again. */
const peopleIn = (f: Form, mode: Mode): PerformerId[] =>
  (mode === 'leave' ? f.leaving : mode === 'join' ? [f.beside] : mode === 'switch' ? [f.mover] : [f.a, f.b]).filter((id) => id !== null)

const openSpots = (show: Show, sectionId: Id): Performer[] => show.performers.filter((p) => p.vacant && p.sectionId === sectionId)

function situationOf(show: Show, mode: Mode, f: Form, setIndex: number): Situation | null {
  switch (mode) {
    case 'leave':
      return f.leaving.length ? { kind: 'leave', ids: f.leaving, takers: f.takers } : null
    case 'join': {
      if (!f.sectionId) return null
      const typed = f.names.split('\n').map((s) => s.trim())
      const names = Array.from({ length: Math.max(1, f.count) }, (_, i) => typed[i] ?? '')
      const mates = show.performers.filter((p) => p.sectionId === f.sectionId && !p.vacant)
      return { kind: 'join', sectionId: f.sectionId, names, spots: openSpots(show, f.sectionId).slice(0, names.length).map((p) => p.id), beside: f.beside ?? mates[Math.floor((mates.length - 1) / 2)]?.id ?? null }
    }
    case 'switch':
      return f.mover && f.into && show.performers.find((p) => p.id === f.mover)?.sectionId !== f.into
        ? { kind: 'switch', id: f.mover, sectionId: f.into, spot: openSpots(show, f.into)[0]?.id ?? null }
        : null
    case 'trade':
      return f.a && f.b && f.a !== f.b ? { kind: 'trade', a: f.a, b: f.b, from: setIndex } : null
  }
}

/** Works the options out one at a time, letting the window breathe between them. */
function usePlans(show: Show, situation: Situation | null): { plans: Partial<Record<Option, RewritePlan>>; rewriter: ReturnType<typeof makeRewriter> | null } {
  const rewriter = useMemo(() => (situation ? makeRewriter(show, situation) : null), [show, situation])
  const [made, setMade] = useState<{ of: typeof rewriter; plans: Partial<Record<Option, RewritePlan>> }>({ of: null, plans: {} })
  useEffect(() => {
    if (!rewriter) return
    let timer = 0
    const plans: Partial<Record<Option, RewritePlan>> = {}
    const queue = rewriter.options.slice()
    const next = (): void => {
      const option = queue.shift()
      if (!option) return
      plans[option] = rewriter.plan(option)
      setMade({ of: rewriter, plans: { ...plans } })
      timer = window.setTimeout(next, 0)
    }
    timer = window.setTimeout(next, 0)
    return () => window.clearTimeout(timer)
  }, [rewriter])
  return { plans: made.of === rewriter ? made.plans : {}, rewriter }
}

// ───────────────────────── Words

const tag = (show: Show, id: PerformerId | null | undefined): string => {
  const p = show.performers.find((q) => q.id === id)
  return p ? labelOf(show, p) : 'someone'
}

function optionName(show: Show, s: Situation, option: Option): { title: string; how: string } {
  const into = s.kind === 'join' || s.kind === 'switch' ? sectionNoun(show.sections.find((x) => x.id === s.sectionId)?.name ?? 'section', 2) : ''
  const many = s.kind === 'leave' && s.ids.length > 1
  switch (option) {
    case 'fill': {
      const takers = s.kind === 'leave' ? Object.values(s.takers) : []
      return { title: takers.length === 1 && !many ? `${tag(show, takers[0])} takes the spot` : 'Others take the spots', how: many ? 'People who are easy to spare step in for the whole show.' : 'One person steps in for the whole show. Everyone else stays put.' }
    }
    case 'close':
      return s.kind === 'switch'
        ? { title: `Stand with the ${into}`, how: 'They fall in at the end of a line, and their old line closes up.' }
        : { title: 'Close up', how: 'Lines slide in, rings and curves even out, files move up one.' }
    case 'hole':
      return s.kind === 'switch'
        ? { title: `Stand with the ${into}, leave the hole`, how: 'They fall in at the end of a line, and their old spot stays empty.' }
        : { title: many ? 'Leave the holes' : 'Leave the hole', how: `Nobody moves. The ${many ? 'spots stay' : 'spot stays'} in the drill for someone new.` }
    case 'spot': {
      const spots = s.kind === 'join' ? s.spots : s.kind === 'switch' && s.spot ? [s.spot] : []
      return { title: `Take the open ${spots.length > 1 ? 'spots' : 'spot'} ${listWords(spots.slice(0, 4).map((id) => tag(show, id)))}`, how: `They learn dots that are already written. ${s.kind === 'switch' ? 'Their old line closes up.' : 'Nobody else moves.'}` }
    }
    case 'end':
      return { title: `Fall in at the end of the line`, how: 'Lines get one longer. Blocks take them at the back.' }
    case 'beside':
      return { title: `Stand beside ${tag(show, s.kind === 'join' ? s.beside : null)}`, how: 'The line opens up to make room.' }
    case 'stay':
      return { title: 'Keep the same dots', how: 'Only the instrument and label change.' }
    case 'all':
      return { title: 'For the whole show', how: 'They swap every dot, first set to last.' }
    case 'onward':
      return { title: `From set ${show.sets[s.kind === 'trade' ? s.from : 0]!.name} on`, how: 'Earlier sets stay as they are.' }
    case 'here':
      return { title: `Only in set ${show.sets[s.kind === 'trade' ? s.from : 0]!.name}`, how: 'They trade, then go back to their own dots.' }
  }
}

function choiceName(show: Show, s: Situation, c: Choice): string {
  switch (c) {
    case 'fill': {
      const takers = s.kind === 'leave' ? Object.values(s.takers) : []
      return takers.length === 1 ? `${tag(show, takers[0])} steps in` : 'Others step in'
    }
    case 'close':
      return s.kind === 'switch' ? 'Move, close up' : 'Close up'
    case 'hole':
      return s.kind === 'switch' ? 'Move, leave hole' : 'Leave the hole'
    case 'spot':
      return 'Open spot'
    case 'end':
      return 'End of the line'
    case 'beside':
      return `Beside ${tag(show, s.kind === 'join' ? s.beside : null)}`
    case 'stay':
      return 'Same dots'
    case 'trade':
      return 'Trade'
    case 'keep':
      return 'Own dots'
  }
}

function summary(plan: RewritePlan, s: Situation): string {
  const cards = plan.people.length
  const others = s.kind === 'join' ? cards - s.names.length : 0
  const who =
    s.kind === 'join' ? `The new ${s.names.length === 1 ? 'person needs a card' : 'people need cards'}${others > 0 ? `, and so ${others === 1 ? 'does one other' : `do ${others} others`}` : ''}`
    : cards ? plural(cards, 'person needs a new card', 'people need new cards')
    : 'Nobody needs a new card'
  return `${who}. A version is saved first, so you can always go back.`
}

// ───────────────────────── Left: what happened

function What({ show, mode, form, patch, setIndex }: { show: Show; mode: Mode; form: Form; patch: (p: Partial<Form>) => void; setIndex: number }): ReactNode {
  const present = useMemo(() => show.performers.filter((p) => !p.vacant), [show])
  const sections = useMemo(() => show.sections.map((s) => ({ value: s.id, label: s.name })), [show.sections])
  if (mode === 'leave') return <Leavers show={show} present={present} leaving={form.leaving} onChange={(leaving) => patch({ leaving, takers: suggestTakers(show, leaving) })} />
  if (mode === 'join') {
    const open = openSpots(show, form.sectionId).length
    return (
      <>
        <div className="rw-row">
          <Field label="Section"><Select label="Section" value={form.sectionId} options={sections} onChange={(sectionId) => patch({ sectionId, beside: null })} /></Field>
          <Field label="How many"><NumberInput label="How many people joined" value={form.count} min={1} max={40} onChange={(count) => patch({ count })} /></Field>
        </div>
        <Field label={form.count > 1 ? 'Names, one per line' : 'Name'} help={open ? `${plural(open, 'open spot')} in this section` : undefined}>
          {form.count > 1 ? (
            <textarea className="input" rows={Math.min(5, form.count)} value={form.names} placeholder="Leave empty if you don’t know yet" onChange={(e) => patch({ names: e.target.value })} />
          ) : (
            <input className="input" value={form.names} placeholder="Leave empty if you don’t know yet" onChange={(e) => patch({ names: e.target.value })} />
          )}
        </Field>
      </>
    )
  }
  if (mode === 'switch')
    return (
      <>
        <Field label="Who"><PersonPicker show={show} label="Who switched instrument" people={present} value={form.mover} onPick={(mover) => patch({ mover })} /></Field>
        <Field label="Now plays"><Select label="New section" value={form.into} options={sections.filter((s) => s.value !== show.performers.find((p) => p.id === form.mover)?.sectionId)} onChange={(into) => patch({ into })} /></Field>
      </>
    )
  return (
    <>
      <div className="rw-row">
        <Field label="One person"><PersonPicker show={show} label="First person" people={present} value={form.a} onPick={(a) => patch({ a })} /></Field>
        <Field label="The other"><PersonPicker show={show} label="Second person" people={present} value={form.b} onPick={(b) => patch({ b })} /></Field>
      </div>
      <p className="quiet-text">Counting from set {show.sets[setIndex]!.name}, the set in the picture.</p>
    </>
  )
}

function Leavers({ show, present, leaving, onChange }: { show: Show; present: Performer[]; leaving: PerformerId[]; onChange: (ids: PerformerId[]) => void }): ReactNode {
  const [bulk, setBulk] = useState(false)
  const [sectionId, setSectionId] = useState(() => show.performers.find((p) => p.id === leaving[0])?.sectionId ?? show.sections[0]?.id ?? '')
  const inSection = present.filter((p) => p.sectionId === sectionId).length
  const [count, setCount] = useState(2)
  const by = new Map(show.performers.map((p) => [p.id, p]))
  const sectionOf = new Map(show.sections.map((s) => [s.id, s]))
  return (
    <>
      {leaving.length > 0 && (
        <ul className="rw-chips" aria-label="People leaving">
          {leaving.map((id) => {
            const p = by.get(id)!
            const s = sectionOf.get(p.sectionId)
            return (
              <li key={id}>
                <SymbolMark symbol={s?.symbol ?? 'circle'} color={s?.color ?? '#555555'} size={14} />
                <span className="truncate">{personText(show, p)}</span>
                <button type="button" aria-label={`${labelOf(show, p)} is staying`} onClick={() => onChange(leaving.filter((x) => x !== id))}><Icon name="close" size={12} /></button>
              </li>
            )
          })}
        </ul>
      )}
      <PersonPicker show={show} label={leaving.length ? 'Someone else who left' : 'Who left'} placeholder={leaving.length ? 'Someone else left too' : 'Who left? Type a name or label'} people={present.filter((p) => !leaving.includes(p.id))} value={null} keepEmpty onPick={(id) => onChange([...leaving, id])} />
      {bulk ? (
        <div className="rw-bulk">
          <NumberInput label="How many leave" value={count} min={1} max={Math.max(1, inSection)} onChange={setCount} />
          <Select label="Section that shrinks" value={sectionId} options={show.sections.map((s) => ({ value: s.id, label: s.name }))} onChange={setSectionId} />
          <Button disabled={!inSection} onClick={() => {
            const spare = new Set(sparePeople(show, sectionId).slice(0, count).map((s) => s.id))
            onChange(show.performers.filter((p) => spare.has(p.id)).map((p) => p.id))
            setBulk(false)
          }}>Pick from the ends</Button>
        </div>
      ) : (
        <button type="button" className="rw-link" onClick={() => setBulk(true)}>A section got smaller, but I don’t know who yet</button>
      )}
    </>
  )
}

function Prompt({ mode }: { mode: Mode }): ReactNode {
  return (
    <p>
      {mode === 'leave' ? 'Click the person who left, or type their name. You will see what each fix does to every set before anything changes.'
        : mode === 'join' ? 'Add a section first, then new people can join it.'
        : mode === 'switch' ? 'Click the person who switched, then say what they play now.'
        : 'Click the two people who trade spots.'}
    </p>
  )
}

// ───────────────────────── Left: the options

function OptionCard({ show, situation, option, plan, on, advice, onPick, move, children }: { show: Show; situation: Situation; option: Option; plan?: RewritePlan; on: boolean; advice?: string; onPick: () => void; move: (by: 1 | -1) => Option; children?: ReactNode }): ReactNode {
  const { title, how } = optionName(show, situation, option)
  const effects = plan ? sideEffects(plan) : []
  return (
    <div className="rw-option" data-on={on}>
      <button
        type="button"
        role="radio"
        aria-checked={on}
        tabIndex={on ? 0 : -1}
        data-option={option}
        onClick={onPick}
        onKeyDown={(e) => {
          const by = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0
          if (!by) return
          e.preventDefault()
          const next = move(by)
          ;(e.currentTarget.closest('.rw-options')!.querySelector(`[data-option="${next}"]`) as HTMLElement).focus()
        }}
      >
        <span className="rw-title">{title}{advice && <span className="rw-best"><Icon name="check" size={12} />Suggested</span>}</span>
        <span className="rw-cost">{plan ? costInWords(plan, situation) : 'Working it out…'}</span>
        <span className="rw-how">{advice ?? how}</span>
        {effects.length > 0 && (
          <span className="rw-effects">{effects.map((e) => <span key={e.text} data-tone={e.tone}>{e.text}</span>)}</span>
        )}
      </button>
      {on && children && <div className="rw-extra">{children}</div>}
    </div>
  )
}

function Takers({ show, situation, onChange }: { show: Show; situation: Extract<Situation, { kind: 'leave' }>; onChange: (takers: Record<PerformerId, PerformerId>) => void }): ReactNode {
  const standing = useMemo(() => {
    const out = new Map<PerformerId, Standing>()
    const gone = new Set(situation.ids)
    for (const id of new Set(situation.ids.map((x) => show.performers.find((p) => p.id === x)!.sectionId))) for (const s of sparePeople(show, id, gone)) out.set(s.id, s)
    return out
  }, [show, situation.ids])
  const people = useMemo(() => {
    const first = [...standing.keys()].map((id) => show.performers.find((p) => p.id === id)!)
    const rest = show.performers.filter((p) => !p.vacant && !situation.ids.includes(p.id) && !standing.has(p.id))
    return [...first, ...rest]
  }, [show, standing, situation.ids])
  const note = (id: PerformerId): string | undefined => {
    const s = standing.get(id)
    if (!s) return undefined
    return s.alone > s.edge ? `alone in ${plural(s.alone, 'set')}` : s.edge ? `at an end in ${plural(s.edge, 'set')}` : 'never at an end'
  }
  return (
    <div className="rw-takers">
      {situation.ids.map((id) => (
        <div key={id} className="rw-taker">
          {situation.ids.length > 1 && <span>{tag(show, id)}</span>}
          <PersonPicker show={show} label={`Who takes ${tag(show, id)}’s spot`} placeholder="Choose who steps in" people={people.filter((p) => situation.takers[id] === p.id || !Object.values(situation.takers).includes(p.id))} noteOf={note} value={situation.takers[id] ?? null} onPick={(taker) => onChange({ ...situation.takers, [id]: taker })} />
        </div>
      ))}
    </div>
  )
}

// ───────────────────────── Right: one set

function NextTouched({ plan, at, onGo }: { plan: RewritePlan; at: number; onGo: (i: number) => void }): ReactNode {
  const needs = (s: SetPlan): boolean => s.introduced.length > 0 || s.gaps.length > 0
  const worry = plan.sets.some(needs)
  const test = worry ? needs : (s: SetPlan): boolean => s.changed > 0
  const next = [...plan.sets.slice(at + 1), ...plan.sets.slice(0, at)].find(test)
  if (!next) return null
  return <Button look="quiet" onClick={() => onGo(next.index)}>{worry ? 'Next set to check' : 'Next change'}</Button>
}

function SetWords({ show, plan, set, situation }: { show: Show; plan: RewritePlan; set: SetPlan; situation: Situation }): ReactNode {
  const walkers = set.moves.filter((m) => m.from && m.to)
  const names = walkers.slice(0, 4).map((m) => tag(show, m.id))
  const who = walkers.length > 5 ? `${names.join(', ')} and ${walkers.length - 4} others` : listWords(walkers.map((m) => tag(show, m.id)))
  const line = walkers.length
    ? walkers.length === 1
      ? `${who} moves ${stepsWords(Math.round(set.largestShift * 4) / 4)}.`
      : `${who} move, ${stepsWords(Math.round(set.largestShift * 4) / 4)} at most.`
    : situation.kind === 'join' ? 'Nobody else moves here.' : 'Nobody moves here.'
  return (
    <div className="rw-words selectable">
      <p>{line}{set.gaps.length > 0 && <> <strong>The gap shows.</strong></>}</p>
      {set.introduced.slice(0, 2).map((p) => <p key={p.key} className="rw-problem"><Icon name="flag" size={14} />{describeProblem(plan.show, p)}</p>)}
      {set.introduced.length > 2 && <p className="quiet-text">and {plural(set.introduced.length - 2, 'more new problem')}</p>}
      {set.solved.length > 0 && <p className="quiet-text">{plural(set.solved.length, 'problem')} in this set {set.solved.length === 1 ? 'goes' : 'go'} away.</p>}
    </div>
  )
}

// ───────────────────────── Afterwards

function Applied({ revisionId, title, was, onClose }: { revisionId: Id; title: string; was: string; onClose: () => void }): ReactNode {
  const [show] = useState(() => useStore.getState().show)
  const rounding = useSettings((s) => s.rounding)
  const setUi = useStore((s) => s.setUi)
  // The same list the changed cards are printed from, one button further on.
  const changes = useMemo(() => changedSince(makeSheet(show, rounding), show.revisions.find((r) => r.id === revisionId)!), [show, rounding, revisionId])
  const people = show.performers.filter((p) => changes.people.has(p.id))
  const sections = new Map(show.sections.map((s) => [s.id, s]))
  const open = (kind: string): void => setUi({ dialog: { kind, props: { changedSince: revisionId } } })
  return (
    <Dialog
      title={title}
      onClose={onClose}
      width={560}
      foot={
        <>
          <span className="left"><Button look="quiet" icon="undo" onClick={() => {
            useStore.getState().undo()
            onClose()
          }}>Undo the rewrite</Button></span>
          <Button look={people.length ? 'plain' : 'primary'} onClick={onClose}>Done</Button>
          {people.length > 0 && <Button look="primary" icon="print" onClick={() => open('export')}>Print only the changed cards</Button>}
        </>
      }
    >
      <div className="rw-done">
        {people.length ? (
          <>
            <p>{people.length === 1 ? 'The drill is fixed. One person needs a new card' : `The drill is fixed. ${people.length} people need new cards`}; everyone else can keep the one they have.</p>
            <ul className="rw-cards">
              {people.map((p) => {
                const s = sections.get(p.sectionId)
                const sets = changes.sets.get(p.id)?.size
                return (
                  <li key={p.id}>
                    <SymbolMark symbol={s?.symbol ?? 'circle'} color={s?.color ?? '#555555'} />
                    <strong>{labelOf(show, p)}</strong>
                    <span className="truncate">{p.name ?? s?.name}</span>
                    <span className="quiet-text">{sets ? `Changed in ${plural(sets, 'set')}` : 'New label, same dots'}</span>
                  </li>
                )
              })}
            </ul>
          </>
        ) : (
          <p>The drill is fixed and nobody needs a new card.</p>
        )}
        <p className="quiet-text">The show as it was is kept under Versions as “{was}”.</p>
      </div>
    </Dialog>
  )
}
