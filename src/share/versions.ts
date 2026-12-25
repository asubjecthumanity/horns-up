/** Versions: a record of what was handed out, so the next hand-out can carry only the differences. */
import type { Revision, Show } from '@core/types'
import { longDate } from './phrases'

/** Nothing at all is different, not even what no sheet shows. A show read back from a file has equal drill in separate objects. */
export const isSame = (show: Show, r: Revision): boolean =>
  (r.sets === show.sets && r.performers === show.performers && r.field === show.field) || JSON.stringify([r.field, r.performers, r.sets]) === JSON.stringify([show.field, show.performers, show.sets])

const known = new WeakMap<Show, Revision | null>()
/** The latest version, if nothing has changed since it was kept. */
export function sameDrill(show: Show): Revision | null {
  let same = known.get(show)
  if (same === undefined) {
    const last = show.revisions.at(-1)
    known.set(show, (same = last && isSame(show, last) ? last : null))
  }
  return same
}

/** One more than the highest numbered version. */
export function suggestVersion(show: Show): string {
  const numbers = show.revisions.map((r) => Number(/^Version (\d+)$/.exec(r.name)?.[1] ?? 0))
  return `Version ${Math.max(show.revisions.length, ...numbers) + 1}`
}

/** "Version 2, Sep 5, 2026". A name that already says the day, like "Handed out Sep 5", is only told the year. */
export function dated(name: string, date: Date): string {
  const long = longDate(date)
  const [month, day, year] = long.split(/,? /) as [string, string, string]
  const said = new RegExp(`\\b(${month} ${day}|${day} ${month})\\b(,? ${year})?`)
  return !name ? long : said.test(name) ? name.replace(said, long) : `${name}, ${long}`
}

/** Printed on every sheet: which version, and when. */
export function stampOf(show: Show, keeping: string | null, now = new Date()): string {
  const same = sameDrill(show)
  return same ? dated(same.name, new Date(same.date)) : dated(keeping?.trim() ?? '', now)
}
