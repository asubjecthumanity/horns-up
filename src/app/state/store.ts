import { create } from 'zustand'
import type { FormKind, Id, Media, PerformerId, Pt, Show } from '@core/types'
import { compileShow, setIndexAt } from '@core/motion'
import { carryOn } from '@core/ops'

export type Tool = 'select' | 'form' | 'follow' | 'gate' | 'measure' | 'ink' | 'hand' | 'prop'
export type View = 'chart' | 'stands' | 'both'
export type Panel = 'set' | 'people' | 'check' | 'music' | 'notes' | 'versions'

export interface HistoryEntry { show: Show; label: string; at: number }

export interface Doc {
  show: Show
  media: Media
  path: string | null
  /** Names the crash-recovery copy. */
  recoveryId: string
  savedShow: Show | null
  past: HistoryEntry[]
  future: HistoryEntry[]
  /** While something is being dragged: where it started from. */
  gesture: { label: string; base: Show } | null
}

export interface Ui {
  screen: 'start' | 'editor'
  setIndex: number
  /** The playhead, in counts from the top of the show. Fractional while playing or scrubbing. */
  count: number
  playing: boolean
  loop: boolean
  metronome: boolean
  music: boolean
  rate: number
  selection: PerformerId[]
  selectedFormId: Id | null
  selectedMoveId: Id | null
  selectedPropId: Id | null
  tool: Tool
  formKind: FormKind
  view: View
  panel: Panel
  panelOpen: boolean
  show3dCamera: 'director' | 'box' | 'front' | 'field' | 'performer' | 'top' | 'free'
  overlays: {
    labels: boolean
    paths: boolean
    grid: boolean
    /** Faint dots of the previous / next set. */
    ghostPrev: boolean
    ghostNext: boolean
    problems: boolean
    forms: boolean
    names: boolean
    ink: boolean
    stepHeat: boolean
  }
  snap: number
  dialog: null | { kind: string; props?: Record<string, unknown> }
  /** The step of the tour being shown. It floats beside the work and never blocks it, so it is not a dialog. */
  tour: number | null
  toasts: { id: number; text: string; tone: 'info' | 'good' | 'bad'; action?: { label: string; run: () => void } }[]
}

export interface Actions {
  /** One undoable edit. Edits sharing a `merge` key within a second fold into one undo step. */
  apply: (label: string, edit: (show: Show) => Show, opts?: { merge?: string; /** The edit already says what every later set looks like. */ exact?: boolean }) => void
  /** Dragging: begin, preview any number of times from the starting show, then commit once. */
  beginGesture: (label: string) => void
  previewGesture: (edit: (base: Show) => Show) => void
  endGesture: () => void
  cancelGesture: () => void
  undo: () => void
  redo: () => void
  /** Jump to a point in the undo list. Index into past; past.length = now. */
  jumpToHistory: (index: number) => void
  load: (doc: { show: Show; media?: Media; path?: string | null; recoveryId?: string; dirty?: boolean }) => void
  markSaved: (path: string, show: Show) => void
  addMedia: (id: Id, item: Media[string]) => void
  closeShow: () => void

  goToSet: (index: number) => void
  goToCount: (count: number) => void
  select: (ids: PerformerId[], mode?: 'replace' | 'add' | 'toggle' | 'remove') => void
  setUi: (patch: Partial<Ui>) => void
  setOverlay: (patch: Partial<Ui['overlays']>) => void
  toast: (text: string, tone?: 'info' | 'good' | 'bad', action?: { label: string; run: () => void }) => void
  dismissToast: (id: number) => void
}

export type Store = Doc & Ui & Actions

const HISTORY_LIMIT = 500
let mergeKey: string | null = null
let mergeAt = 0
let toastId = 1

const initialUi: Ui = {
  screen: 'start',
  setIndex: 0,
  count: 0,
  playing: false,
  loop: false,
  metronome: false,
  music: true,
  rate: 1,
  selection: [],
  selectedFormId: null,
  selectedMoveId: null,
  selectedPropId: null,
  tool: 'select',
  formKind: 'line',
  view: 'chart',
  panel: 'set',
  panelOpen: true,
  show3dCamera: 'box',
  overlays: { labels: true, paths: true, grid: true, ghostPrev: false, ghostNext: false, problems: true, forms: true, names: false, ink: true, stepHeat: false },
  snap: 1,
  dialog: null,
  tour: null,
  toasts: [],
}

const emptyDoc: Doc = {
  // The editor never renders without a loaded show; the start screen does not read this.
  show: null as unknown as Show,
  media: {},
  path: null,
  recoveryId: '',
  savedShow: null,
  past: [],
  future: [],
  gesture: null,
}

/** Several edits in the undo list may do the same thing, so each names the set it was made in. */
function labelled(label: string, before: Show, after: Show): string {
  if (before.sets.length !== after.sets.length || before.performers !== after.performers) return label
  const first = after.sets.findIndex((s, i) => s !== before.sets[i])
  return first < 0 || (first === 0 && after.sets.every((s, i) => s !== before.sets[i]) && after.sets.length > 1) ? label : `${label} in set ${before.sets[first]!.name}`
}

/** Keeps the playhead, selection and chosen set valid after any change to the show. */
function reconcile(show: Show, ui: Pick<Ui, 'setIndex' | 'count' | 'selection' | 'selectedFormId' | 'selectedMoveId' | 'selectedPropId'>, before?: Show): Partial<Ui> {
  const compiled = compileShow(show)
  let setIndex = ui.setIndex
  const id = before?.sets[ui.setIndex]?.id
  if (id && show.sets[setIndex]?.id !== id) {
    const moved = show.sets.findIndex((s) => s.id === id)
    if (moved >= 0) setIndex = moved
  }
  setIndex = Math.max(0, Math.min(show.sets.length - 1, setIndex))
  const span = compiled.spans[setIndex]!
  const oldSpan = before ? compileShow(before).spans[ui.setIndex] : undefined
  const wasParked = !oldSpan || Math.abs(ui.count - oldSpan.arrive) < 1e-6
  const count = wasParked ? span.arrive : Math.max(0, Math.min(compiled.total, ui.count))
  const set = show.sets[setIndex]!
  return {
    setIndex,
    count,
    selection: ui.selection.every((p) => compiled.indexOf.has(p)) ? ui.selection : ui.selection.filter((p) => compiled.indexOf.has(p)),
    selectedFormId: set.forms.some((f) => f.id === ui.selectedFormId) ? ui.selectedFormId : null,
    selectedMoveId: set.moves.some((m) => m.id === ui.selectedMoveId) ? ui.selectedMoveId : null,
    selectedPropId: show.props.some((p) => p.id === ui.selectedPropId) ? ui.selectedPropId : null,
  }
}

export const useStore = create<Store>((set, get) => ({
  ...emptyDoc,
  ...initialUi,

  apply: (label, edit, opts) => {
    // An edit from the keyboard in the middle of a drag comes after the drag, not instead of it.
    get().endGesture()
    const s = get()
    const edited = edit(s.show)
    if (edited === s.show) return
    const show = opts?.exact ? edited : carryOn(s.show, edited)
    const now = Date.now()
    const merges = !!opts?.merge && opts.merge === mergeKey && now - mergeAt < 1000 && s.past.length > 0
    mergeKey = opts?.merge ?? null
    mergeAt = now
    const past = merges ? s.past : [...s.past.slice(-HISTORY_LIMIT + 1), { show: s.show, label: opts?.exact ? label : labelled(label, s.show, show), at: now }]
    set({ show, past, future: [], ...reconcile(show, s, s.show) })
  },
  beginGesture: (label) => set((s) => ({ gesture: { label, base: s.show } })),
  previewGesture: (edit) => {
    const s = get()
    if (!s.gesture) return
    const show = carryOn(s.gesture.base, edit(s.gesture.base))
    if (show !== s.show) set({ show, ...reconcile(show, s, s.show) })
  },
  endGesture: () => {
    const s = get()
    const g = s.gesture
    if (!g) return
    mergeKey = null
    if (g.base === s.show) set({ gesture: null })
    else set({ gesture: null, future: [], past: [...s.past.slice(-HISTORY_LIMIT + 1), { show: g.base, label: labelled(g.label, g.base, s.show), at: Date.now() }] })
  },
  cancelGesture: () => {
    const s = get()
    if (s.gesture) set({ gesture: null, show: s.gesture.base, ...reconcile(s.gesture.base, s, s.show) })
  },
  undo: () => {
    const s = get()
    if (s.gesture) return s.cancelGesture()
    const last = s.past.at(-1)
    if (!last) return
    mergeKey = null
    set({
      show: last.show,
      past: s.past.slice(0, -1),
      future: [{ show: s.show, label: last.label, at: last.at }, ...s.future],
      ...reconcile(last.show, s, s.show),
    })
  },
  redo: () => {
    const s = get()
    const next = s.future[0]
    if (!next || s.gesture) return
    mergeKey = null
    set({
      show: next.show,
      future: s.future.slice(1),
      past: [...s.past, { show: s.show, label: next.label, at: next.at }],
      ...reconcile(next.show, s, s.show),
    })
  },
  jumpToHistory: (index) => {
    let guard = 0
    while (get().past.length > index && guard++ < 1000) get().undo()
    while (get().past.length < index && get().future.length && guard++ < 1000) get().redo()
  },
  load: ({ show, media = {}, path = null, recoveryId, dirty = false }) => {
    mergeKey = null
    const { overlays, snap, metronome, music, view, panelOpen } = get()
    set({
      ...initialUi,
      overlays, snap, metronome, music, view, panelOpen,
      show,
      media,
      path,
      recoveryId: recoveryId ?? crypto.randomUUID(),
      savedShow: dirty ? null : show,
      past: [],
      future: [],
      gesture: null,
      screen: 'editor',
    })
  },
  markSaved: (path, show) => set({ path, savedShow: show }),
  addMedia: (id, item) => set((s) => ({ media: { ...s.media, [id]: item } })),
  closeShow: () => set({ ...emptyDoc, screen: 'start', playing: false, selection: [], dialog: null, tour: null }),

  goToSet: (index) => {
    get().endGesture()
    const s = get()
    const compiled = compileShow(s.show)
    const setIndex = Math.max(0, Math.min(s.show.sets.length - 1, index))
    set({ setIndex, count: compiled.spans[setIndex]!.arrive, playing: false, ...(setIndex !== s.setIndex ? { selectedFormId: null, selectedMoveId: null } : {}) })
  },
  goToCount: (count) => {
    get().endGesture()
    const s = get()
    const compiled = compileShow(s.show)
    const c = Math.max(0, Math.min(compiled.total, count))
    // Exactly on an arrival, stay with the set just reached instead of the next one.
    const parked = compiled.spans.findIndex((sp) => Math.abs(sp.arrive - c) < 1e-6)
    set({ count: c, setIndex: parked >= 0 ? parked : setIndexAt(compiled.spans, c) })
  },
  select: (ids, mode = 'replace') =>
    set((s) => {
      if (mode === 'replace') return { selection: ids, selectedFormId: null, selectedMoveId: null, selectedPropId: null }
      const have = new Set(s.selection)
      if (mode === 'add') return { selection: [...s.selection, ...ids.filter((i) => !have.has(i))] }
      if (mode === 'remove') {
        const drop = new Set(ids)
        return { selection: s.selection.filter((i) => !drop.has(i)) }
      }
      const flip = new Set(ids)
      return { selection: [...s.selection.filter((i) => !flip.has(i)), ...ids.filter((i) => !have.has(i))] }
    }),
  setUi: (patch) => set(patch),
  setOverlay: (patch) => set((s) => ({ overlays: { ...s.overlays, ...patch } })),
  toast: (text, tone = 'info', action) => {
    const id = toastId++
    set((s) => ({ toasts: [...s.toasts.filter((t) => t.text !== text).slice(-3), { id, text, tone, action }] }))
    // Bad news stays until someone has dealt with it.
    if (tone !== 'bad') setTimeout(() => get().dismissToast(id), action ? 9000 : 4500)
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}))

export const isDirty = (s: Doc): boolean => !!s.show && s.show !== s.savedShow

/** Standing on a set (editable directly) or somewhere inside a move (dragging adds a stop on that count). */
export const atSet = (s: Pick<Store, 'show' | 'setIndex' | 'count'>): boolean => {
  const span = compileShow(s.show).spans[s.setIndex]
  return !!span && s.count >= span.arrive - 1e-6 && s.count <= span.end + 1e-6
}

export type { Pt }
