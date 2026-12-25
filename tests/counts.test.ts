import { describe, expect, it } from 'vitest'
import {
  bakeClock, duplicateSet, insertCounts, moveArrival, pinCount, pushEdge, removeCounts, resizeSet, setHold, setsInsideCut, setSubset, unpinCount, usualSlide,
} from '@core/counts'
import { setSpans, totalCounts } from '@core/motion'
import { bpmAt, countToTime, measureAt, measureLines, timeToCount } from '@core/music'
import * as ops from '@core/ops'
import type { Music, Show } from '@core/types'
import { showWith } from './helpers'

/** Opening set, then sets of 16, 16+8 hold, 16. Arrivals at 0, 16, 32, 56. */
function show(music: Partial<Music> = {}): Show {
  let s = showWith(4).show
  for (let i = 0; i < 3; i++) s = ops.addSet(s, i, 16)
  s = ops.updateSet(s, 2, { hold: 8 })
  return { ...s, music: { ...s.music, ...music } }
}
const lengths = (s: Show): string => s.sets.map((x) => (x.hold ? `${x.counts}+${x.hold}` : `${x.counts}`)).join(' ')
const arrivals = (s: Show): number[] => setSpans(s.sets).map((x) => x.arrive)
const marks = (s: Show): string => s.music.marks.map((m) => `${m.label}${m.count}`).join(' ')
/** Beats of a recording that speeds up a little and then slows down. */
const RUBATO = [0.4, 0.82, 1.23, 1.63, 2.02, 2.4, 2.77, 3.13]
const mapped = (): Partial<Music> => ({
  audioId: 'a',
  anchors: Array.from({ length: 57 }, (_, i) => ({ count: i, time: 0.5 + Math.floor(i / 8) * 3.2 + RUBATO[i % 8]! })),
})

describe('insert counts', () => {
  it('lengthens the move it falls in and pushes every later set', () => {
    const next = insertCounts(show(), 20, 4)
    expect(lengths(next)).toBe('0 16 20+8 16')
    expect(arrivals(next)).toEqual([0, 16, 36, 60])
  })
  it('lengthens the hold when it falls in a hold', () => {
    expect(lengths(insertCounts(show(), 32, 4))).toBe('0 16 16+12 16')
    expect(lengths(insertCounts(show(), 36, 4))).toBe('0 16 16+12 16')
  })
  it('leaves a set that arrives exactly there alone', () => {
    const next = insertCounts(show(), 16, 4)
    expect(arrivals(next).slice(0, 2)).toEqual([0, 16])
    expect(lengths(next)).toBe('0 16 20+8 16')
  })
  it('holds the last picture when added after the end', () => {
    const before = show({ marks: [{ count: 80, label: 'D' }] })
    const next = insertCounts(before, 56, 4)
    expect(lengths(next)).toBe('0 16 16+8 16+4')
    expect(next.music).toBe(before.music)
  })
  it('slides letters, tempo and metre that start there or later', () => {
    const next = insertCounts(
      show({
        marks: [{ count: 8, label: 'A' }, { count: 16, label: 'B' }, { count: 32, label: 'C' }],
        tempo: [{ count: 0, bpm: 120 }, { count: 32, bpm: 150 }],
        meters: [{ count: 0, beats: 4, unit: 4, measure: 1 }, { count: 32, beats: 3, unit: 4, measure: 9 }],
      }),
      16, 8,
    )
    expect(marks(next)).toBe('A8 B24 C40')
    expect(next.music.tempo).toEqual([{ count: 0, bpm: 120 }, { count: 40, bpm: 150 }])
    expect(next.music.meters).toEqual([{ count: 0, beats: 4, unit: 4, measure: 1 }, { count: 40, beats: 3, unit: 4, measure: 11 }])
  })
  it('keeps every later barline on the music it had, with a short bar at the join', () => {
    const before = show()
    const next = insertCounts(before, 18, 2)
    const was = measureLines(before.music, 56).filter((l) => l.count >= 18).map((l) => l.count + 2)
    expect(measureLines(next.music, 58).filter((l) => l.count > 20).map((l) => l.count)).toEqual(was)
    expect(measureAt(next.music, 22)).toMatchObject({ beat: 1, isDownbeat: true })
  })
  it('keeps the opening tempo and metre at the start when added at the top', () => {
    const next = insertCounts(show({ tempo: [{ count: 0, bpm: 100, ramp: true }, { count: 16, bpm: 140 }] }), 0, 8)
    expect(next.music.tempo).toEqual([{ count: 0, bpm: 100 }, { count: 8, bpm: 100, ramp: true }, { count: 24, bpm: 140 }])
    expect(next.music.meters[0]).toEqual({ count: 0, beats: 4, unit: 4, measure: 1 })
  })
  it('keeps the jump in bar numbers of a written-out repeat', () => {
    const next = insertCounts(show({ meters: [{ count: 0, beats: 4, unit: 4, measure: 1 }, { count: 32, beats: 4, unit: 4, measure: 5 }] }), 8, 4)
    expect(measureAt(next.music, 36).measure).toBe(6)
  })
  it('moves later stops inside the move along', () => {
    const before = show()
    const id = before.performers[0]!.id
    const stopped = ops.addStops(ops.addStops(before, 1, 4, { [id]: { x: 5, y: 5 } }), 1, 12, { [id]: { x: 9, y: 9 } })
    const move = insertCounts(stopped, 8, 4).sets[1]!.moves[0]!
    expect(move.kind === 'waypoints' && move.stops[id]!.map((s) => s.count)).toEqual([4, 16])
  })

  describe('with a mapped recording', () => {
    it('keeps every later count on the second it had', () => {
      const before = show(mapped())
      const next = insertCounts(before, 20, 4)
      for (const c of [0, 7, 19, 20]) expect(countToTime(next.music, c)).toBeCloseTo(countToTime(before.music, c), 6)
      for (const c of [21, 24, 32, 47, 56]) expect(countToTime(next.music, c + 4)).toBeCloseTo(countToTime(before.music, c), 6)
      expect(countToTime(next.music, 24) - countToTime(next.music, 20)).toBeLessThan(0.02)
    })
    it('keeps the speed before the first and after the last sync point', () => {
      const music = { audioId: 'a', anchors: [{ count: 16, time: 10 }, { count: 24, time: 14 }] }
      const before = show(music)
      const early = insertCounts(before, 4, 4)
      expect(bpmAt(early.music, 2)).toBeCloseTo(120)
      expect(countToTime(early.music, 0)).toBeCloseTo(2)
      const late = insertCounts(before, 40, 4)
      expect(bpmAt(late.music, 50)).toBeCloseTo(120, 0)
      expect(countToTime(late.music, 60)).toBeCloseTo(countToTime(before.music, 56), 1)
    })
    it('counts off before the music when added at the top', () => {
      const before = show(mapped())
      const next = insertCounts(before, 0, 8)
      expect(countToTime(next.music, 8)).toBeCloseTo(countToTime(before.music, 0))
      expect(countToTime(next.music, 0)).toBeLessThan(countToTime(next.music, 8) - 3)
    })
    it('stays with a recording that only follows the tempo list', () => {
      const before = show({ audioId: 'a', tempo: [{ count: 0, bpm: 120 }, { count: 16, bpm: 120, ramp: true }, { count: 32, bpm: 80 }] })
      const next = insertCounts(before, 24, 8)
      for (const c of [10, 20, 24]) expect(countToTime(next.music, c)).toBeCloseTo(countToTime(before.music, c), 1)
      for (const c of [26, 32, 50]) expect(countToTime(next.music, c + 8)).toBeCloseTo(countToTime(before.music, c), 1)
    })
    it('undoes itself when the same counts are taken out again', () => {
      const before = show(mapped())
      const back = removeCounts(insertCounts(before, 20, 4), 20, 4)
      expect(lengths(back)).toBe(lengths(before))
      expect(back.music.meters).toEqual(before.music.meters)
      for (let c = 0; c <= 56; c++) expect(countToTime(back.music, c)).toBeCloseTo(countToTime(before.music, c), 2)
    })
  })
})

describe('remove counts', () => {
  it('takes them from the sets they fall in', () => {
    const next = removeCounts(show(), 12, 8)
    expect(lengths(next)).toBe('0 12 12+8 16')
    expect(arrivals(next)).toEqual([0, 12, 24, 48])
  })
  it('removes a set with nothing left, and says which first', () => {
    const before = show()
    expect(setsInsideCut(before, 16, 24).map((s) => s.name)).toEqual(['3'])
    const next = removeCounts(before, 16, 24)
    expect(lengths(next)).toBe('0 16 16')
    expect(next.sets.map((s) => s.name)).toEqual(['1', '2', '3'])
    expect(setsInsideCut(before, 17, 23)).toEqual([])
  })
  it('turns a leftover hold into the move', () => {
    expect(lengths(removeCounts(show(), 16, 16))).toBe('0 16 8 16')
  })
  it('never cuts past the end', () => {
    expect(lengths(removeCounts(show(), 50, 40))).toBe('0 16 16+8 10')
  })
  it('closes letters, tempo and barlines up', () => {
    const next = removeCounts(
      show({
        marks: [{ count: 16, label: 'B' }, { count: 22, label: 'C' }, { count: 32, label: 'D' }],
        tempo: [{ count: 0, bpm: 120 }, { count: 20, bpm: 150 }, { count: 32, bpm: 90 }],
        meters: [{ count: 0, beats: 4, unit: 4, measure: 1 }, { count: 20, beats: 3, unit: 4, measure: 6 }],
      }),
      18, 6,
    )
    expect(marks(next)).toBe('B16 C18 D26')
    expect(next.music.tempo).toEqual([{ count: 0, bpm: 120 }, { count: 18, bpm: 150 }, { count: 26, bpm: 90 }])
    // The 3/4 bar from 23 to 26 loses its first count, and the next one starts at 26 - 6.
    expect(measureAt(next.music, 20)).toMatchObject({ beat: 1, beatsInMeasure: 3 })
  })
  it('goes on at the speed a ritardando had reached', () => {
    const next = removeCounts(show({ tempo: [{ count: 0, bpm: 120 }, { count: 16, bpm: 120, ramp: true }, { count: 32, bpm: 80 }] }), 14, 10)
    expect(bpmAt(next.music, 14)).toBeCloseTo(100)
    expect(bpmAt(next.music, 22)).toBeCloseTo(80)
  })
  it('waits while the recording plays what was cut', () => {
    const before = show(mapped())
    const next = removeCounts(before, 20, 8)
    for (const c of [5, 20]) expect(countToTime(next.music, c)).toBeCloseTo(countToTime(before.music, c), 6)
    for (const c of [29, 40, 56]) expect(countToTime(next.music, c - 8)).toBeCloseTo(countToTime(before.music, c), 6)
    const middle = (countToTime(before.music, 20) + countToTime(before.music, 28)) / 2
    expect(timeToCount(next.music, middle)).toBeCloseTo(20, 1)
  })
  it('starts the recording later when the opening is cut', () => {
    const before = show(mapped())
    const next = removeCounts(before, 0, 8)
    expect(countToTime(next.music, 0)).toBeCloseTo(countToTime(before.music, 8), 6)
    expect(lengths(next)).toBe('0 8 16+8 16')
  })
  it('keeps stops on both sides of the cut', () => {
    const before = show()
    const id = before.performers[0]!.id
    const at = (s: Show, count: number): Show => ops.addStops(s, 1, count, { [id]: { x: count, y: 5 } })
    const move = removeCounts(at(at(at(before, 4), 7), 12), 6, 4).sets[1]!.moves[0]!
    expect(move.kind === 'waypoints' && move.stops[id]).toEqual([{ count: 4, at: { x: 4, y: 5 } }, { count: 8, at: { x: 12, y: 5 } }])
  })
})

describe('one set longer or shorter', () => {
  const letters = { marks: [{ count: 16, label: 'B' }, { count: 40, label: 'C' }] }

  it('pushes later sets, and typed letters go with them', () => {
    const next = resizeSet(show(letters), 1, 12)
    expect(arrivals(next)).toEqual([0, 12, 28, 52])
    expect(marks(next)).toBe('B12 C36')
    expect(marks(resizeSet(show(letters), 1, 20))).toBe('B20 C44')
  })
  it('slides along the music when a recording or score fixes it', () => {
    const before = show({ ...letters, ...mapped() })
    expect(usualSlide(before)).toBe('stays')
    const next = resizeSet(before, 1, 20)
    expect(arrivals(next)).toEqual([0, 20, 36, 60])
    expect(next.music).toBe(before.music)
  })
  it('keeps at least one count to get there, and leaves the opening set alone', () => {
    expect(lengths(resizeSet(show(), 1, 0))).toBe('0 1 16+8 16')
    const before = show()
    expect(resizeSet(before, 0, 8)).toBe(before)
  })
  it('sets a hold and pushes what follows', () => {
    const next = setHold(show(letters), 1, 8)
    expect(lengths(next)).toBe('0 16+8 16+8 16')
    expect(marks(next)).toBe('B24 C48')
    expect(lengths(setHold(next, 2, 0))).toBe('0 16+8 16 16')
    expect(lengths(setHold(show(), 0, 4))).toBe('0+4 16 16+8 16')
  })
  it('drags the end of a set through its hold first', () => {
    expect(lengths(pushEdge(show(), 2, 4))).toBe('0 16 16+12 16')
    expect(lengths(pushEdge(show(), 2, -10))).toBe('0 16 14 16')
    expect(lengths(pushEdge(show(), 1, -3))).toBe('0 13 16+8 16')
    expect(lengths(pushEdge(show(), 0, -3))).toBe('0 16 16+8 16')
  })
  it('trades move for hold without moving anything else', () => {
    const next = moveArrival(show(), 2, 12)
    expect(lengths(next)).toBe('0 16 12+12 16')
    expect(totalCounts(next.sets)).toBe(56)
    expect(lengths(moveArrival(show(), 2, 40))).toBe('0 16 24 16')
  })
  it('duplicates a set as a rest on the same picture', () => {
    const next = duplicateSet(show(), 2)
    expect(lengths(next)).toBe('0 16 16+8 16+8 16')
    expect(next.sets.map((s) => s.name)).toEqual(['1', '2', '3', '4', '5'])
    expect(next.sets[3]!.positions).toEqual(next.sets[2]!.positions)
  })
  it('renames around a subset', () => {
    const next = setSubset(show(), 2, true)
    expect(next.sets.map((s) => s.name)).toEqual(['1', '2', '2A', '3'])
    expect(setSubset(next, 2, false).sets.map((s) => s.name)).toEqual(['1', '2', '3', '4'])
  })
})

describe('pinning a count to the recording', () => {
  it('moves only the counts between its neighbours', () => {
    const before = show(mapped()).music
    const next = pinCount(before, 20, countToTime(before, 20) + 0.1, 56)
    expect(countToTime(next, 20)).toBeCloseTo(countToTime(before, 20) + 0.1)
    expect(countToTime(next, 19)).toBeCloseTo(countToTime(before, 19))
    expect(countToTime(next, 21)).toBeCloseTo(countToTime(before, 21))
  })
  it('cannot run past a neighbour', () => {
    const before = show(mapped()).music
    const next = pinCount(before, 20, 1000, 56)
    expect(countToTime(next, 20)).toBeLessThan(countToTime(before, 21))
  })
  it('keeps the tempo list the first time, and its shape after that', () => {
    const music = show({ audioId: 'a', tempo: [{ count: 0, bpm: 120 }, { count: 16, bpm: 60 }] }).music
    const one = pinCount(music, 0, 2, 56)
    expect(one.anchors).toHaveLength(1)
    expect(countToTime(one, 20)).toBeCloseTo(2 + 8 + 4)
    const two = pinCount(one, 20, 14.1, 56)
    expect(countToTime(two, 8)).toBeCloseTo(6, 1)
    expect(countToTime(two, 20)).toBeCloseTo(14.1)
    expect(countToTime(two, 40)).toBeCloseTo(34, 1)
  })
  it('floats again when unpinned', () => {
    const music = show({ audioId: 'a' }).music
    const pinned = pinCount(bakeClock(music, 56), 20, countToTime(music, 20) + 0.2, 56)
    expect(countToTime(unpinCount(pinned, 20), 20)).toBeCloseTo(countToTime(music, 20), 2)
    expect(unpinCount(pinned, 21)).toBe(pinned)
  })
})
