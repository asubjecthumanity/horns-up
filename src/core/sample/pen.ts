/** Writes drill one set at a time with the same edits the app makes, so a show can be read as code. */
import { assign, seatOnForm, type AssignMode } from '../assign'
import { formSpots } from '../forms'
import { newId } from '../ids'
import * as ops from '../ops'
import type { Form, FormKind, Id, Move, PerformerId, PropDef, Pt, Show } from '../types'

type Shape = Partial<Omit<Form, 'id' | 'kind' | 'points' | 'slots'>>
type MoveSpec = Move extends infer M ? (M extends Move ? Omit<M, 'id'> : never) : never

export class Pen {
  constructor(public show: Show) {}

  private get index(): number {
    return this.show.sets.length - 1
  }
  private get before(): Record<PerformerId, Pt> {
    return (this.show.sets[this.index - 1] ?? this.show.sets[this.index]!).positions
  }

  /** People by label, in the order written: people('T', 1, 6) is T1 to T6, people('T', 6, 1) runs the other way. */
  people(code: string, from: number, to = from): PerformerId[] {
    const section = this.show.sections.find((s) => s.code === code)!
    const by = new Map(this.show.performers.filter((p) => p.sectionId === section.id).map((p) => [p.number, p.id]))
    const step = from <= to ? 1 : -1
    return Array.from({ length: Math.abs(to - from) + 1 }, (_, i) => by.get(from + i * step)!)
  }

  /** Opens the next set. Everyone starts where they were, facing the front. */
  set(counts: number, opts: { subset?: boolean } = {}): void {
    this.show = ops.updateSet(ops.addSet(this.show, this.index, counts), this.index + 1, { ...opts, facings: {} })
    if (opts.subset) this.show = ops.renumberSets(this.show)
  }

  /** Counts to stand still after arriving. */
  hold(counts: number): void {
    this.show = ops.updateSet(this.show, this.index, { hold: counts })
  }

  prop(def: Omit<PropDef, 'id'>, at: Pt): void {
    this.show = ops.addProp(this.show, def, { ...at, rotation: 0 }).show
  }

  /** Who is on each form with this many places, in the order the forms were made. */
  crews(size: number): PerformerId[][] {
    return this.show.sets[this.index]!.forms.filter((f) => f.slots.length === size).map((f) => f.slots.filter((id) => id !== null))
  }

  /** People onto a shape, by the fairest walk unless told to keep their order. */
  form(kind: FormKind, points: Pt[], ids: PerformerId[], shape: Shape = {}, mode: AssignMode | 'given' = 'fair'): Id {
    const blank: Form = { id: newId('form'), kind, points, slots: ids, spacing: 'fit', interval: 2, ...shape }
    const form = mode === 'given' ? blank : seatOnForm(blank, ids, this.before, mode)
    this.show = ops.addForm(this.show, this.index, form)
    return form.id
  }

  /** Several shapes at once. Each group may use only its own spots, given as [shape, place on it]; who takes which is the fairest walk. */
  fill(shapes: { kind: FormKind; points: Pt[]; places: number; shape?: Shape }[], groups: { ids: PerformerId[]; spots: [number, number][] }[], mode: AssignMode = 'fair', fromRing = false): void {
    const forms = shapes.map((s): Form => ({ id: newId('form'), kind: s.kind, points: s.points, slots: new Array<null>(s.places).fill(null), spacing: 'fit', interval: 2, ...s.shape }))
    const at = forms.map(formSpots)
    for (const g of groups) {
      const map = assign(g.ids.map((id) => this.before[id]!), g.spots.map(([f, k]) => at[f]![k]!), mode, fromRing)
      g.ids.forEach((id, i) => {
        const [f, k] = g.spots[map[i]!]!
        forms[f]!.slots[k] = id
      })
    }
    for (const f of forms) this.show = ops.addForm(this.show, this.index, f)
  }

  /** Groups one after another along one shape; inside each group, the fairest walk. */
  along(kind: FormKind, points: Pt[], groups: PerformerId[][], shape: Shape = {}): void {
    let k = 0
    this.fill([{ kind, points, places: groups.flat().length, shape }], groups.map((ids) => ({ ids, spots: ids.map((): [number, number] => [0, k++]) })))
  }

  move(move: MoveSpec): void {
    this.show = ops.putMove(this.show, this.index, { ...move, id: newId('move') } as Move)
  }

  /** March, freeze where that leaves you, march on: everyone stops on count `from` and leaves again on count `to`. */
  freeze(ids: PerformerId[], from: number, to: number): void {
    const set = this.show.sets[this.index]!
    const share = from / (set.counts - (to - from))
    const spots = Object.fromEntries(ids.map((id) => {
      const a = this.before[id]!
      const b = set.positions[id]!
      return [id, { x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share }]
    }))
    for (const count of [from, to]) this.show = ops.addStops(this.show, this.index, count, spots)
  }

  stand(ids: PerformerId[], spots: Pt[], mode: AssignMode | 'given' = 'given'): void {
    const map = mode === 'given' ? ids.map((_, i) => i) : assign(ids.map((id) => this.before[id]!), spots, mode)
    this.show = ops.setPositions(this.show, this.index, Object.fromEntries(ids.map((id, i) => [id, spots[map[i]!]!])))
  }

  face(ids: PerformerId[], to: number | ((at: Pt) => number)): void {
    const set = this.show.sets[this.index]!
    for (const id of ids) this.show = ops.setFacing(this.show, this.index, [id], typeof to === 'number' ? to : to(set.positions[id]!))
  }

  note(audience: string, text: string): void {
    this.show = ops.mapSet(this.show, this.index, (s) => ({ ...s, notes: [...s.notes, { id: newId('note'), audience, text }] }))
  }
}
