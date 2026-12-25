/** The tour: one real thing to do at a time, on the sample show, and how to tell it has been done. */
import { findProblems } from '@core/checks'
import { compileShow } from '@core/motion'
import type { Form, Show } from '@core/types'
import { chartCamera } from '@app/chart/camera'
import { atSet, useStore, type Store } from '@app/state/store'

/** The card that offers the tour, and the first real step. */
export const TOUR_WELCOME = 0
export const TOUR_START = 1

export interface TourStep {
  title: string
  body: (s: Store) => string
  /** Said once it is done. */
  done: string
  /** Puts the app where the step makes sense. */
  begin?: (s: Store) => void
  /** What the card points at, in window pixels. Looked up again and again, because things move. */
  target: () => DOMRect | null
  /** Beside the target, or parked over the side panel while the work happens on the chart. */
  card: 'beside' | 'aside'
  /** Something bigger around the target that the card must not cover either. */
  clear?: () => DOMRect | null
  /** `start` is the app as it was when the step began. */
  isDone: (s: Store, start: Store) => boolean
}

const box = (selector: string) => (): DOMRect | null => document.querySelector(selector)?.getBoundingClientRect() ?? null

const trumpets = (show: Show): string[] => {
  const section = show.sections.find((x) => x.code === 'T')
  return show.performers.filter((p) => p.sectionId === section?.id).map((p) => p.id)
}
const arcs = (show: Show): Form[] => show.sets.flatMap((set) => set.forms.filter((f) => f.kind === 'arc'))
const stops = (show: Show): number =>
  show.sets.reduce((n, set) => n + set.moves.reduce((m, move) => m + (move.kind === 'waypoints' ? Object.values(move.stops).flat().length : 0), 0), 0)

/** The middle handle of the arc being looked at. */
function handleBox(): DOMRect | null {
  const s = useStore.getState()
  const arc = s.show.sets[s.setIndex]?.forms.find((f) => f.id === s.selectedFormId && f.kind === 'arc') ?? s.show.sets[s.setIndex]?.forms.findLast((f) => f.kind === 'arc')
  const chart = document.querySelector('.stage canvas')?.getBoundingClientRect()
  if (!arc || !chart) return null
  const p = chartCamera.toScreen(arc.points[1]!)
  return new DOMRect(chart.left + p.x - 9, chart.top + p.y - 9, 18, 18)
}

/** The set the arc is drawn on: the lamp, with room in front of the band. */
const LAMP = 3

export const TOUR_STEPS: TourStep[] = [
  {
    title: 'Watch it march',
    body: () => 'Press Space to play. Everyone moves in time with the music.',
    done: 'Space again stops it, whenever you have seen enough.',
    begin: (s) => s.goToSet(LAMP - 1),
    target: box('.now-play'),
    clear: box('.track-dock'),
    card: 'beside',
    isDone: (s) => s.playing,
  },
  {
    title: 'Go to a set',
    body: () => 'Each block down here is a set. Click one to see the picture it makes. Page Up and Page Down step through them.',
    done: 'That is where everyone stands at the end of that move.',
    begin: (s) => s.setUi({ playing: false }),
    target: box('.track .strip'),
    card: 'beside',
    isDone: (s, start) => !s.playing && atSet(s) && s.setIndex !== start.setIndex,
  },
  {
    title: 'Choose the trumpets',
    body: () => 'Click Trumpet in this list. On the chart you can also drag a box around people, or double-click one of them to take the whole shape.',
    done: 'All twelve are ringed on the chart.',
    begin: (s) => {
      if (s.view === 'stands') s.setUi({ view: 'chart' })
      s.setUi({ panel: 'people', panelOpen: true, tool: 'select' })
      s.goToSet(LAMP)
      s.select([])
    },
    target: box('.pp-group[aria-label="Trumpet"] header'),
    card: 'beside',
    isDone: (s) => {
      const want = trumpets(s.show)
      return s.selection.length === want.length && want.every((id) => s.selection.includes(id))
    },
  },
  {
    title: 'Draw an arc',
    body: () => 'Press A for the arc tool. Then drag from left to right across the open field in front of the band.',
    done: 'The trumpets spread along it, and each took the shortest walk there.',
    begin: (s) => {
      if (s.view === 'stands') s.setUi({ view: 'chart' })
      if (!atSet(s)) s.goToSet(s.setIndex)
      if (s.selection.length < 2) s.select(trumpets(s.show))
    },
    target: box('.tool-rail [aria-label="Arc"]'),
    card: 'aside',
    isDone: (s, start) => !s.gesture && arcs(s.show).length > 0 && arcs(s.show).some((f) => !arcs(start.show).some((g) => g.id === f.id)),
  },
  {
    title: 'Bend it',
    body: () => 'Drag the round handle in the middle of the arc.',
    done: 'The shape stays alive. Move a handle at any time and the spacing keeps itself even.',
    begin: (s) => s.setUi({ tool: 'select' }),
    target: handleBox,
    card: 'aside',
    isDone: (s, start) => !s.gesture && arcs(s.show).some((f) => {
      const was = arcs(start.show).find((g) => g.id === f.id)
      return !!was && JSON.stringify(was.points) !== JSON.stringify(f.points)
    }),
  },
  {
    title: 'Shape the move',
    body: () => 'The playhead is now halfway into this set. Drag anyone, and they will hit that spot on that count.',
    done: 'That is a stop. Play the move, and they go through it.',
    begin: (s) => {
      const { spans } = compileShow(s.show)
      const i = Math.max(1, s.setIndex)
      s.setUi({ tool: 'select', playing: false, ...(s.view === 'stands' && { view: 'chart' as const }) })
      s.select([])
      s.goToCount(Math.round((spans[i]!.start + spans[i]!.arrive) / 2))
    },
    target: () => null,
    card: 'aside',
    isDone: (s, start) => !s.gesture && stops(s.show) > stops(start.show),
  },
  {
    title: 'Check it can be marched',
    body: (s) => findProblems(s.show).length
      ? 'Open Check and click one of the problems. It takes you to the people and the count, and offers repairs.'
      : 'Open Check. Steps that are too big and people who would collide are listed here as you write.',
    done: 'Anything you did on purpose can be marked as meant.',
    begin: (s) => {
      s.select([])
      if (!s.panelOpen) s.setUi({ panelOpen: true })
      if (s.panel === 'check') s.setUi({ panel: 'set' })
    },
    target: () => (useStore.getState().panel === 'check' ? box('.side-panel .sp-problem')() : null) ?? box('#sp-tab-check')(),
    card: 'beside',
    isDone: (s) => s.panel === 'check' && s.panelOpen && (s.selection.length > 0 || !findProblems(s.show).length),
  },
  {
    title: 'See it from the stands',
    body: () => 'Click Stands to sit in the audience.',
    done: 'Drag to look around, or pick a seat. Chart brings the drawing back.',
    begin: (s) => s.view !== 'chart' && s.setUi({ view: 'chart' }),
    target: box('.title-bar [role="radiogroup"]'),
    card: 'beside',
    isDone: (s) => s.view !== 'chart',
  },
  {
    title: 'Give it to the band',
    body: () => 'Click Send to performers. Everyone gets their own dots, on paper or on their phone.',
    done: 'Close that window when you have looked around.',
    target: () => [...document.querySelectorAll('.title-right .btn')].find((b) => b.textContent === 'Send to performers')?.getBoundingClientRect() ?? null,
    card: 'beside',
    isDone: (s) => s.dialog?.kind === 'share',
  },
]
