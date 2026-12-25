import { newShow, SECTION_LIBRARY } from '@core/create'
import * as ops from '@core/ops'
import type { Show } from '@core/types'

/** A show with one trumpet section of n people in a row, 2 steps apart from (0, 20). */
export function showWith(n: number): { show: Show; ids: string[] } {
  let show = ops.addSection(newShow(), { ...SECTION_LIBRARY[6]!, id: 'tpt' })
  const r = ops.addPerformers(show, 'tpt', n, { x: 0, y: 20 })
  show = r.show
  return { show, ids: r.ids }
}
