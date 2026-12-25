/** What the panels do to the show and the chart. */
import { useEffect, useMemo, useState } from 'react'
import { findProblems, type Problem } from '@core/checks'
import { compileShow } from '@core/motion'
import type { PerformerId, Show } from '@core/types'
import { chartCamera } from '@app/chart/camera'
import { atSet, useStore } from '@app/state/store'

type Change = (show: Show, index: number) => Show

/** One undoable edit to the set on screen. `merge` folds quick repeats, like held-down arrows, into one undo. */
export function edit(label: string, change: Change, merge?: string): void {
  const s = useStore.getState()
  s.apply(label, (show) => change(show, s.setIndex), merge ? { merge } : undefined)
}

/** The same for edits to where people stand: parks the playhead on the set first, so the chart shows the result. */
export function editSpots(label: string, change: Change, merge?: string): void {
  const s = useStore.getState()
  if (!atSet(s)) s.goToSet(s.setIndex)
  edit(label, change, merge)
}

/** Selects people, goes to a count, and brings them into view. */
export function focusOn(ids: PerformerId[], count?: number): void {
  const s = useStore.getState()
  if (s.playing) s.setUi({ playing: false })
  if (count !== undefined) s.goToCount(count)
  s.select(ids)
  if (s.view === 'stands') s.setUi({ view: 'both' })
  const c = compileShow(s.show)
  const at = useStore.getState().count
  chartCamera.frame(ids.filter((id) => c.indexOf.has(id)).map((id) => c.at(id, at)))
}

/** The moment a problem happens. A move's very first instant belongs to the set before it, so step just inside. */
export function goToProblem(show: Show, p: Problem): void {
  const start = compileShow(show).spans[p.setIndex]!.start
  focusOn(p.performerIds, p.setIndex > 0 ? Math.max(p.count, start + 0.05) : p.count)
}

/**
 * The show once editing pauses. Checking every set is too much to redo on each frame of a drag, so anything that looks
 * at the whole show waits for this.
 */
export function useSettledShow(wait = 120): Show {
  const [show, setShow] = useState(() => useStore.getState().show)
  useEffect(() => {
    let timer = 0
    const stop = useStore.subscribe((s, before) => {
      if ((s.show === before.show && s.gesture === before.gesture) || !s.show) return
      window.clearTimeout(timer)
      if (!s.gesture) timer = window.setTimeout(() => setShow(useStore.getState().show ?? s.show), s.show.id === before.show?.id ? wait : 0)
    })
    return () => {
      window.clearTimeout(timer)
      stop()
    }
  }, [wait])
  return show
}

export function useProblems(): { show: Show; problems: Problem[] } {
  const show = useSettledShow()
  return { show, problems: useMemo(() => findProblems(show), [show]) }
}
