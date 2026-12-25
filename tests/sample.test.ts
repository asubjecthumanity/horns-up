import { existsSync, readFileSync, statSync } from 'node:fs'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { findProblems, strideOf } from '@core/checks'
import { dist } from '@core/geometry'
import { menus, type MenuItem } from '@core/menus'
import { compileShow } from '@core/motion'
import { countToTime } from '@core/music'
import { packShow, unpackShow } from '@core/package'
import { sampleShow } from '@core/sample'
import { SAMPLE_AUDIO } from '@core/sample/music'
import { coachNotes, quietKind } from '@core/spacing'
import type { Pt, Show } from '@core/types'
import { TOOL_NAMES } from '@app/dialogs/keyLists'

const AUDIO = 'resources/sample/beacon.m4a'
const show = sampleShow()
const compiled = compileShow(show)

/** Length in seconds from the movie header, so the test needs no decoder. */
function lengthOf(m4a: Buffer): number {
  const at = m4a.indexOf('mvhd') + 4
  expect(m4a[at]).toBe(0)
  return m4a.readUInt32BE(at + 16) / m4a.readUInt32BE(at + 12)
}

describe('the sample show', () => {
  it('is a full high school show', () => {
    expect(show.performers).toHaveLength(76)
    expect(show.sets.length).toBeGreaterThanOrEqual(20)
    expect(show.sets.length).toBeLessThanOrEqual(28)
    expect(countToTime(show.music, compiled.total) - countToTime(show.music, 0)).toBeGreaterThan(115)
  })

  it('has nothing the checker or the coaching notes would raise', () => {
    expect(findProblems(show)).toEqual([])
    expect(coachNotes(show)).toEqual([])
  })

  it('says why its two kinds of quiet note were meant, and hides no others', () => {
    const all = coachNotes({ ...show, limits: { ...show.limits, quiet: [] } })
    const hidden = all.filter((n) => n.kind !== 'wide')
    expect(hidden.every((n) => show.sets[n.setIndex!]?.name === '12')).toBe(true)
    expect(show.limits.quiet).toHaveLength(1 + hidden.length)
    expect(show.limits.quiet).toContain(quietKind('wide'))
  })

  it('never asks for more than a 6 to 5 step', () => {
    const steps = show.sets.slice(1).flatMap((_, i) => compiled.travels(i + 1).map((t) => strideOf(t, 0).stepsToFive))
    expect(Math.min(...steps)).toBeGreaterThanOrEqual(6)
  })

  it('uses every kind of tool, so each can be taken apart', () => {
    const moves = new Set(show.sets.flatMap((s) => s.moves.map((m) => m.kind)))
    expect([...moves].sort()).toEqual(expect.arrayContaining(['curve', 'follow', 'gate', 'waypoints']))
    expect(show.sets.some((s) => s.moves.some((m) => m.ripple))).toBe(true)
    const forms = new Set(show.sets.flatMap((s) => s.forms.map((f) => f.kind)))
    expect([...forms]).toEqual(expect.arrayContaining(['line', 'arc', 'curve', 'circle', 'polygon']))
    expect(show.sets.some((s) => s.subset)).toBe(true)
    expect(show.sets.some((s) => Object.keys(s.facings).length)).toBe(true)
    expect(show.props.length).toBeGreaterThan(0)
  })

  it('only asks people to wait whole counts', () => {
    const waits = show.sets.flatMap((_, i) => (i ? compiled.travels(i).flatMap((t) => [t.leave, t.arrive]) : []))
    expect(waits.filter((c) => Math.abs(c - Math.round(c)) > 1e-9)).toEqual([])
  })

  it('teaches: every set has a note, and every phrase has a letter', () => {
    expect(show.sets.filter((s) => !s.notes.length).map((s) => s.name)).toEqual([])
    expect(show.music.marks.map((m) => m.label).join('')).toBe('ABCDEFGHIJ')
    const starts = new Set(compiled.spans.map((s) => s.start))
    expect(show.music.marks.filter((m) => !starts.has(m.count))).toEqual([])
  })

  it('ends as it began, one straight line of 56 two steps apart', () => {
    for (const set of [show.sets[0]!, show.sets.at(-1)!]) {
      const line = set.forms.find((f) => f.slots.length === 56)!.slots.map((id) => set.positions[id!]!)
      expect(new Set(line.map((p) => p.y.toFixed(3))).size).toBe(1)
      line.slice(1).forEach((p, i) => expect(dist(p, line[i]!)).toBeCloseTo(2, 6))
    }
  })

  it('is the same every time and survives being saved', () => {
    // Ids are new each time; where everyone stands is not.
    const spots = (s: Show): Pt[][] => s.sets.map((set) => s.performers.map((p) => set.positions[p.id]!))
    expect(spots(sampleShow())).toEqual(spots(show))
    expect(unpackShow(packShow(show, {})).show).toEqual(show)
  })
})

describe('the sample music', () => {
  it('is small enough to ship and lasts the whole show', () => {
    expect(existsSync(AUDIO)).toBe(true)
    expect(statSync(AUDIO).size).toBeLessThan(2.5e6)
    expect(show.music.audioId).toBe(SAMPLE_AUDIO)
    const seconds = lengthOf(readFileSync(AUDIO))
    const end = countToTime(show.music, compiled.total)
    expect(seconds).toBeGreaterThan(end)
    expect(seconds).toBeLessThan(end + 5)
  })
})

describe('keyboard shortcuts', () => {
  let commands: typeof import('@app/state/commands')
  beforeAll(async () => {
    vi.stubGlobal('window', { desk: { platform: 'darwin' } })
    commands = await import('@app/state/commands')
  })

  it('names every single-key tool', () => {
    expect(Object.keys(TOOL_NAMES).sort()).toEqual(Object.keys(commands.TOOL_KEYS).sort())
  })

  it('gives every menu item a command, and no two the same keys', () => {
    for (const mac of [true, false]) {
      const items = Object.values(menus(mac)).flat().flatMap((i: MenuItem) => (i === 'line' ? [] : [i]))
      expect(items.filter((i) => !commands.COMMANDS[i[1]]).map((i) => i[1])).toEqual([])
      const keys = items.flatMap((i) => i[2] ?? [])
      expect(keys.filter((k, i) => keys.indexOf(k) !== i)).toEqual([])
    }
  })
})
