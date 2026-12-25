import { useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import type { Problem, ProblemKind } from '@core/checks'
import { repairsFor, whatToTry, type Fix } from '@core/fixes'
import { compileShow } from '@core/motion'
import { COACH_KINDS, coachNotes, quietKind, type CoachKind, type CoachNote } from '@core/spacing'
import type { Limits, Show } from '@core/types'
import { describeProblem, describeProblems, plural, setsWords, stepInches, tidy } from '@core/words'
import { useStore } from '@app/state/store'
import { Button, Field, NumberInput, Segmented, Switch } from '@app/ui/kit'
import { Icon } from '@app/ui/Icon'
import { undoThis } from '@app/state/undo'
import { focusOn, goToProblem, useProblems } from './actions'
import { Block } from './parts'

/** Problems listed one by one before a kind folds into a single line. */
const FEW = 3
const KIND_ORDER: ProblemKind[] = ['tooFast', 'sameSpot', 'collision', 'bigStep', 'offField', 'prop']

export function CheckPanel(): ReactNode {
  const { show, problems } = useProblems()
  const index = useStore((s) => s.setIndex)
  const [scope, setScope] = useState<'show' | 'set'>('show')
  const [serious, setSerious] = useState(false)
  const [active, setActive] = useState<string | null>(null)

  const inScope = scope === 'set' ? problems.filter((p) => p.setIndex === index) : problems
  const shown = serious ? inScope.filter((p) => p.level === 'stop') : inScope
  const hidden = inScope.length - shown.length
  const groups = useMemo(() => bySet(shown), [shown.length, show, scope, serious, index])
  const notes = useMemo(() => coachNotes(show), [show])
  const worthALook = notes.filter((n) => scope === 'show' || n.setIndex === index)
  const most = groups.length > 1 ? groups.reduce((a, b) => (sizeOf(b) > sizeOf(a) ? b : a)) : null

  return (
    <>
      <div className="section sp-filter">
        <Segmented label="Which sets" value={scope} onChange={setScope} options={[{ value: 'show', label: 'Whole show' }, { value: 'set', label: `Set ${show.sets[index]?.name ?? ''}` }]} />
        <Field label="Only what cannot be marched" row><Switch label="Only what cannot be marched" on={serious} onChange={setSerious} /></Field>
      </div>

      {most && (
        <div className="section">
          <p className="quiet-text">In show order. The most to fix is in <button type="button" className="sp-link" onClick={() => jumpTo(show.sets[most.index]!.id)}>set {show.sets[most.index]!.name}</button>.</p>
        </div>
      )}
      {groups.map((g) => <SetProblems key={show.sets[g.index]!.id} show={show} group={g} most={g === most} active={active} onPick={setActive} />)}
      {!groups.length && (
        <div className="section sp-clear">
          {show.performers.length > 0 && <Icon name="check" size={20} />}
          <div>
            <h3>{!show.performers.length ? 'Nothing to check yet' : serious && hidden ? 'Nothing here is impossible' : scope === 'set' ? 'This set can be marched' : 'Everything can be marched'}</h3>
            <p className="quiet-text">{!show.performers.length ? 'Big steps, collisions and people off the field show up here as you write.' : serious && hidden ? `${plural(hidden, 'smaller thing')} to look at when you turn the filter off.` : 'No big steps, no collisions, nobody off the field.'}</p>
          </div>
        </div>
      )}

      <Coaching show={show} notes={worthALook} />
      <LimitsBlock show={show} />
    </>
  )
}

// ───────────────────────── Problems, set by set

interface Group { index: number; clusters: Problem[][] }

const sizeOf = (g: Group): number => g.clusters.flat().length

const listId = (setId: string): string => `check-${setId}`
function jumpTo(setId: string): void {
  const list = document.getElementById(listId(setId))
  list?.closest('.section')?.scrollIntoView({ block: 'start' })
  list?.querySelector('button')?.focus({ preventScroll: true })
}

/** In show order, the way a rehearsal runs; inside a set, what cannot be marched comes first. */
function bySet(problems: Problem[]): Group[] {
  const sets = new Map<number, Problem[]>()
  for (const p of problems) sets.set(p.setIndex, [...(sets.get(p.setIndex) ?? []), p])
  return [...sets]
    .map(([index, list]): Group => {
      const kinds = KIND_ORDER.map((k) => list.filter((p) => p.kind === k).sort((a, b) => a.value - b.value)).filter((l) => l.length)
      return { index, clusters: kinds.flatMap((l) => (l.length > FEW ? [l] : l.map((p) => [p]))) }
    })
    .sort((a, b) => a.index - b.index)
}

function SetProblems({ show, group, most, active, onPick }: { show: Show; group: Group; most: boolean; active: string | null; onPick: (key: string | null) => void }): ReactNode {
  const set = show.sets[group.index]!
  return (
    <Block title={`Set ${set.name}`} aside={`${plural(sizeOf(group), 'problem')}${most ? ', the most' : ''}`}>
      <ul className="sp-list" id={listId(set.id)}>
        {group.clusters.map((list) => list.length === 1
          ? <ProblemRow key={list[0]!.key} show={show} problem={list[0]!} active={active} onPick={onPick} />
          : <ProblemCluster key={list[0]!.kind} show={show} list={list} active={active} onPick={onPick} />)}
      </ul>
    </Block>
  )
}

function ProblemCluster({ show, list, active, onPick }: { show: Show; list: Problem[]; active: string | null; onPick: (key: string | null) => void }): ReactNode {
  const [open, setOpen] = useState(false)
  const worst = list[0]!
  // Not named after a person: once a repair has cleared the worst pair, what is left should stay open.
  const key = `all:${show.sets[worst.setIndex]!.id}:${worst.kind}`
  return (
    <li>
      <div className="sp-problem" data-level={list.some((p) => p.level === 'stop') ? 'stop' : 'look'} data-active={active === key}>
        <button type="button" className="sp-problem-text" aria-pressed={active === key} onClick={() => {
          onPick(key)
          focusOn([...new Set(list.flatMap((p) => p.performerIds))], Math.max(worst.count, compileShow(show).spans[worst.setIndex]!.start + 0.05))
        }}>{describeProblems(show, list)}</button>
        <button type="button" className="sp-more" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide' : `Show ${list.length}`}</button>
      </div>
      {active === key && <Fixes show={show} list={list} />}
      {open && <ul className="sp-list sp-nested">{list.map((p) => <ProblemRow key={p.key} show={show} problem={p} active={active} onPick={onPick} />)}</ul>}
    </li>
  )
}

function ProblemRow({ show, problem, active, onPick }: { show: Show; problem: Problem; active: string | null; onPick: (key: string | null) => void }): ReactNode {
  const on = active === problem.key
  return (
    <li>
      <div className="sp-problem" data-level={problem.level} data-active={on}>
        <button type="button" className="sp-problem-text" aria-pressed={on} onClick={() => {
          onPick(problem.key)
          goToProblem(show, problem)
        }}>{describeProblem(show, problem)}</button>
      </div>
      {on && <Fixes show={show} list={[problem]} />}
    </li>
  )
}

/** Repairs that were tried and do help. Looking for them goes on in the gaps between other work, so the window never waits. */
function useRepairs(show: Show, list: Problem[]): { fixes: Fix[]; busy: boolean } {
  const [state, setState] = useState<{ fixes: Fix[]; busy: boolean }>({ fixes: [], busy: true })
  const which = list.map((p) => p.key).join()
  useEffect(() => {
    const tries = repairsFor(show, list)
    let fixes: Fix[] = []
    let timer = 0
    const next = (): void => {
      const until = performance.now() + 12
      let r = tries.next()
      while (!r.done && !r.value && performance.now() < until) r = tries.next()
      if (r.value) fixes = [...fixes, r.value]
      setState({ fixes, busy: !r.done })
      if (!r.done) timer = window.setTimeout(next, 0)
    }
    setState({ fixes, busy: true })
    timer = window.setTimeout(next, 0)
    return () => window.clearTimeout(timer)
  }, [show, which])
  return state
}

function Fixes({ show, list }: { show: Show; list: Problem[] }): ReactNode {
  const { fixes, busy } = useRepairs(show, list)
  const advice = busy ? null : whatToTry(list[0]!.kind, fixes)
  const id = useId()
  const use = (f: Fix): void => {
    const s = useStore.getState()
    // The offer was worked out on the show as it was a moment ago; never lay it over newer work.
    if (s.show !== show) return
    s.apply(f.undo, () => f.result)
    if (f.done) s.toast(f.done, 'good', undoThis())
  }
  return (
    <div className="sp-fixes">
      {fixes.map((f, i) => (
        <div key={f.label} className="sp-fix">
          <Button aria-describedby={f.change && `${id}${i}`} onClick={() => use(f)}>{f.label}</Button>
          {f.change && <p id={`${id}${i}`}><b>{f.change}</b>{f.how && <span className="quiet-text"> {f.how}</span>}</p>}
        </div>
      ))}
      <p className="quiet-text" role="status">{busy ? 'Looking for repairs…' : advice}</p>
      <Button look="quiet" onClick={() => hush(list.map((p) => p.key))}>{list.length > 1 ? 'I meant all of these' : 'I meant this'}</Button>
    </div>
  )
}

/** Stops flagging these. Kept in the show, so they stay quiet on every computer. */
function hush(keys: string[]): void {
  useStore.getState().apply('Mark as meant', (show) => ({ ...show, limits: { ...show.limits, quiet: [...new Set([...(show.limits.quiet ?? []), ...keys])] } }))
}

// ───────────────────────── Worth a look

function Coaching({ show, notes }: { show: Show; notes: CoachNote[] }): ReactNode {
  const quiet = show.limits.quiet ?? []
  const byKind = (Object.keys(COACH_KINDS) as CoachKind[]).map((kind) => ({ kind, list: notes.filter((n) => n.kind === kind) }))
  const on = byKind.filter((k) => k.list.length)
  const meant = quiet.filter((q) => !q.startsWith('kind:')).length
  const setQuiet = (label: string, next: string[]): void => useStore.getState().apply(label, (s) => ({ ...s, limits: { ...s.limits, quiet: next } }))
  return (
    <Block title="Worth a look" aside={on.length ? undefined : 'Nothing just now'} >
      {on.map(({ kind, list }) => <CoachGroup key={kind} show={show} kind={kind} list={list} />)}
      {meant > 0 && (
        <div className="line">
          <span className="quiet-text grow">{`${meant} marked as meant`}</span>
          <Button look="quiet" onClick={() => setQuiet('Show marked problems', quiet.filter((q) => q.startsWith('kind:')))}>Show them again</Button>
        </div>
      )}
      <details className="sp-details">
        <summary>What to look for</summary>
        {(Object.keys(COACH_KINDS) as CoachKind[]).map((kind) => (
          <Field key={kind} label={COACH_KINDS[kind].label} row>
            <Switch label={COACH_KINDS[kind].label} on={!quiet.includes(quietKind(kind))} onChange={(v) => setQuiet(v ? 'Turn note on' : 'Turn note off', v ? quiet.filter((q) => q !== quietKind(kind)) : [...quiet, quietKind(kind)])} />
          </Field>
        ))}
      </details>
    </Block>
  )
}

function CoachGroup({ show, kind, list }: { show: Show; kind: CoachKind; list: CoachNote[] }): ReactNode {
  const [all, setAll] = useState(false)
  // The same thing said of many sets is one note, not many.
  const said = [...new Set(list.map((n) => n.text))].map((text) => list.filter((n) => n.text === text))
  const shown = all ? said : said.slice(0, 2)
  const look = (n: CoachNote): void => {
    if (n.performerIds.length) focusOn(n.performerIds, n.setIndex === null ? undefined : compileShow(show).spans[n.setIndex]!.arrive)
    else if (n.setIndex !== null) useStore.getState().goToSet(n.setIndex)
  }
  return (
    <div className="sp-coach">
      <h4>{COACH_KINDS[kind].label}</h4>
      <ul className="sp-list">
        {shown.map((same) => {
          const n = same[0]!
          const sets = same.flatMap((x) => (x.setIndex === null ? [] : [x.setIndex]))
          return (
            <li key={n.key}>
              <button type="button" className="sp-note-text" onClick={() => look(n)}>
                {sets.length > 0 && kind !== 'noHold' && <b>{setsWords(show, sets)}. </b>}
                {n.text}
              </button>
              <span className="sp-note-acts">
                {n.fix && <Button onClick={() => useStore.getState().apply(n.fix!.undo, (s) => same.reduce((next, x) => x.fix!.apply(next), s))}>{n.fix.label}</Button>}
                <Button look="quiet" onClick={() => hush(same.map((x) => x.key))}>I meant this</Button>
              </span>
            </li>
          )
        })}
      </ul>
      {said.length > 2 && <button type="button" className="sp-more" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show ${said.length - 2} more`}</button>}
      <p className="quiet-text">{COACH_KINDS[kind].why}</p>
    </div>
  )
}

// ───────────────────────── Limits

function LimitsBlock({ show }: { show: Show }): ReactNode {
  const { limits } = show
  const set = (patch: Partial<Limits>): void => useStore.getState().apply('Change limits', (s) => ({ ...s, limits: { ...s.limits, ...patch } }), { merge: 'limits' })
  const inches = (v: number): string => `${tidy(Math.round(stepInches(v) * 2) / 2)} inches`
  return (
    <Block title="Limits for this band">
      <Field label="Biggest step forward" row><span className="sp-limit"><NumberInput label="Biggest step forward, steps to 5" unit="to 5" value={limits.minStepsToFive} min={4} max={16} step={0.5} onChange={(v) => set({ minStepsToFive: v })} /></span></Field>
      <Field label="Biggest step backing up" row><span className="sp-limit"><NumberInput label="Biggest step backing up, steps to 5" unit="to 5" value={limits.minStepsToFiveBack} min={4} max={16} step={0.5} onChange={(v) => set({ minStepsToFiveBack: v })} /></span></Field>
      <Field label="Closest two people may pass" row><span className="sp-limit"><NumberInput label="Closest two people may pass, in steps" unit="steps" value={limits.clearance} min={0.25} max={4} step={0.25} onChange={(v) => set({ clearance: v })} /></span></Field>
      <p className="quiet-text">
        {`${tidy(limits.minStepsToFive)} to 5 means ${tidy(limits.minStepsToFive)} steps for every 5 yards, or ${inches(limits.minStepsToFive)} each. The smaller the number, the bigger the step: 8 to 5 is a normal march, 6 to 5 is a stretch, and near 5 to 5 people start to run.`}
      </p>
      <p className="quiet-text">Someone who needs smaller steps can have their own limit in People.</p>
    </Block>
  )
}
