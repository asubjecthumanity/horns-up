/** Turns pointer and key events on the chart into selections, edits and drafts of new shapes. */
import type { PointerEvent as ReactPointerEvent } from 'react'
import { seatOnForm } from '@core/assign'
import { stepsToFive } from '@core/coords'
import { LOOSE } from '@core/create'
import { snapTo } from '@core/field'
import { formOutline } from '@core/forms'
import { bounds, dist, makeTrack, rotate, smoothPath, trackProject, trackAt, turnBetween } from '@core/geometry'
import { newId } from '@core/ids'
import { compileShow, followTrack, isGentle } from '@core/motion'
import * as ops from '@core/ops'
import type { Form, FormKind, PerformerId, Pt } from '@core/types'
import { atSet, useStore } from '@app/state/store'
import type { ChartCamera } from './camera'
import { dotRadius, HANDLE } from './draw'

export type Draft =
  | { kind: 'box'; from: Pt; to: Pt }
  | { kind: 'lasso'; points: Pt[] }
  | { kind: 'form'; form: Form; done: boolean }
  | { kind: 'follow'; order: PerformerId[]; route: Pt[]; cursor: Pt }
  | { kind: 'gate'; pivot: Pt; /** Where the pointer has turned to, before rounding. */ raw: number; degrees: number; turning: boolean }
  | { kind: 'measure'; from: Pt; to: Pt }
  | { kind: 'ink'; points: Pt[] }
  | { kind: 'prop'; from: Pt; to: Pt }

export type BoxHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'turn'

type Press =
  | { kind: 'pan'; x: number; y: number }
  | { kind: 'dots'; lead: PerformerId; from: Pt; additive: boolean; wasSelected: boolean; mid: number | null; frame: Record<PerformerId, Pt> }
  | { kind: 'handle'; formId: string; point: number }
  | { kind: 'form'; formId: string; from: Pt }
  | { kind: 'box'; handle: BoxHandle; box: ReturnType<typeof bounds>; from: Pt }
  | { kind: 'prop'; id: string; from: Pt; at: Pt }
  | { kind: 'draft' }

const get = useStore.getState
const CLICK_KINDS = new Set<FormKind>(['curve'])
/** Pixels the pointer may wander before a click becomes a drag. */
const SLOP = 4

export class ChartController {
  hover = -1
  hoverFormId: string | null = null
  draft: Draft | null = null
  /** Last pointer position over the chart, in steps; null when outside. */
  pointer: Pt | null = null
  cursor = 'default'
  /** While dragging: performers the lead dot is lined up with, across or front to back. */
  guides: { x: Pt | null; y: Pt | null } = { x: null, y: null }
  private press: Press | null = null
  private down = { x: 0, y: 0, moved: false }
  /** This press has begun changing the show. */
  private dragging = false

  constructor(private cam: ChartCamera, private redraw: () => void, private setReadout: () => void) {}

  // ───────────── Finding things under the pointer

  /** Everyone's spot at the playhead. */
  private frame(): Float64Array {
    const s = get()
    return compileShow(s.show).frame(s.count)
  }

  private hitDot(sx: number, sy: number): number {
    const f = this.frame()
    const reach = dotRadius(this.cam.scale) + 4
    let best = -1
    let bestD = reach * reach
    for (let i = f.length / 3 - 1; i >= 0; i--) {
      const p = this.cam.toScreen({ x: f[i * 3]!, y: f[i * 3 + 1]! })
      const d = (p.x - sx) ** 2 + (p.y - sy) ** 2
      if (d < bestD) {
        bestD = d
        best = i
      }
    }
    return best
  }

  private hitForm(p: Pt): string | null {
    const s = get()
    if (!s.overlays.forms || !atSet(s)) return null
    for (const form of s.show.sets[s.setIndex]!.forms) {
      const track = makeTrack(formOutline(form))
      if (dist(trackAt(track, trackProject(track, p)), p) * this.cam.scale < 6) return form.id
    }
    return null
  }

  private hitHandle(sx: number, sy: number): number {
    const s = get()
    const form = s.show.sets[s.setIndex]!.forms.find((f) => f.id === s.selectedFormId)
    if (!form || form.kind === 'freehand' || !atSet(s)) return -1
    return form.points.findIndex((p) => {
      const q = this.cam.toScreen(p)
      return Math.max(Math.abs(q.x - sx), Math.abs(q.y - sy)) <= HANDLE + 4
    })
  }

  private hitProp(p: Pt): string | null {
    const s = get()
    const set = s.show.sets[s.setIndex]!
    for (const prop of s.show.props.slice().reverse()) {
      const at = set.props[prop.id]
      if (!at || at.hidden) continue
      const q = rotate(p, at, -at.rotation)
      const slack = 4 / this.cam.scale
      if (Math.abs(q.x - at.x) < prop.width / 2 + slack && Math.abs(q.y - at.y) < prop.depth / 2 + slack) return prop.id
    }
    return null
  }

  /** The frame around a multi-selection, in steps, or null when handles would be in the way. */
  selectionBox(): ReturnType<typeof bounds> | null {
    const s = get()
    if (s.tool !== 'select' || s.selection.length < 2 || s.selectedFormId || s.playing || !atSet(s)) return null
    if (this.press && this.press.kind !== 'box') return null
    const set = s.show.sets[s.setIndex]!
    const b = bounds(s.selection.map((id) => set.positions[id]!))
    return b.maxX - b.minX < 0.1 && b.maxY - b.minY < 0.1 ? null : b
  }

  boxHandles(b: ReturnType<typeof bounds>): { id: BoxHandle; x: number; y: number }[] {
    const pad = dotRadius(this.cam.scale) + 9
    const a = this.cam.toScreen({ x: b.minX, y: b.maxY })
    const c = this.cam.toScreen({ x: b.maxX, y: b.minY })
    const [l, t, r, d] = [a.x - pad, a.y - pad, c.x + pad, c.y + pad]
    const mx = (l + r) / 2
    const my = (t + d) / 2
    const wide = b.maxX - b.minX > 0.1
    const tall = b.maxY - b.minY > 0.1
    const out: { id: BoxHandle; x: number; y: number }[] = [{ id: 'turn', x: mx, y: t - 24 }]
    if (wide) out.push({ id: 'w', x: l, y: my }, { id: 'e', x: r, y: my })
    if (tall) out.push({ id: 'n', x: mx, y: t }, { id: 's', x: mx, y: d })
    if (wide && tall) out.push({ id: 'nw', x: l, y: t }, { id: 'ne', x: r, y: t }, { id: 'sw', x: l, y: d }, { id: 'se', x: r, y: d })
    return out
  }

  private hitBoxHandle(sx: number, sy: number): BoxHandle | null {
    const b = this.selectionBox()
    if (!b) return null
    return this.boxHandles(b).find((h) => Math.max(Math.abs(h.x - sx), Math.abs(h.y - sy)) <= HANDLE + 4)?.id ?? null
  }

  private snap(p: Pt, e: { altKey: boolean }): Pt {
    return e.altKey ? p : snapTo(p, get().snap, get().show.field)
  }

  /** Whole steps of the grid for a distance, where there is no line to land on. */
  private snapBy(d: Pt, e: { altKey: boolean }): Pt {
    const g = get().snap
    return g > 0 && !e.altKey ? { x: Math.round(d.x / g) * g, y: Math.round(d.y / g) * g } : d
  }

  // ───────────── Pointer

  pointerDown(e: ReactPointerEvent<HTMLElement>, sx: number, sy: number): void {
    const s = get()
    this.dragging = false
    this.down = { x: sx, y: sy, moved: false }
    const p = this.cam.toField(sx, sy)
    if (e.button === 1 || s.tool === 'hand') {
      this.press = { kind: 'pan', x: sx, y: sy }
      return
    }
    if (e.button !== 0) return
    if (s.playing) s.setUi({ playing: false })

    if (s.tool === 'ink') {
      this.draft = { kind: 'ink', points: [p] }
      this.press = { kind: 'draft' }
      return
    }
    if (s.tool === 'measure') {
      this.draft = { kind: 'measure', from: this.nearDot(p), to: p }
      this.press = { kind: 'draft' }
      return
    }
    if (s.tool === 'prop') {
      const at = this.snap(p, e)
      this.draft = { kind: 'prop', from: at, to: at }
      this.press = { kind: 'draft' }
      return
    }
    // Shape tools need people first; until then they behave like the select tool.
    if (s.tool !== 'select' && s.selection.length >= this.least()) {
      if (s.tool === 'form') return this.beginForm(p, e)
      if (s.tool === 'follow') return this.followClick(p, e)
      if (s.tool === 'gate') return this.gateClick(p, e)
    }

    const point = this.hitHandle(sx, sy)
    if (point >= 0) {
      s.beginGesture('Reshape form')
      this.press = { kind: 'handle', formId: s.selectedFormId!, point }
      return
    }
    const box = this.hitBoxHandle(sx, sy)
    if (box) {
      s.beginGesture(box === 'turn' ? 'Turn' : 'Resize')
      this.press = { kind: 'box', handle: box, box: this.selectionBox()!, from: p }
      return
    }
    const dot = this.hitDot(sx, sy)
    if (dot >= 0) {
      const id = s.show.performers[dot]!.id
      const wasSelected = s.selection.includes(id)
      const additive = e.shiftKey || e.metaKey || e.ctrlKey
      if (additive) s.select([id], 'add')
      else if (!wasSelected) s.select([id])
      const now = get()
      const f = this.frame()
      const ix = compileShow(now.show).indexOf
      const start = Object.fromEntries(now.selection.map((q) => [q, { x: f[ix.get(q)! * 3]!, y: f[ix.get(q)! * 3 + 1]! }]))
      const span = compileShow(now.show).spans[now.setIndex]!
      const local = Math.round(now.count - span.start)
      const mid = atSet(now) || local <= 0 || local >= span.arrive - span.start ? null : local
      this.press = { kind: 'dots', lead: id, from: p, additive, wasSelected, mid, frame: start }
      return
    }
    const formId = this.hitForm(p)
    if (formId) {
      const form = s.show.sets[s.setIndex]!.forms.find((f) => f.id === formId)!
      s.select(form.slots.filter((x): x is string => !!x))
      s.setUi({ selectedFormId: formId, panel: 'set' })
      this.press = { kind: 'form', formId, from: p }
      return
    }
    const propId = this.hitProp(p)
    if (propId && !e.shiftKey) {
      s.select([])
      s.setUi({ selectedPropId: propId, panel: 'set' })
      this.press = { kind: 'prop', id: propId, from: p, at: s.show.sets[s.setIndex]!.props[propId]! }
      return
    }
    this.draft = e.altKey ? { kind: 'lasso', points: [p] } : { kind: 'box', from: p, to: p }
    this.press = { kind: 'draft' }
  }

  pointerMove(e: PointerEvent, sx: number, sy: number): void {
    const p = this.cam.toField(sx, sy)
    this.pointer = p
    if (!this.down.moved && Math.hypot(sx - this.down.x, sy - this.down.y) > SLOP) this.down.moved = true
    const s = get()
    const press = this.press
    if (!press) {
      this.hoverAt(sx, sy, p)
      this.moveFreeDraft(p, e)
      this.setReadout()
      return
    }
    if (press.kind === 'pan') {
      this.cam.panBy(sx - press.x, sy - press.y)
      press.x = sx
      press.y = sy
      return
    }
    if (press.kind === 'draft') {
      this.dragDraft(p, e)
      this.redraw()
      this.setReadout()
      return
    }
    if (!this.down.moved) return
    if (this.dragging && !s.gesture) {
      // Something else ended the drag: a key, a menu, undo. Going on would count the distance twice.
      this.press = null
      this.redraw()
      return
    }
    this.dragging = true
    const i = s.setIndex

    if (press.kind === 'dots') {
      if (!s.gesture) s.beginGesture(press.mid === null ? 'Move' : 'Add a stop')
      const lead = press.frame[press.lead]!
      let to = this.snap({ x: lead.x + p.x - press.from.x, y: lead.y + p.y - press.from.y }, e)
      if (e.shiftKey && !press.additive) {
        // Shift keeps the drag straight across or straight back.
        to = Math.abs(p.x - press.from.x) > Math.abs(p.y - press.from.y) ? { x: to.x, y: lead.y } : { x: lead.x, y: to.y }
      }
      const dx = to.x - lead.x
      const dy = to.y - lead.y
      const ids = s.selection
      this.findGuides(to)
      if (press.mid === null) s.previewGesture((show) => ops.nudge(show, i, ids, dx, dy))
      else {
        const count = press.mid
        const spots = Object.fromEntries(ids.map((id) => [id, { x: press.frame[id]!.x + dx, y: press.frame[id]!.y + dy }]))
        s.previewGesture((show) => ops.addStops(show, i, count, spots))
      }
    } else if (press.kind === 'handle') {
      const at = this.snap(p, e)
      s.previewGesture((show) => {
        const form = show.sets[i]!.forms.find((f) => f.id === press.formId)!
        const points = form.points.slice()
        const centred = form.kind === 'circle' || form.kind === 'ellipse' || form.kind === 'polygon' || form.kind === 'star' || form.kind === 'spiral'
        if (centred && press.point === 0) {
          const dx = at.x - points[0]!.x
          const dy = at.y - points[0]!.y
          return ops.updateForm(show, i, form.id, { points: points.map((q) => ({ x: q.x + dx, y: q.y + dy })) })
        }
        points[press.point] = at
        // A block's second handle sets its width, so its file gap has to follow.
        return ops.updateForm(show, i, form.id, { points, ...(form.kind === 'block' ? { fileGap: undefined } : {}) })
      })
    } else if (press.kind === 'form') {
      if (!s.gesture) s.beginGesture('Move form')
      const g = this.snapBy({ x: p.x - press.from.x, y: p.y - press.from.y }, e)
      const ids = s.selection
      s.previewGesture((show) => ops.nudge(show, i, ids, g.x, g.y))
    } else if (press.kind === 'prop') {
      if (!s.gesture) s.beginGesture('Move prop')
      const at = this.snap({ x: press.at.x + p.x - press.from.x, y: press.at.y + p.y - press.from.y }, e)
      s.previewGesture((show) => ops.placeProp(show, i, press.id, at))
    } else if (press.kind === 'box') this.dragBox(press, p, e)
    this.setReadout()
  }

  private findGuides(at: Pt): void {
    const s = get()
    const moving = new Set(s.selection)
    const set = s.show.sets[s.setIndex]!
    this.guides = { x: null, y: null }
    for (const id in set.positions) {
      if (moving.has(id)) continue
      const p = set.positions[id]!
      // The nearest match in each direction makes the shortest, clearest line.
      if (Math.abs(p.x - at.x) < 0.02 && (!this.guides.x || dist(p, at) < dist(this.guides.x, at))) this.guides.x = p
      if (Math.abs(p.y - at.y) < 0.02 && (!this.guides.y || dist(p, at) < dist(this.guides.y, at))) this.guides.y = p
    }
  }

  private dragBox(press: Extract<Press, { kind: 'box' }>, p: Pt, e: PointerEvent): void {
    const s = get()
    const { box, handle } = press
    const c = { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 }
    const ids = s.selection
    if (handle === 'turn') {
      const bearing = (q: Pt): number => (Math.atan2(q.x - c.x, q.y - c.y) * 180) / Math.PI
      let deg = turnBetween(bearing(press.from), bearing(p))
      if (!e.altKey) deg = Math.round(deg / 5) * 5
      s.previewGesture((show) => ops.rotateSelection(show, s.setIndex, ids, deg, c))
      return
    }
    const west = handle.includes('w')
    const east = handle.includes('e')
    const north = handle.includes('n')
    const south = handle.includes('s')
    const w = box.maxX - box.minX
    const h = box.maxY - box.minY
    const to = this.snap({ x: (east ? box.maxX : box.minX) + p.x - press.from.x, y: (north ? box.maxY : box.minY) + p.y - press.from.y }, e)
    const middle = e.altKey ? c : null
    let kx = east ? (to.x - box.minX) / w : west ? (box.maxX - to.x) / w : 1
    let ky = north ? (to.y - box.minY) / h : south ? (box.maxY - to.y) / h : 1
    if (e.shiftKey && (east || west) && (north || south)) kx = ky = Math.abs(kx) > Math.abs(ky) ? kx : ky
    const about = middle ?? { x: east ? box.minX : west ? box.maxX : c.x, y: north ? box.minY : south ? box.maxY : c.y }
    s.previewGesture((show) => ops.scaleSelection(show, s.setIndex, ids, kx, ky, about))
  }

  pointerUp(e: PointerEvent): void {
    const s = get()
    const press = this.press
    this.press = null
    this.guides = { x: null, y: null }
    if (!press) return
    if (press.kind === 'draft') return this.finishDrag(e)
    if (press.kind === 'dots' && !this.down.moved) {
      if (press.additive && press.wasSelected) s.select([press.lead], 'remove')
      else if (!press.additive && press.wasSelected && s.selection.length > 1) s.select([press.lead])
    }
    s.endGesture()
    this.redraw()
    this.setReadout()
  }

  doubleClick(sx: number, sy: number): void {
    const s = get()
    if (this.draft?.kind === 'form' || this.draft?.kind === 'follow') return this.finishClicks()
    if (s.tool !== 'select') return
    const dot = this.hitDot(sx, sy)
    if (dot < 0) return
    const person = s.show.performers[dot]!
    const form = atSet(s) ? s.show.sets[s.setIndex]!.forms.find((f) => f.slots.includes(person.id)) : undefined
    // First double-click takes the form or section they belong to.
    if (form) {
      s.select(form.slots.filter((x): x is string => !!x))
      s.setUi({ selectedFormId: form.id })
    } else s.select(s.show.performers.filter((q) => q.sectionId === person.sectionId).map((q) => q.id))
  }

  /** A right-click means the person under it, unless they are already part of the selection. */
  chooseForMenu(sx: number, sy: number): void {
    const s = get()
    const dot = this.hitDot(sx, sy)
    const id = dot < 0 ? null : s.show.performers[dot]!.id
    if (id && !s.selection.includes(id)) s.select([id])
  }

  leave(): void {
    this.pointer = null
    if (this.hover !== -1 || this.hoverFormId) {
      this.hover = -1
      this.hoverFormId = null
      this.redraw()
    }
    this.setReadout()
  }

  /** Escape backs out one step at a time: draft, then tool, then selection. */
  escape(): void {
    const s = get()
    if (s.gesture) {
      this.press = null
      s.cancelGesture()
    } else if (this.draft) {
      this.draft = null
      this.press = null
    } else if (s.tool !== 'select') s.setUi({ tool: 'select' })
    else if (s.selectedFormId || s.selectedPropId || s.selectedMoveId) s.setUi({ selectedFormId: null, selectedPropId: null, selectedMoveId: null })
    else s.select([])
    this.redraw()
    this.setReadout()
  }

  /** Finishes a shape being clicked out. With nothing begun, puts the chosen shape or prop where the people are. */
  enter(): void {
    const s = get()
    if (this.draft) {
      if (this.draft.kind === 'form' || this.draft.kind === 'follow') this.finishClicks()
    } else if (s.tool === 'prop') {
      this.draft = { kind: 'prop', from: { x: 0, y: s.show.field.depth / 3 }, to: { x: 0, y: s.show.field.depth / 3 } }
      this.finishDrag({ shiftKey: false, metaKey: false, ctrlKey: false })
    } else if (s.tool === 'form' && s.selection.length >= this.least()) this.commitForm(this.blankForm(this.pointsHere(s.formKind)))
  }

  /** The chosen shape, two steps apart, around the middle of the people who will stand on it. */
  private pointsHere(kind: FormKind): Pt[] {
    const { show, setIndex, selection, snap } = get()
    const { positions } = show.sets[setIndex]!
    const b = bounds(selection.flatMap((id) => positions[id] ?? []))
    const grid = snap || 1
    const c = { x: Math.round((b.minX + b.maxX) / 2 / grid) * grid, y: Math.round((b.minY + b.maxY) / 2 / grid) * grid }
    const n = selection.length
    const across = kind === 'block' ? this.blankForm([]).files! : n
    const half = Math.min(Math.max(2, across - 1), show.field.width / 2 - Math.abs(c.x), show.field.width / 2)
    const a = { x: c.x - half, y: c.y }
    const z = { x: c.x + half, y: c.y }
    if (kind === 'curve' || kind === 'freehand') return this.pointsFor('arc', a, z, [])
    if (kind === 'line' || kind === 'arc' || kind === 'block') return this.pointsFor(kind, a, z, [])
    const r = Math.max(3, Math.min(n / Math.PI, show.field.depth / 3))
    return this.pointsFor(kind, c, kind === 'ellipse' ? { x: c.x + r * 1.4, y: c.y + r * 0.8 } : { x: c.x, y: c.y - r }, [])
  }

  /** Where the dragged dot is now, for drawing guides from it. */
  leadSpot(): Pt | null {
    const s = get()
    return this.press?.kind === 'dots' && s.gesture ? compileShow(s.show).at(this.press.lead, s.count) : null
  }

  /** Leaving a tool drops whatever was half drawn with it. */
  toolChanged(): void {
    get().endGesture()
    this.draft = null
    this.press = null
    this.redraw()
  }

  /** People needed before the current shape tool can start. */
  least(): number {
    const { tool, formKind } = get()
    return tool === 'form' && formKind === 'block' ? 2 : tool === 'form' || tool === 'follow' ? 2 : 1
  }

  // ───────────── Hover

  private hoverAt(sx: number, sy: number, p: Pt): void {
    const s = get()
    const free = s.tool === 'select' || s.selection.length < this.least()
    const dot = s.tool === 'hand' || s.tool === 'ink' ? -1 : this.hitDot(sx, sy)
    const form = dot < 0 && free ? this.hitForm(p) : null
    const handle = free ? (this.hitHandle(sx, sy) >= 0 ? 'crosshair' : this.hitBoxHandle(sx, sy)) : null
    const CURSORS: Record<string, string> = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', turn: 'grab', crosshair: 'move' }
    this.cursor = s.tool === 'hand' ? 'grab' : handle ? CURSORS[handle]! : !free || s.tool === 'measure' || s.tool === 'ink' || s.tool === 'prop' ? 'crosshair' : dot >= 0 || form ? 'pointer' : 'default'
    if (dot !== this.hover || form !== this.hoverFormId) {
      this.hover = dot
      this.hoverFormId = form
      this.redraw()
    }
  }

  // ───────────── Drawing forms

  private beginForm(p: Pt, e: { altKey: boolean }): void {
    const s = get()
    const at = this.snap(p, e)
    if (CLICK_KINDS.has(s.formKind)) {
      const d = this.draft
      if (d?.kind === 'form') {
        d.form = { ...d.form, points: [...d.form.points.slice(0, -1), at, at] }
      } else this.draft = { kind: 'form', done: false, form: this.blankForm([at, at]) }
      this.press = { kind: 'draft' }
      this.redraw()
      return
    }
    this.draft = { kind: 'form', done: false, form: this.blankForm(this.pointsFor(s.formKind, at, at, [])) }
    this.press = { kind: 'draft' }
  }

  private blankForm(points: Pt[]): Form {
    const s = get()
    const n = s.selection.length
    const base: Form = { id: newId('form'), kind: s.formKind, points, slots: s.selection.slice(), spacing: 'fit', interval: 2 }
    if (s.formKind === 'block') return { ...base, files: Math.ceil(Math.sqrt(n * 1.6)) }
    if (s.formKind === 'polygon') return { ...base, sides: 4 }
    if (s.formKind === 'star') return { ...base, sides: 5 }
    if (s.formKind === 'spiral') return { ...base, turns: 1.5 }
    return base
  }

  private pointsFor(kind: FormKind, a: Pt, b: Pt, old: Pt[]): Pt[] {
    if (kind === 'arc') {
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      const d = dist(a, b)
      // Starts as a gentle bow away from the audience; the middle handle bends it further.
      const n = d > 0 ? { x: -(b.y - a.y) / d, y: (b.x - a.x) / d } : { x: 0, y: 1 }
      const up = n.y < 0 ? -1 : 1
      return [a, { x: mid.x + n.x * up * d * 0.22, y: mid.y + n.y * up * d * 0.22 }, b]
    }
    if (kind === 'ellipse') return [a, { x: b.x, y: a.y }, { x: a.x, y: b.y }]
    if (kind === 'freehand') return [...old, b]
    return [a, b]
  }

  private dragDraft(p: Pt, e: PointerEvent): void {
    const d = this.draft
    if (!d) return
    const at = this.snap(p, e)
    if (d.kind === 'box') d.to = p
    else if (d.kind === 'lasso') d.points.push(p)
    else if (d.kind === 'ink') d.points.push(p)
    else if (d.kind === 'measure') d.to = this.nearDot(p)
    else if (d.kind === 'prop') d.to = at
    else if (d.kind === 'gate') this.turnGate(d, p, e)
    else if (d.kind === 'form') {
      if (CLICK_KINDS.has(d.form.kind)) d.form = { ...d.form, points: [...d.form.points.slice(0, -1), at] }
      else if (d.form.kind === 'freehand') {
        if (dist(d.form.points.at(-1)!, p) > 0.35) d.form = { ...d.form, points: [...d.form.points, p] }
      } else {
        const from = d.form.points[0]!
        let to = at
        if (e.shiftKey) {
          // Shift holds the line to 45° turns.
          const len = dist(from, to)
          const a = Math.round(Math.atan2(to.y - from.y, to.x - from.x) / (Math.PI / 4)) * (Math.PI / 4)
          to = { x: from.x + Math.cos(a) * len, y: from.y + Math.sin(a) * len }
        }
        d.form = { ...d.form, points: this.pointsFor(d.form.kind, from, to, d.form.points) }
      }
    }
  }

  /** Between clicks (curves, follow routes) the last point tracks the pointer. */
  private moveFreeDraft(p: Pt, e: { altKey: boolean }): void {
    const d = this.draft
    if (!d) return
    if (d.kind === 'form' && CLICK_KINDS.has(d.form.kind)) d.form = { ...d.form, points: [...d.form.points.slice(0, -1), this.snap(p, e)] }
    else if (d.kind === 'follow') d.cursor = this.snap(p, e)
    else return
    this.redraw()
  }

  private finishDrag(e: Pick<PointerEvent, 'shiftKey' | 'metaKey' | 'ctrlKey'>): void {
    const d = this.draft
    const s = get()
    if (!d) return
    if (d.kind === 'box' || d.kind === 'lasso') {
      this.draft = null
      const add = e.shiftKey || e.metaKey || e.ctrlKey
      if (!this.down.moved) {
        if (!add) s.select([])
      } else {
        const f = this.frame()
        const inside = d.kind === 'box' ? inBox(d.from, d.to) : inLoop(d.points)
        s.select(s.show.performers.filter((_, i) => inside({ x: f[i * 3]!, y: f[i * 3 + 1]! })).map((q) => q.id), add ? 'add' : 'replace')
      }
    } else if (d.kind === 'ink') {
      this.draft = null
      const stroke = { color: LOOSE.pencil, width: 0.25, points: thin(d.points) }
      if (d.points.length > 1) s.apply('Pencil', (show) => ops.mapSet(show, s.setIndex, (set) => ({ ...set, ink: [...(set.ink ?? []), stroke] })))
    } else if (d.kind === 'measure') {
      if (!this.down.moved) this.draft = null
    } else if (d.kind === 'prop') {
      this.draft = null
      const w = Math.abs(d.to.x - d.from.x)
      const h = Math.abs(d.to.y - d.from.y)
      const big = w >= 0.5 && h >= 0.25
      const at = big ? { x: (d.from.x + d.to.x) / 2, y: (d.from.y + d.to.y) / 2 } : d.from
      let id = ''
      s.apply('Add prop', (show) => {
        const r = ops.addProp(show, { name: `Prop ${show.props.length + 1}`, shape: 'rect', width: big ? w : 8, depth: big ? h : 2, height: 4, color: LOOSE.prop, walkable: false }, { ...at, rotation: 0 })
        id = r.id
        return r.show
      })
      s.setUi({ tool: 'select', selectedPropId: id, panel: 'set', panelOpen: true })
    } else if (d.kind === 'gate') {
      if (d.turning && this.down.moved) this.commitGate(d)
    } else if (d.kind === 'form' && !CLICK_KINDS.has(d.form.kind)) {
      const size = d.form.kind === 'freehand' ? makeTrack(d.form.points).total : dist(d.form.points[0]!, d.form.points.at(-1)!)
      if (this.down.moved && size > 0.5) this.commitForm(d.form)
      else this.draft = null
    }
    this.redraw()
    this.setReadout()
  }

  private finishClicks(): void {
    const d = this.draft
    if (d?.kind === 'form') {
      // The last point is only the pointer; a double-click also leaves a duplicate behind.
      const points = d.form.points.slice(0, -1).filter((p, i, all) => !i || dist(p, all[i - 1]!) > 0.05)
      if (points.length >= 2) this.commitForm({ ...d.form, points })
      else this.draft = null
    } else if (d?.kind === 'follow') {
      const route = d.route.filter((p, i, all) => !i || dist(p, all[i - 1]!) > 0.05)
      if (route.length >= 2) this.commitFollow(d.order, route)
      else this.draft = null
    }
    this.redraw()
    this.setReadout()
  }

  private commitForm(raw: Form): void {
    const s = get()
    if (!atSet(s)) s.goToSet(s.setIndex)
    const i = s.setIndex
    const form = raw.kind === 'freehand' ? { ...raw, points: thin(smoothPath(thin(raw.points, 1.2), false, 6), 0.02) } : raw
    // The easiest walk is judged from where people actually come from.
    const from = s.show.sets[i - 1]?.positions ?? s.show.sets[i]!.positions
    const seated = seatOnForm(form, s.selection, from, 'easy')
    this.draft = null
    s.apply(`Draw ${form.kind}`, (show) => ops.addForm(show, i, seated))
    s.setUi({ tool: 'select', selectedFormId: seated.id, panel: 'set' })
  }

  // ───────────── Follow the leader

  /** The set people leave from: where moves begin. */
  startSpots(): Record<PerformerId, Pt> {
    const s = get()
    return (s.show.sets[s.setIndex - 1] ?? s.show.sets[s.setIndex]!).positions
  }

  private followClick(p: Pt, e: { altKey: boolean }): void {
    const s = get()
    if (s.setIndex === 0) return s.toast('Follow the leader moves people into a set. Add a set first, then draw the path.')
    const at = this.snap(p, e)
    if (this.draft?.kind !== 'follow') {
      const spots = this.startSpots()
      const order = chainFrom(p, s.selection, spots)
      this.draft = { kind: 'follow', order, route: [spots[order[0]!]!], cursor: at }
    } else this.draft.route.push(at)
    this.press = { kind: 'draft' }
    this.redraw()
    this.setReadout()
  }

  private commitFollow(order: PerformerId[], route: Pt[]): void {
    const s = get()
    const id = newId('move')
    this.draft = null
    s.goToSet(s.setIndex)
    s.apply('Follow the leader', (show) => ops.putMove(show, s.setIndex, { id, kind: 'follow', performerIds: order, path: route, smooth: isGentle(route) }))
    s.setUi({ tool: 'select', selectedMoveId: id, panel: 'set' })
  }

  // ───────────── Gate

  private gateClick(p: Pt, e: { altKey: boolean }): void {
    const s = get()
    if (s.setIndex === 0) return s.toast('A gate turns people into a set. Add a set first, then turn it.')
    if (this.draft?.kind !== 'gate') {
      const spots = this.startSpots()
      const near = s.selection.map((id) => spots[id]!).find((q) => dist(q, p) * this.cam.scale < 14)
      this.draft = { kind: 'gate', pivot: near ?? this.snap(p, e), raw: 0, degrees: 0, turning: false }
    } else {
      this.draft.turning = true
      this.gateFrom = bearing(this.draft.pivot, p)
    }
    this.press = { kind: 'draft' }
    this.redraw()
    this.setReadout()
  }
  private gateFrom = 0

  private turnGate(d: Extract<Draft, { kind: 'gate' }>, p: Pt, e: PointerEvent): void {
    if (!d.turning) {
      // Pressing on the pivot and pulling straight away also works.
      if (dist(p, d.pivot) < 1) return
      d.turning = true
      this.gateFrom = bearing(d.pivot, p)
      return
    }
    // Adding small turns lets a gate go past 180° without flipping over.
    const now = bearing(d.pivot, p)
    d.raw += turnBetween(this.gateFrom, now)
    this.gateFrom = now
    d.degrees = e.altKey ? Math.round(d.raw) : Math.round(d.raw / 15) * 15
  }

  private commitGate(d: Extract<Draft, { kind: 'gate' }>): void {
    const s = get()
    this.draft = null
    const { degrees } = d
    if (!degrees) return
    const id = newId('move')
    s.goToSet(s.setIndex)
    s.apply('Gate', (show) => ops.putMove(show, s.setIndex, { id, kind: 'gate', performerIds: s.selection, pivot: d.pivot, degrees }))
    s.setUi({ tool: 'select', selectedMoveId: id, panel: 'set' })
  }

  // ───────────── Words shown beside the pointer while drawing

  private nearDot(p: Pt): Pt {
    const f = this.frame()
    for (let i = 0; i < f.length; i += 3) if (Math.hypot(f[i]! - p.x, f[i + 1]! - p.y) * this.cam.scale < 10) return { x: f[i]!, y: f[i + 1]! }
    return p
  }

  draftWords(): string | null {
    const s = get()
    const d = this.draft
    const counts = s.show.sets[s.setIndex]!.counts
    const stride = (steps: number): string => {
      const v = stepsToFive(steps, counts)
      return counts && Number.isFinite(v) ? `${v.toFixed(1)} to 5 in ${counts} counts` : ''
    }
    if (d?.kind === 'measure') {
      const n = dist(d.from, d.to)
      return `${n.toFixed(2)} steps, ${(n * 0.625).toFixed(1)} yards${counts ? `. ${stride(n)}` : ''}`
    }
    if (d?.kind === 'follow') {
      const spots = this.startSpots()
      const { travel } = followTrack(d.order.map((id) => spots[id]!), { path: [...d.route, d.cursor], smooth: isGentle([...d.route, d.cursor]) })
      return `${travel.toFixed(1)} steps. ${stride(travel)}`
    }
    if (d?.kind === 'gate' && d.turning) {
      const spots = this.startSpots()
      const far = Math.max(...s.selection.map((id) => dist(spots[id]!, d.pivot)))
      const steps = (Math.abs(d.degrees) * Math.PI * far) / 180
      return `${Math.abs(d.degrees)}° ${d.degrees < 0 ? 'left' : 'right'}. Outside end: ${stride(steps) || 'not moving'}`
    }
    if (d?.kind === 'form') {
      const track = makeTrack(formOutline(d.form))
      const n = d.form.slots.length
      if (d.form.kind === 'block' || track.total < 0.5) return null
      const closed = ['circle', 'ellipse', 'polygon', 'star'].includes(d.form.kind)
      return `${(track.total / Math.max(1, closed ? n : n - 1)).toFixed(2)}-step interval`
    }
    return null
  }
}

const bearing = (from: Pt, to: Pt): number => (Math.atan2(to.x - from.x, to.y - from.y) * 180) / Math.PI

const inBox = (a: Pt, b: Pt) => {
  const [x0, x1] = a.x < b.x ? [a.x, b.x] : [b.x, a.x]
  const [y0, y1] = a.y < b.y ? [a.y, b.y] : [b.y, a.y]
  return (p: Pt): boolean => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1
}

const inLoop = (loop: Pt[]) => (p: Pt): boolean => {
  let inside = false
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const a = loop[i]!
    const b = loop[j]!
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

/** Drops points closer than `gap` steps to the last one kept. */
function thin(points: Pt[], gap = 0.25): Pt[] {
  const out: Pt[] = []
  points.forEach((p, i) => {
    if (!out.length || dist(out.at(-1)!, p) >= gap || i === points.length - 1) out.push({ x: Math.round(p.x * 1000) / 1000, y: Math.round(p.y * 1000) / 1000 })
  })
  return out
}

/** Reads a line of people starting from whoever stands nearest the click. */
function chainFrom(p: Pt, ids: PerformerId[], spots: Record<PerformerId, Pt>): PerformerId[] {
  const left = new Set(ids)
  const out: PerformerId[] = []
  let at = p
  while (left.size) {
    let next = ''
    let best = Infinity
    for (const id of left) {
      const d = dist(spots[id]!, at)
      if (d < best) {
        best = d
        next = id
      }
    }
    left.delete(next)
    out.push(next)
    at = spots[next]!
  }
  return out
}
