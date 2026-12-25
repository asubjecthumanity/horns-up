import { describe, expect, it } from 'vitest'
import { zipSync } from 'fflate'
import { findProblems } from '@core/checks'
import { formOutline, formSpots } from '@core/forms'
import { compileShow } from '@core/motion'
import { countToTime } from '@core/music'
import { packShow, unpackShow } from '@core/package'
import { repairShow } from '@core/repair'
import { sampleShow } from '@core/sample/show'
import type { Show } from '@core/types'
import { showWith } from './helpers'

/** Does with a show what every screen does: plays it, checks it, draws its shapes. Throws or finds NaN when it is broken. */
function use(show: Show): void {
  const c = compileShow(show)
  for (let k = 0; k <= c.total; k += 7) for (const v of c.frame(k)) expect(Number.isFinite(v)).toBe(true)
  findProblems(show)
  for (const set of show.sets) for (const f of set.forms) {
    formSpots(f)
    formOutline(f)
  }
  expect(Number.isFinite(countToTime(show.music, c.total))).toBe(true)
  expect(show.sets.length).toBeGreaterThan(0)
  expect([typeof show.limits.clearance, typeof show.uniform.jacket, Array.isArray(show.field.hashes)]).toEqual(['number', 'string', true])
}

/** The same numbers every run. */
function dice(seed: number): () => number {
  let s = seed
  return () => (s = (s * 16807) % 2147483647) / 2147483647
}

describe('opening a damaged show', () => {
  it('changes nothing in a sound one', () => {
    const show = sampleShow()
    expect(repairShow(JSON.parse(JSON.stringify(show)))).toEqual(JSON.parse(JSON.stringify(show)))
  })
  it('fills in whatever is missing', () => {
    for (const key of ['music', 'limits', 'uniform', 'sections', 'field', 'props', 'revisions', 'notes', 'title', 'id']) {
      const raw = JSON.parse(JSON.stringify(showWith(6).show)) as Record<string, unknown>
      delete raw[key]
      use(repairShow(raw)!)
    }
    const empty = repairShow({ ...showWith(6).show, sets: [] })!
    use(empty)
    expect(Object.keys(empty.sets[0]!.positions)).toHaveLength(6)
  })
  it('opens with anything inside it thrown away or replaced with nonsense', () => {
    const text = JSON.stringify({ ...sampleShow(), sets: sampleShow().sets.slice(2, 6) })
    const roll = dice(7)
    const junk = [null, 'x', -1, [], {}, { x: 'a' }, [null], true]
    for (let n = 0; n < 40; n++) {
      const raw = JSON.parse(text) as Record<string, unknown>
      for (let hits = 0; hits < 3; hits++) {
        let at = raw as Record<string, unknown>
        for (let depth = Math.floor(roll() * 6); depth >= 0; depth--) {
          const keys = Object.keys(at).filter((k) => at !== raw || !['format', 'version'].includes(k) && (depth > 0 || !['sets', 'performers'].includes(k)))
          if (!keys.length) break
          const key = keys[Math.floor(roll() * keys.length)]!
          const inside = at[key]
          if (depth && inside && typeof inside === 'object') at = inside as Record<string, unknown>
          else {
            if (roll() < 0.4) delete at[key]
            else at[key] = junk[Math.floor(roll() * junk.length)]
            break
          }
        }
      }
      use(repairShow(raw)!)
    }
  }, 60_000)
  it('says no to what is not a show, and to a small file that unpacks to a huge one', () => {
    expect(repairShow({ hello: 1 })).toBeNull()
    const roll = dice(3)
    const lying = zipSync({ 'show.json': Uint8Array.from({ length: 300_000 }, () => 65 + Math.floor(roll() * 90)) })
    // The size it says it unpacks to, in the list at the end of the file.
    const listing = lying.findLastIndex((_, i) => lying[i] === 0x50 && lying[i + 1] === 0x4b && lying[i + 2] === 1 && lying[i + 3] === 2)
    new DataView(lying.buffer, lying.byteOffset).setUint32(listing + 24, 220e6, true)
    expect(() => unpackShow(lying)).toThrow(/far more/)
    expect(() => unpackShow(packShow({ ...showWith(2).show, version: 99 }))).toThrow(/newer version/)
  })
})
