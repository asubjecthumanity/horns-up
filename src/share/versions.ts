/** Versions: a record of what was handed out, so the next hand-out can carry only the differences. */
import type { Revision, Show } from '@core/types'
import { longDate } from './phrases'

const known = new WeakMap<Show, Revision | null>()
/** The latest version, if nothing has changed since it was kept. */
export function sameDrill(show: Show): Revision | null {
  let same = known.get(show)
  if (same === undefined) {
    const last = show.revisions.at(-1)
    // A show read back from a file has equal drill in separate objects.
    const equal = last && ((last.sets === show.sets && last.performers === show.performers) || JSON.stringify([last.sets, last.performers]) === JSON.stringify([show.sets, show.performers]))
    known.set(show, (same = equal ? last : null))
  }
  return same
}

/** One more than the highest numbered version. */
export function suggestVersion(show: Show): string {
  const numbers = show.revisions.map((r) => Number(/^Version (\d+)$/.exec(r.name)?.[1] ?? 0))
  return `Version ${Math.max(show.revisions.length, ...numbers) + 1}`
}

/** Printed on every sheet: which version, and when. */
export function stampOf(show: Show, keeping: string | null, now = new Date()): string {
  const same = sameDrill(show)
  if (same) return `${same.name}, ${longDate(new Date(same.date))}`
  return [keeping?.trim(), longDate(now)].filter(Boolean).join(', ')
}
