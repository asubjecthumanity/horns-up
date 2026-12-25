/** Everything the menus, keyboard and buttons can do, by name. Ids match main/menu.ts. */
import { reassignSet } from '@core/assign'
import { centroid } from '@core/geometry'
import { findForms } from '@core/import/recognize'
import * as ops from '@core/ops'
import { coverAndDress } from '@core/tidy'
import type { PerformerId, Pt } from '@core/types'
import { plural } from '@core/words'
import { chartCamera } from '@app/chart/camera'
import { closeShow, openShow, saveShow, settleUnsaved } from './documents'
import { atSet, useStore, type Panel } from './store'
import { undoThis } from './undo'

const get = useStore.getState
const openDialog = (kind: string, props?: Record<string, unknown>): void => get().setUi({ dialog: { kind, props } })
const openPanel = (panel: Panel): void => get().setUi({ panel, panelOpen: true })

/** Runs an edit on the selected people in the current set, or explains what is missing. */
function onSelection(label: string, edit: (show: ReturnType<typeof get>['show'], index: number, ids: PerformerId[]) => ReturnType<typeof get>['show'], least = 1, merge?: string): void {
  const s = get()
  if (s.selection.length < least) {
    s.toast(least === 1 ? 'Select performers first.' : `Select at least ${least} performers first.`)
    return
  }
  if (!atSet(s)) s.goToSet(s.setIndex)
  s.apply(label, (show) => edit(show, get().setIndex, s.selection), { merge })
}

const spotsOf = (ids: PerformerId[]): Pt[] => {
  const s = get()
  return ids.map((id) => s.show.sets[s.setIndex]!.positions[id]!)
}

/** Evens out gaps along the direction the group runs, keeping the two ends where they are. */
function spreadEvenly(): void {
  onSelection('Spread evenly', (show, i, ids) => {
    const set = show.sets[i]!
    const pts = spotsOf(ids)
    const c = centroid(pts)
    let xx = 0
    let xy = 0
    let yy = 0
    for (const p of pts) {
      xx += (p.x - c.x) ** 2
      xy += (p.x - c.x) * (p.y - c.y)
      yy += (p.y - c.y) ** 2
    }
    const angle = 0.5 * Math.atan2(2 * xy, xx - yy)
    const along = (p: Pt): number => p.x * Math.cos(angle) + p.y * Math.sin(angle)
    const order = ids.slice().sort((a, b) => along(set.positions[a]!) - along(set.positions[b]!))
    const a = set.positions[order[0]!]!
    const b = set.positions[order.at(-1)!]!
    return ops.setPositions(show, i, Object.fromEntries(order.map((id, k) => {
      const t = k / (order.length - 1)
      return [id, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }]
    })))
  }, 3)
}

const align = (axis: 'x' | 'y'): void =>
  onSelection('Line up', (show, i, ids) => {
    const mean = centroid(spotsOf(ids))[axis]
    const at = Math.round(mean * 4) / 4
    return ops.setPositions(show, i, Object.fromEntries(ids.map((id) => [id, { ...show.sets[i]!.positions[id]!, [axis]: at }])))
  }, 2)

export function nudge(dx: number, dy: number): void {
  onSelection('Move', (show, i, ids) => ops.nudge(show, i, ids, dx, dy), 1, 'nudge')
}

export const COMMANDS: Record<string, () => void> = {
  'file.new': () => void settleUnsaved().then((ok) => ok && openDialog('newShow')),
  'file.open': () => void openShow(),
  'file.import': () => openDialog('import'),
  'file.save': () => void saveShow().then((ok) => ok && get().toast('Saved', 'good')),
  'file.saveAs': () => void saveShow(true).then((ok) => ok && get().toast('Saved', 'good')),
  'file.versions': () => openPanel('versions'),
  'file.export': () => openDialog('export'),
  'file.share': () => openDialog('share'),
  'file.settings': () => openDialog('settings'),
  'file.close': () => void closeShow(),

  'edit.undo': () => get().undo(),
  'edit.redo': () => get().redo(),
  'edit.selectAll': () => get().select(get().show.performers.map((p) => p.id)),
  'edit.selectSection': () => {
    const s = get()
    const sections = new Set(s.show.performers.filter((p) => s.selection.includes(p.id)).map((p) => p.sectionId))
    s.select(s.show.performers.filter((p) => sections.has(p.sectionId)).map((p) => p.id))
  },
  'edit.invert': () => {
    const s = get()
    const have = new Set(s.selection)
    s.select(s.show.performers.filter((p) => !have.has(p.id)).map((p) => p.id))
  },
  'edit.find': () => openDialog('find'),

  'set.add': () => {
    const s = get()
    s.apply('Add set', (show) => ops.addSet(show, s.setIndex, s.show.sets[s.setIndex]!.counts || 16))
    get().goToSet(s.setIndex + 1)
  },
  'set.split': () => {
    const s = get()
    const start = s.show.sets.slice(0, s.setIndex).reduce((n, x) => n + x.counts + x.hold, 0)
    const set = s.show.sets[s.setIndex]!
    const at = Math.round(s.count - start)
    if (s.setIndex === 0 || at <= 0 || at >= set.counts) {
      if (s.setIndex > 0 && set.counts > 1) {
        s.apply('Split move', (show) => ops.splitSet(show, s.setIndex, Math.round(set.counts / 2)))
        return get().goToSet(s.setIndex)
      }
      return s.toast('Move the playhead to a count inside a move, then split there.')
    }
    s.apply('Split move', (show) => ops.splitSet(show, s.setIndex, at))
    get().goToSet(s.setIndex)
  },
  'set.delete': () => {
    const s = get()
    if (s.show.sets.length < 2) return s.toast('A show needs at least one set.')
    const name = s.show.sets[s.setIndex]!.name
    s.apply('Delete set', (show) => ops.deleteSet(show, s.setIndex))
    get().goToSet(Math.min(s.setIndex, get().show.sets.length - 1))
    get().toast(`Deleted set ${name}`, 'info', undoThis())
  },
  'set.next': () => get().goToSet(get().setIndex + 1),
  // From the middle of a move this lands on the set the move started from.
  'set.prev': () => get().goToSet(get().setIndex - 1),
  'set.renumber': () => get().apply('Renumber sets', ops.renumberSets),

  'arrange.snap': () => onSelection('Snap to grid', (show, i, ids) => ops.snapSelection(show, i, ids, get().snap || 1)),
  'arrange.cover': () => onSelection('Cover and dress', (show, i, ids) => coverAndDress(show, i, ids), 2),
  'arrange.distribute': spreadEvenly,
  'arrange.alignX': () => align('x'),
  'arrange.alignY': () => align('y'),
  'arrange.mirror': () => onSelection('Mirror', (show, i, ids) => ops.mirrorSelection(show, i, ids)),
  'arrange.rotateRight': () => onSelection('Turn', (show, i, ids) => ops.rotateSelection(show, i, ids, 90), 2),
  'arrange.rotateLeft': () => onSelection('Turn', (show, i, ids) => ops.rotateSelection(show, i, ids, -90), 2),
  'arrange.swap': () => {
    const s = get()
    if (s.selection.length !== 2) return s.toast('Select exactly two performers to swap them.')
    s.apply('Swap', (show) => ops.swapPerformers(show, s.setIndex, s.selection[0]!, s.selection[1]!, false))
  },
  'arrange.assign': () => {
    const s = get()
    if (s.setIndex === 0) return s.toast('The opening set has no move into it. Go to a later set.')
    const ids = s.selection.length > 1 ? s.selection : s.show.performers.map((p) => p.id)
    const before = s.show
    s.apply('Find the easiest paths', (show) => reassignSet(show, s.setIndex, ids, { mode: 'easy', withinSections: true }))
    get().toast(get().show === before ? 'Everyone already has the shortest path.' : 'Reassigned within each section. The picture is unchanged.', 'good')
  },
  'arrange.findForms': () => {
    const s = get()
    const { show, found } = findForms(s.show, s.setIndex, s.selection.length > 1 ? s.selection : undefined)
    if (!found.length) return s.toast('No clear line, arc or block of loose performers was found here.')
    s.apply('Find lines, arcs and blocks', () => show)
    get().toast(`Found ${plural(found.length, 'shape')}. Click an outline to change one.`, 'good')
  },
  'arrange.releaseForm': () => {
    const s = get()
    if (!s.selectedFormId) return s.toast('Click a form’s outline first.')
    s.apply('Release form', (show) => ops.releaseForm(show, s.setIndex, s.selectedFormId!))
  },

  'view.chart': () => get().setUi({ view: 'chart' }),
  'view.stands': () => get().setUi({ view: 'stands' }),
  'view.both': () => get().setUi({ view: 'both' }),
  'view.fit': () => chartCamera.fit(),
  'view.zoomIn': () => chartCamera.zoomBy(1.25),
  'view.zoomOut': () => chartCamera.zoomBy(0.8),
  'view.labels': () => get().setOverlay({ labels: !get().overlays.labels }),
  'view.paths': () => get().setOverlay({ paths: !get().overlays.paths }),
  'view.ghostPrev': () => get().setOverlay({ ghostPrev: !get().overlays.ghostPrev }),
  'view.ghostNext': () => get().setOverlay({ ghostNext: !get().overlays.ghostNext }),
  'view.countSheet': () => openDialog('countSheet'),
  'view.rehearsal': () => openDialog('rehearsal'),

  'play.toggle': () => {
    const s = get()
    if (!s.playing && s.count >= ops.setSpans(s.show.sets).at(-1)!.end - 1e-6) s.goToCount(0)
    get().setUi({ playing: !s.playing })
  },
  'play.start': () => get().goToSet(0),

  'help.tour': () => openDialog('sample', { tour: true }),
  'help.manual': () => openDialog('manual'),
  'help.keys': () => openDialog('keys'),
  'help.sample': () => openDialog('sample'),
}

/** Commands that make sense on the start screen, before any show is open. */
const ALWAYS = new Set(['file.new', 'file.open', 'file.import', 'help.sample', 'help.keys', 'help.manual', 'help.tour'])

export function run(command: string): void {
  if (get().screen !== 'editor' && !ALWAYS.has(command)) return
  COMMANDS[command]?.()
}

/** Spots copied from one set, waiting to be pasted into another. Kept in the window, not the system clipboard. */
let copied: { from: string; spots: Record<PerformerId, Pt>; facings: Record<PerformerId, number> } | null = null

function copySpots(): boolean {
  const s = get()
  if (!s.selection.length) return false
  const set = s.show.sets[s.setIndex]!
  copied = {
    from: set.name,
    spots: Object.fromEntries(s.selection.map((id) => [id, set.positions[id]!])),
    facings: Object.fromEntries(s.selection.map((id) => [id, set.facings[id] ?? 0])),
  }
  s.toast(`Copied ${s.selection.length === 1 ? 'one spot' : `${s.selection.length} spots`} from set ${set.name}. Go to another set and paste.`)
  return true
}

function pasteSpots(): boolean {
  const s = get()
  if (!copied) return false
  const { from, spots, facings } = copied
  const ids = Object.keys(spots).filter((id) => s.show.sets[s.setIndex]!.positions[id])
  if (!ids.length) return false
  if (!atSet(s)) s.goToSet(s.setIndex)
  s.apply(`Paste spots from set ${from}`, (show) =>
    ids.reduce((sh, id) => ops.setFacing(sh, s.setIndex, [id], facings[id]!), ops.setPositions(show, s.setIndex, Object.fromEntries(ids.map((id) => [id, spots[id]!])))),
  )
  s.select(ids)
  return true
}

const typing = (): boolean => {
  const el = document.activeElement
  return el instanceof HTMLInputElement ? !['checkbox', 'radio', 'range', 'color', 'button'].includes(el.type) : el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable)
}

export const TOOL_KEYS: Record<string, () => void> = {
  v: () => get().setUi({ tool: 'select' }),
  h: () => get().setUi({ tool: 'hand' }),
  l: () => get().setUi({ tool: 'form', formKind: 'line' }),
  a: () => get().setUi({ tool: 'form', formKind: 'arc' }),
  c: () => get().setUi({ tool: 'form', formKind: 'curve' }),
  o: () => get().setUi({ tool: 'form', formKind: 'circle' }),
  b: () => get().setUi({ tool: 'form', formKind: 'block' }),
  f: () => get().setUi({ tool: 'follow' }),
  g: () => get().setUi({ tool: 'gate' }),
  m: () => get().setUi({ tool: 'measure' }),
  p: () => get().setUi({ tool: 'ink' }),
}

export function startCommandServices(): () => void {
  // Asked when the focus arrives: once any key is down, a clicked button counts as :focus-visible too.
  let tabbedTo: EventTarget | null = null
  const onFocus = (e: FocusEvent): void => {
    tabbedTo = (e.target as HTMLElement).matches('button:focus-visible') ? e.target : null
  }
  const onKey = (e: KeyboardEvent): void => {
    const s = get()
    if (s.screen !== 'editor' || typing() || s.dialog || document.querySelector('dialog[open], .pop')) return
    const plain = !e.metaKey && !e.ctrlKey && !e.altKey
    // Buttons keep Space and Enter for themselves only when reached by keyboard.
    if (e.key === ' ' && plain && (!tabbedTo || document.activeElement !== tabbedTo)) {
      e.preventDefault()
      return COMMANDS['play.toggle']!()
    }
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }
    const dir = arrows[e.key]
    if (dir && !e.metaKey && !e.ctrlKey && !(document.activeElement as HTMLElement | null)?.closest('[role="radiogroup"], [role="slider"], [role="listbox"], .pop')) {
      e.preventDefault()
      if (s.selection.length && !e.altKey) {
        const by = e.shiftKey ? 4 : s.snap > 0 ? s.snap : 0.25
        return nudge(dir[0] * by, dir[1] * by)
      }
      // With nobody selected (or Alt held) the arrows walk through counts and sets.
      if (dir[0]) return s.goToCount(Math.round(s.count) + dir[0])
      return COMMANDS[dir[1] > 0 ? 'set.prev' : 'set.next']!()
    }
    if (!plain) return
    if (e.key === 'Home') return s.goToSet(0)
    if (e.key === 'End') return s.goToSet(s.show.sets.length - 1)
    const tool = TOOL_KEYS[e.key.toLowerCase()]
    if (tool && !e.shiftKey) {
      e.preventDefault()
      tool()
    }
  }
  // Alt held during a drag means "ignore the grid". Letting go of it must not open the Windows menu bar.
  let altInHand = false
  const onDown = (e: PointerEvent): void => void (altInHand = e.altKey)
  const onAlt = (e: KeyboardEvent): void => {
    if (e.key !== 'Alt') return
    if (e.type === 'keydown') altInHand ||= document.querySelector('.chart-canvas:active') !== null
    if (altInHand) e.preventDefault()
    if (e.type === 'keyup') altInHand = false
  }
  // Copy and paste arrive from the Edit menu as clipboard events, so text fields keep working untouched.
  const onCopy = (e: ClipboardEvent): void => {
    if (get().screen === 'editor' && !typing() && !document.querySelector('dialog[open]') && !window.getSelection()?.toString() && copySpots()) e.preventDefault()
  }
  const onPaste = (e: ClipboardEvent): void => {
    if (get().screen === 'editor' && !typing() && !document.querySelector('dialog[open]') && pasteSpots()) e.preventDefault()
  }
  document.addEventListener('copy', onCopy)
  document.addEventListener('paste', onPaste)
  window.addEventListener('keydown', onKey)
  window.addEventListener('pointerdown', onDown, true)
  window.addEventListener('keydown', onAlt)
  window.addEventListener('keyup', onAlt)
  document.addEventListener('focusin', onFocus)
  const stopMenu = window.desk.onMenu((command) => {
    // While someone is typing, undo and select-all belong to the text.
    if (typing() && ['edit.undo', 'edit.redo', 'edit.selectAll'].includes(command)) {
      document.execCommand(command === 'edit.undo' ? 'undo' : command === 'edit.redo' ? 'redo' : 'selectAll')
      return
    }
    if (get().dialog && !command.startsWith('help.')) return
    run(command)
  })
  return () => {
    document.removeEventListener('copy', onCopy)
    document.removeEventListener('paste', onPaste)
    window.removeEventListener('keydown', onKey)
    window.removeEventListener('pointerdown', onDown, true)
    window.removeEventListener('keydown', onAlt)
    window.removeEventListener('keyup', onAlt)
    document.removeEventListener('focusin', onFocus)
    stopMenu()
  }
}
