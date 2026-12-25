/** Every edit to a show, as pure functions: (show, …) → new show. The store wraps them with undo. */
import type {
  DrillSet, Form, Id, Move, Performer, PerformerId, PropDef, PropPlacement, Pt, Revision, Section, Show,
} from './types'
import { snapTo } from './field'
import { formSpots, mapFormPoints } from './forms'
import { centroid, rotate, samePt } from './geometry'
import { newId } from './ids'
import { compileShow, naturalEnds, propAt, setSpans } from './motion'
import { SHAPED, leaveMoves, splitMoves } from './moves'

// ───────────────────────── Small helpers

export const labelOf = (show: Show, p: Performer): string =>
  p.label ?? `${show.sections.find((s) => s.id === p.sectionId)?.code ?? '?'}${p.number}`

export const mapSet = (show: Show, index: number, f: (s: DrillSet) => DrillSet): Show => {
  const old = show.sets[index]
  if (!old) return show
  const next = f(old)
  if (next === old) return show
  const sets = show.sets.slice()
  sets[index] = next
  return { ...show, sets }
}

const mapAllSets = (show: Show, f: (s: DrillSet, i: number) => DrillSet): Show => ({ ...show, sets: show.sets.map(f) })

const omit = <T>(rec: Record<string, T>, ids: ReadonlySet<string>): Record<string, T> => {
  const out: Record<string, T> = {}
  for (const k in rec) if (!ids.has(k)) out[k] = rec[k]!
  return out
}

/** Clears people out of every form in the set, leaving no gap where they were. Empty forms go too. */
const leaveForms = (forms: Form[], ids: ReadonlySet<string>, closeGap: boolean): Form[] =>
  forms
    .map((f) => {
      if (!f.slots.some((s) => s && ids.has(s))) return f
      const slots = closeGap ? f.slots.filter((s) => !s || !ids.has(s)) : f.slots.map((s) => (s && ids.has(s) ? null : s))
      return { ...f, slots }
    })
    .filter((f) => f.slots.some((s) => s !== null))

/** Puts everyone in a form back on their slots. */
const settleForm = (set: DrillSet, form: Form): DrillSet => {
  const spots = formSpots(form)
  const positions = { ...set.positions }
  form.slots.forEach((id, i) => {
    if (id) positions[id] = spots[i]!
  })
  return { ...set, positions }
}

// ───────────────────────── Positions

/**
 * Moves people by hand in one set. Anyone moved leaves the form they were on, and the form keeps their place open.
 * `letGo` is for tidying whole groups: a form with half its people gone would only be in the way, so it ends.
 */
export function setPositions(show: Show, index: number, next: Record<PerformerId, Pt>, opts: { letGo?: boolean } = {}): Show {
  return mapSet(show, index, (set) => {
    const moved = new Set(Object.keys(next).filter((id) => set.positions[id] && !samePt(set.positions[id]!, next[id]!)))
    if (!moved.size) return set
    const positions = { ...set.positions }
    for (const id of moved) positions[id] = next[id]!
    const forms = opts.letGo ? set.forms.filter((f) => !f.slots.some((s) => s && moved.has(s))) : leaveForms(set.forms, moved, false)
    return { ...set, positions, forms }
  })
}

/** Applies one geometric change to a selection. Forms wholly inside the selection move with it and stay alive. */
export function transformSelection(show: Show, index: number, ids: PerformerId[], f: (p: Pt) => Pt, opts: { formsFollow?: boolean; zoom?: number } = {}): Show {
  const k = opts.zoom ?? 1
  const zoomed = (f: Form): Form =>
    k === 1 ? f : { ...f, interval: f.interval * k, ...(f.rowGap ? { rowGap: f.rowGap * k } : {}), ...(f.fileGap ? { fileGap: f.fileGap * k } : {}) }
  return mapSet(show, index, (set) => {
    const chosen = new Set(ids)
    const positions = { ...set.positions }
    for (const id of ids) if (positions[id]) positions[id] = f(positions[id]!)
    const whole = new Set(
      opts.formsFollow === false ? [] : set.forms.filter((fm) => fm.slots.every((s) => s === null || chosen.has(s))).map((fm) => fm.id),
    )
    const loose = new Set(ids.filter((id) => !set.forms.some((fm) => whole.has(fm.id) && fm.slots.includes(id))))
    const forms = leaveForms(set.forms, loose, false).map((fm) => (whole.has(fm.id) ? zoomed(mapFormPoints(fm, f)) : fm))
    return { ...set, positions, forms }
  })
}

export const nudge = (show: Show, index: number, ids: PerformerId[], dx: number, dy: number): Show =>
  transformSelection(show, index, ids, (p) => ({ x: p.x + dx, y: p.y + dy }))

export const rotateSelection = (show: Show, index: number, ids: PerformerId[], degrees: number, pivot?: Pt): Show => {
  const set = show.sets[index]
  if (!set) return show
  const c = pivot ?? centroid(ids.map((id) => set.positions[id]!).filter(Boolean))
  return transformSelection(show, index, ids, (p) => rotate(p, c, degrees))
}

/** Stretching changes spacing unevenly, so forms are released unless the stretch is even. */
export const scaleSelection = (show: Show, index: number, ids: PerformerId[], kx: number, ky: number, about?: Pt): Show => {
  const set = show.sets[index]
  if (!set) return show
  const c = about ?? centroid(ids.map((id) => set.positions[id]!).filter(Boolean))
  return transformSelection(show, index, ids, (p) => ({ x: c.x + (p.x - c.x) * kx, y: c.y + (p.y - c.y) * ky }), {
    formsFollow: Math.abs(kx - ky) < 1e-6 && kx > 0,
    zoom: kx,
  })
}

/** Reflects left to right about x (default: the 50). */
export const mirrorSelection = (show: Show, index: number, ids: PerformerId[], aboutX = 0): Show =>
  transformSelection(show, index, ids, (p) => ({ x: 2 * aboutX - p.x, y: p.y }), { formsFollow: false })

export function snapSelection(show: Show, index: number, ids: PerformerId[], grid: number): Show {
  const set = show.sets[index]
  if (!set || grid <= 0) return show
  const next: Record<PerformerId, Pt> = {}
  for (const id of ids) {
    const p = set.positions[id]
    if (p) next[id] = snapTo(p, grid, show.field)
  }
  return setPositions(show, index, next, { letGo: true })
}

/** Two people trade spots: in this set only, or from here to the end of the show. */
export function swapPerformers(show: Show, index: number, a: PerformerId, b: PerformerId, onward: boolean): Show {
  const trade = (id: string): string => (id === a ? b : id === b ? a : id)
  return mapAllSets(show, (set, i) => {
    if (i < index || (!onward && i > index)) return set
    const positions = { ...set.positions, [a]: set.positions[b]!, [b]: set.positions[a]! }
    const forms = set.forms.map((f) =>
      f.slots.includes(a) || f.slots.includes(b) ? { ...f, slots: f.slots.map((s) => (s ? trade(s) : s)) } : f,
    )
    const facings = { ...set.facings }
    const fa = facings[a]
    const fb = facings[b]
    delete facings[a]
    delete facings[b]
    if (fa !== undefined) facings[b] = fa
    if (fb !== undefined) facings[a] = fb
    const moves =
      i === index
        ? leaveMoves(set.moves, new Set([a, b]), show.sets[i - 1]?.positions, SHAPED)
        : set.moves.map((m) => {
            const swapped = { ...m, performerIds: m.performerIds.map(trade) }
            if (swapped.kind === 'waypoints')
              swapped.stops = Object.fromEntries(Object.entries(swapped.stops).map(([k, v]) => [trade(k), v]))
            return swapped
          })
    return { ...set, positions, forms, facings, moves }
  })
}

export function setFacing(show: Show, index: number, ids: PerformerId[], facing: number, onward = false): Show {
  const f = ((facing % 360) + 360) % 360
  return mapAllSets(show, (set, i) => {
    if (i < index || (!onward && i > index)) return set
    const facings = { ...set.facings }
    for (const id of ids) {
      if (f === 0) delete facings[id]
      else facings[id] = f
    }
    return { ...set, facings }
  })
}

/** Copies these people's spots from one set into others: "hold here through set 9". */
export function copyPositionsTo(show: Show, from: number, targets: number[], ids: PerformerId[]): Show {
  const src = show.sets[from]
  if (!src) return show
  let next = show
  for (const t of targets) {
    const pos: Record<PerformerId, Pt> = {}
    for (const id of ids) if (src.positions[id]) pos[id] = src.positions[id]!
    next = setPositions(next, t, pos)
  }
  return next
}

// ───────────────────────── Forms

/** Adds a living form and stands its people on it. They leave whatever form they were on. */
export function addForm(show: Show, index: number, form: Form): Show {
  return mapSet(show, index, (set) => {
    const ids = new Set(form.slots.filter((s): s is string => !!s))
    // The form now decides where they end up, so a move that also does has to let go of them.
    const moves = leaveMoves(set.moves, ids, show.sets[index - 1]?.positions, ['follow', 'gate'])
    return settleForm({ ...set, moves, forms: [...leaveForms(set.forms, ids, false), form] }, form)
  })
}

export function updateForm(show: Show, index: number, formId: Id, patch: Partial<Form>): Show {
  return mapSet(show, index, (set) => {
    const old = set.forms.find((f) => f.id === formId)
    if (!old) return set
    const form = { ...old, ...patch, id: old.id }
    return settleForm({ ...set, forms: set.forms.map((f) => (f.id === formId ? form : f)) }, form)
  })
}

/** Lets go of the form. People stay where they are. */
export const releaseForm = (show: Show, index: number, formId: Id): Show =>
  mapSet(show, index, (set) => ({ ...set, forms: set.forms.filter((f) => f.id !== formId) }))

// ───────────────────────── Moves

/** Sets how a group gets into this set. Follow and gate moves also decide where they end up. */
export function putMove(show: Show, index: number, move: Move): Show {
  if (index <= 0 || !show.sets[index]) return show
  const prev = show.sets[index - 1]!
  return mapSet(show, index, (set) => {
    const ids = new Set(move.performerIds)
    const others = leaveMoves(set.moves.filter((m) => m.id !== move.id), ids, prev.positions)
    const plain = move.kind === 'straight' && !move.delay && !move.early && !move.ripple
    const moves = plain ? others : [...others, move]
    const ends = naturalEnds(move, prev.positions)
    if (!ends) return { ...set, moves }
    return { ...set, moves, positions: { ...set.positions, ...ends }, forms: leaveForms(set.forms, ids, false) }
  })
}

/** Makes people pass through exact spots on one count of the move, keeping any other stops they already had. */
export function addStops(show: Show, index: number, count: number, spots: Record<PerformerId, Pt>): Show {
  const set = show.sets[index]
  if (!set || index === 0 || count <= 0 || count >= set.counts) return show
  const ids = Object.keys(spots)
  const stops: Record<PerformerId, { count: number; at: Pt }[]> = {}
  for (const id of ids) {
    const old = set.moves.find((m) => m.kind === 'waypoints' && m.performerIds.includes(id))
    const kept = old?.kind === 'waypoints' ? (old.stops[id] ?? []).filter((s) => s.count !== count) : []
    stops[id] = [...kept, { count, at: spots[id]! }].sort((a, b) => a.count - b.count)
  }
  return putMove(show, index, { id: newId('move'), kind: 'waypoints', performerIds: ids, stops })
}

export const removeMove = (show: Show, index: number, moveId: Id): Show =>
  mapSet(show, index, (set) => ({ ...set, moves: set.moves.filter((m) => m.id !== moveId) }))

// ───────────────────────── Sets

export const nextSetName = (show: Show, after: number): string => {
  const n = parseInt(show.sets[after]?.name ?? '0', 10)
  return String((Number.isFinite(n) ? n : after + 1) + 1)
}

/** Numbers full sets 1, 2, 3… and gives subsets letters: 4A, 4B. */
export function renumberSets(show: Show): Show {
  let n = 0
  let letter = 0
  return mapAllSets(show, (set) => {
    if (set.subset && n > 0) {
      const name = `${n}${letterFor(letter++)}`
      return set.name === name ? set : { ...set, name }
    }
    n++
    letter = 0
    return set.name === String(n) ? set : { ...set, name: String(n) }
  })
}
const letterFor = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : letterFor(Math.floor(i / 26) - 1) + letterFor(i % 26))

export const usesPlainNumbers = (show: Show): boolean => renumberSets(show).sets.every((s, i) => s === show.sets[i])

/** Adds a set after `after`, starting from where everyone already is. */
export function addSet(show: Show, after: number, counts = 16): Show {
  const src = show.sets[after]
  if (!src) return show
  const plain = usesPlainNumbers(show)
  const set: DrillSet = {
    ...src,
    id: newId('set'),
    name: nextSetName(show, after),
    counts,
    hold: 0,
    // Forms come along as fresh copies so either set can change without the other.
    forms: src.forms.map((f) => ({ ...f, id: newId('form') })),
    moves: [],
    notes: [],
    ink: [],
    subset: false,
  }
  const next = { ...show, sets: [...show.sets.slice(0, after + 1), set, ...show.sets.slice(after + 1)] }
  return plain ? renumberSets(next) : next
}

/** Splits the move into set `index` at `atCount`. Everyone is in the same place on every count as before. */
export function splitSet(show: Show, index: number, atCount: number, subset = true): Show {
  const set = show.sets[index]
  const prev = show.sets[index - 1]
  if (!set || !prev || atCount <= 0 || atCount >= set.counts) return show
  const plain = usesPlainNumbers(show)
  const compiled = compileShow(show)
  const travels = compiled.travels(index)
  const start = compiled.spans[index]!.start
  const mid: Record<PerformerId, Pt> = {}
  compiled.ids.forEach((id, k) => (mid[id] = travels[k]!.at(atCount)))
  const props = Object.fromEntries(
    Object.entries(set.props).map(([id, at]): [Id, PropPlacement] => {
      const now = propAt(show, compiled, id, start + atCount, index)
      return [id, now ? { ...at, ...now } : at]
    }),
  )
  const first: DrillSet = {
    ...set, id: newId('set'), name: `${set.name}-`, counts: atCount, hold: 0, positions: mid, facings: prev.facings, props,
    forms: [], notes: [], ink: [], subset,
  }
  const halves = splitMoves(prev, set, [first, { ...set, counts: set.counts - atCount }], atCount, compiled.ids)
  const next = { ...show, sets: [...show.sets.slice(0, index), ...halves, ...show.sets.slice(index + 1)] }
  return plain ? renumberSets(next) : next
}

export function deleteSet(show: Show, index: number): Show {
  if (show.sets.length <= 1 || !show.sets[index]) return show
  const plain = usesPlainNumbers(show)
  let sets = show.sets.filter((_, i) => i !== index)
  if (index === 0) sets = sets.map((s, i) => (i === 0 ? { ...s, counts: 0, moves: [] } : s))
  const next = { ...show, sets }
  return plain ? renumberSets(next) : next
}

export const updateSet = (show: Show, index: number, patch: Partial<Omit<DrillSet, 'id' | 'positions'>>): Show =>
  mapSet(show, index, (s) => ({
    ...s,
    ...patch,
    counts: index === 0 ? 0 : Math.max(1, Math.round(patch.counts ?? s.counts)),
    hold: Math.max(0, Math.round(patch.hold ?? s.hold)),
  }))

/** Moves the boundary at the end of set `index` by `delta` counts without moving anything after it. */
export function slideBoundary(show: Show, index: number, delta: number): Show {
  const a = show.sets[index]
  const b = show.sets[index + 1]
  if (!a || !b || !delta) return show
  // Take from (or give to) the hold first when there is one, otherwise the move itself.
  const room = index === 0 ? -a.hold : -(a.hold + a.counts - 1)
  const d = Math.max(room, Math.min(b.counts - 1, Math.round(delta)))
  if (!d) return show
  const hold = index === 0 || a.hold > 0 ? Math.max(0, a.hold + d) : a.hold
  const counts = a.counts + (d - (hold - a.hold))
  return { ...show, sets: show.sets.map((s, i) => (i === index ? { ...s, hold, counts } : i === index + 1 ? { ...s, counts: s.counts - d } : s)) }
}

const sameSpots = (a: Record<string, Pt>, b: Record<string, Pt>): boolean => {
  if (a === b) return true
  for (const id in a) if (!b[id] || !samePt(a[id]!, b[id])) return false
  return true
}

/**
 * A set nobody has written yet stands exactly where the set before it does. When an edit changes that one, the
 * unwritten sets after it go along, so they never send people back to an old picture. A set the edit changed by itself
 * is left alone.
 */
export function carryOn(before: Show, after: Show): Show {
  if (before.sets === after.sets || before.sets.length !== after.sets.length) return after
  const sets = after.sets.slice()
  let carried = false
  for (let i = 1; i < sets.length; i++) {
    const [oldPrev, old, prev] = [before.sets[i - 1]!, before.sets[i]!, sets[i - 1]!]
    if (sets[i] !== old || prev.id !== oldPrev.id) continue
    if (prev.positions === oldPrev.positions && prev.facings === oldPrev.facings && prev.forms === oldPrev.forms) continue
    if (old.moves.length || !sameSpots(oldPrev.positions, old.positions) || JSON.stringify(old.facings) !== JSON.stringify(oldPrev.facings)) continue
    sets[i] = { ...old, positions: prev.positions, facings: prev.facings, forms: prev.forms.map((f) => ({ ...f, id: newId('form') })) }
    carried = true
  }
  return carried ? { ...after, sets } : after
}

// ───────────────────────── People

export function addSection(show: Show, section: Omit<Section, 'id'> & { id?: Id }): Show {
  return { ...show, sections: [...show.sections, { ...section, id: section.id ?? newId('sec') }] }
}

export const updateSection = (show: Show, id: Id, patch: Partial<Section>): Show => ({
  ...show,
  sections: show.sections.map((s) => (s.id === id ? { ...s, ...patch, id } : s)),
})

/** Notes written for the section stay where they are, under its old name, for the writer to give to someone else. */
export function removeSection(show: Show, id: Id): Show {
  const gone = show.sections.find((s) => s.id === id)
  if (!gone) return show
  const next = removePerformers(show, show.performers.filter((p) => p.sectionId === id).map((p) => p.id), 'gap')
  const audience = `${gone.name} (deleted)`
  return {
    ...next,
    sections: next.sections.filter((s) => s.id !== id),
    sets: next.sets.map((set) => (set.notes.some((n) => n.audience === id) ? { ...set, notes: set.notes.map((n) => (n.audience === id ? { ...n, audience } : n)) } : set)),
  }
}

/** Adds people to a section in every set, in a row starting at `at`. Returns the new ids too. */
export function addPerformers(show: Show, sectionId: Id, count: number, at?: Pt, names?: string[]): { show: Show; ids: PerformerId[] } {
  const taken = new Set(show.performers.filter((p) => p.sectionId === sectionId).map((p) => p.number))
  const people: Performer[] = []
  let number = 1
  for (let i = 0; i < count; i++) {
    while (taken.has(number)) number++
    taken.add(number)
    people.push({ id: newId('p'), sectionId, number, ...(names?.[i] ? { name: names[i] } : {}) })
  }
  const start = at ?? stagingSpot(show, count)
  const ids = people.map((p) => p.id)
  const next = {
    ...show,
    performers: sortPerformers(show.sections, [...show.performers, ...people]),
    sets: show.sets.map((set) => {
      const positions = { ...set.positions }
      ids.forEach((id, i) => (positions[id] = { x: start.x + i * 2, y: start.y }))
      return { ...set, positions }
    }),
  }
  return { show: next, ids }
}

/** Where new people wait: rows just behind the back of the field's front half, clear of everyone in set 1. */
function stagingSpot(show: Show, count: number): Pt {
  const used = Object.values(show.sets[0]?.positions ?? {})
  const x = -(count - 1)
  let y = 4
  while (used.some((p) => Math.abs(p.y - y) < 1.5 && p.x > x - 2 && p.x < x + count * 2 + 2) && y < show.field.depth) y += 2
  return { x, y }
}

export const sortPerformers = (sections: Section[], list: Performer[]): Performer[] => {
  const order = new Map(sections.map((s, i) => [s.id, i]))
  return list.slice().sort((a, b) => (order.get(a.sectionId) ?? 99) - (order.get(b.sectionId) ?? 99) || a.number - b.number)
}

export const updatePerformer = (show: Show, id: PerformerId, patch: Partial<Performer>): Show => ({
  ...show,
  performers: show.performers.map((p) => (p.id === id ? { ...p, ...patch, id } : p)),
})

/**
 * Takes people out of the show.
 *  'gap'   leaves the hole
 *  'close' re-spaces the forms they stood on, in every set
 */
export function removePerformers(show: Show, ids: PerformerId[], holes: 'gap' | 'close'): Show {
  const gone = new Set(ids)
  if (!gone.size) return show
  return {
    ...show,
    performers: show.performers.filter((p) => !gone.has(p.id)),
    sets: show.sets.map((set, i) => {
      const next: DrillSet = {
        ...set,
        positions: omit(set.positions, gone),
        facings: omit(set.facings, gone),
        moves: leaveMoves(set.moves, gone, show.sets[i - 1]?.positions),
        forms: leaveForms(set.forms, gone, holes === 'close'),
      }
      if (holes === 'gap') return next
      const before = new Set(set.forms.filter((f) => f.slots.some((s) => s && gone.has(s))).map((f) => f.id))
      return next.forms.filter((f) => before.has(f.id)).reduce(settleForm, next)
    }),
  }
}

/** Moves people to another section and gives them the next free numbers there. */
export function changeSection(show: Show, ids: PerformerId[], sectionId: Id): Show {
  const chosen = new Set(ids)
  const taken = new Set(show.performers.filter((p) => p.sectionId === sectionId && !chosen.has(p.id)).map((p) => p.number))
  let n = 1
  const performers = show.performers.map((p) => {
    if (!chosen.has(p.id) || p.sectionId === sectionId) return p
    while (taken.has(n)) n++
    taken.add(n)
    return { ...p, sectionId, number: n, label: undefined }
  })
  return { ...show, performers: sortPerformers(show.sections, performers) }
}

// ───────────────────────── Props

export function addProp(show: Show, prop: Omit<PropDef, 'id'> & { id?: Id }, at: PropPlacement): { show: Show; id: Id } {
  const id = prop.id ?? newId('prop')
  return {
    id,
    show: {
      ...show,
      props: [...show.props, { ...prop, id }],
      sets: show.sets.map((s) => ({ ...s, props: { ...s.props, [id]: at } })),
    },
  }
}
export const updateProp = (show: Show, id: Id, patch: Partial<PropDef>): Show => ({
  ...show,
  props: show.props.map((p) => (p.id === id ? { ...p, ...patch, id } : p)),
})
export const removeProp = (show: Show, id: Id): Show => ({
  ...show,
  props: show.props.filter((p) => p.id !== id),
  sets: show.sets.map((s) => ({ ...s, props: omit(s.props, new Set([id])) })),
})
/** Places a prop from this set on: later sets that still had it in the same place follow along. */
export function placeProp(show: Show, index: number, id: Id, patch: Partial<PropPlacement>): Show {
  const old = show.sets[index]?.props[id]
  if (!old) return show
  let carry = true
  return mapAllSets(show, (set, i) => {
    if (i < index) return set
    const here = set.props[id]
    if (!here) return set
    if (i > index) {
      if (carry && here.x === old.x && here.y === old.y && here.rotation === old.rotation && !!here.hidden === !!old.hidden) {
        return { ...set, props: { ...set.props, [id]: { ...here, ...patch } } }
      }
      carry = false
      return set
    }
    return { ...set, props: { ...set.props, [id]: { ...here, ...patch } } }
  })
}

// ───────────────────────── Versions

export function takeRevision(show: Show, name: string): Show {
  const rev: Revision = { id: newId('rev'), name, date: new Date().toISOString(), field: show.field, sets: show.sets, performers: show.performers }
  return { ...show, revisions: [...show.revisions, rev] }
}

export { setSpans }
