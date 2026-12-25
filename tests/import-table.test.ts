import { describe, expect, it } from 'vitest'
import { FIELD_PRESETS } from '@core/field'
import { buildShow, guessCounts, guessField } from '@core/import/build'
import type { ParsedShow } from '@core/import/parsed'
import { groupSections } from '@core/import/sections'
import { columnSets, isLong, planTable, readTable, splitTable, textAsSheet } from '@core/import/table'
import { labelOf } from '@core/ops'
import type { Show } from '@core/types'
import { makeCsv } from '@share/table'
import { makeSheet } from '@share/words'
import { makeTruth } from './sheetPdf'

const field = FIELD_PRESETS.highSchool
const plan = (text: string): NonNullable<ReturnType<typeof planTable>> => planTable(splitTable(text))!
const build = (parsed: ParsedShow): Show =>
  buildShow(parsed, { field: FIELD_PRESETS[guessField(parsed).preset], title: '', countsAre: guessCounts(parsed), mirrored: false, groups: groupSections(parsed.people) }).show
const spots = (show: Show): Record<string, [number, number][]> =>
  Object.fromEntries(show.performers.map((p) => [labelOf(show, p), show.sets.map((s) => [s.positions[p.id]!.x, s.positions[p.id]!.y])]))

describe('splitting cells', () => {
  it('handles quotes, line breaks in cells, a byte order mark and uneven rows', () => {
    expect(splitTable('\uFEFFa,"b, ""c""\nd",e\r\n1,2\r\n\r\n')).toEqual([['a', 'b, "c" d', 'e'], ['1', '2', '']])
  })
  it('tells tabs, semicolons and commas apart', () => {
    expect(splitTable('a\tb, c\n1\t2, 3')).toEqual([['a', 'b, c'], ['1', '2, 3']])
    expect(splitTable('T1;-2,5;14\nT2;3,5;12')).toEqual([['T1', '-2,5', '14'], ['T2', '3,5', '12']])
    expect(splitTable('just words\nand more')).toEqual([])
  })
})

describe('a line per performer per set', () => {
  it('reads written dots under any heading names', () => {
    const p = plan('Who,Page,Move,L/R,F/B\nT1,1,0,Side 1: 2 steps outside 45 yd ln,On Front Hash (HS)\nT1,2,8,Side 1: On 45 yd ln,4 steps behind Front Hash (HS)\nT2,1,0,Side 2: On 45 yd ln,On Front Hash (HS)\nT2,2,8,Side 2: On 40 yd ln,On Front Hash (HS)')
    expect(p.roles).toEqual(['label', 'set', 'counts', 'side', 'depth'])
    const show = build(readTable(p, field))
    expect(spots(show)).toEqual({ T1: [[-10, 28], [-8, 32]], T2: [[8, 28], [16, 28]] })
    expect(show.sets.map((s) => s.counts)).toEqual([0, 8])
  })

  it('reads pasted cells without headings, with both halves in one cell and the label only on the first row', () => {
    const p = plan('T1\t1\tS1 45 +2 out, FH\n\t2\tS1 45, FH +4 behind\nT2\t1\tS2 45, FH\n\t2\tS2 40, FH')
    expect(p.roles).toEqual(['label', 'set', 'dot'])
    expect(spots(build(readTable(p, field)))).toEqual({ T1: [[-10, 28], [-8, 32]], T2: [[8, 28], [16, 28]] })
  })

  it('reads numbers in steps from the middle', () => {
    const p = plan('set,label,x,y\n1,T1,-10,28\n1,T2,8,28\n2,T1,-8,32\n2,T2,16,28')
    expect(p.units).toEqual({ unit: 'steps', xFrom: 'middle', yFrom: 'front' })
    expect(spots(build(readTable(p, field)))).toEqual({ T1: [[-10, 28], [-8, 32]], T2: [[8, 28], [16, 28]] })
  })

  it('reads yards from the left goal line, and the back side line as zero', () => {
    const p = plan('label,set,x (yds),y (yds)\nT1,1,0,53.333333\nT1,2,100,0\nT2,1,50,26.666667\nT2,2,45,10')
    expect(p.roles).toEqual(['label', 'set', 'skip', 'skip'].map((r, i) => (i < 2 ? r : i === 2 ? 'x' : 'y')))
    expect(p.units).toMatchObject({ unit: 'yards', xFrom: 'left' })
    const { T1, T2 } = spots(build(readTable({ ...p, units: { ...p.units, yFrom: 'back' } }, field)))
    expect(T1![0]![0]).toBeCloseTo(-80)
    expect(T1![0]![1]).toBeCloseTo(-1.33, 1)
    expect(T1![1]![0]).toBeCloseTo(80)
    expect(T2![1]![0]).toBeCloseTo(-8)
  })

  it('uses symbol and number columns together', () => {
    const p = plan('Symbol,Number,Name,Set,Side to side,Front to back\nT,1,Ana Ruiz,1,On 50,On Front Hash\nT,2,,1,2 steps outside 50 on side 2,On Front Hash')
    expect(p.roles).toEqual(['symbol', 'number', 'name', 'set', 'side', 'depth'])
    const { people } = readTable(p, field)
    expect(people.map((q) => [q.label, q.name])).toEqual([['T1', 'Ana Ruiz'], ['T2', '']])
  })

  it('says which rows have no performer or no set', () => {
    const p = plan('label,set,side,depth\n,1,On 50,On Front Hash\nT1,,On 50,On Front Hash\nT1,2,On 50,On Front Hash\nT2,2,On 50,On Front Hash')
    expect(readTable(p, field).unread.map((u) => u.where)).toEqual(['row 2', 'row 3'])
  })
})

describe('a line per performer, sets across', () => {
  it('reads pairs of columns under two rows of headings, with a row of counts', () => {
    const p = plan('Name,Label,Set 1,,Set 2,,Set 2A,\n,,Side to side,Front to back,Side to side,Front to back,Side to side,Front to back\nCounts,,0,,16,,8,\nAna Ruiz,T1,2 outside 45 side 1,On FH,On 45 side 1,4 behind FH,On 40 side 1,On FH\nBo Lee,T2,On 45 side 2,On FH,On 40 side 2,On FH,On 35 side 2,On FH')
    expect(isLong(p)).toBe(false)
    expect(columnSets(p)).toEqual([null, null, '1', '1', '2', '2', '2A', '2A'])
    const show = build(readTable(p, field))
    expect(show.sets.map((s) => [s.name, s.counts])).toEqual([['1', 0], ['2', 16], ['2A', 8]])
    expect(spots(show)).toEqual({ T1: [[-10, 28], [-8, 32], [-16, 28]], T2: [[8, 28], [16, 28], [24, 28]] })
    expect(show.performers.map((q) => q.name)).toEqual(['Ana Ruiz', 'Bo Lee'])
  })

  it('reads one column a set, numbering them when nothing names them', () => {
    const p = plan('T1\tS1 45 +2 out FH\tS1 45 FH +4 behind\nT2\tS2 45 FH\tS2 40 FH')
    expect(columnSets(p)).toEqual([null, '1', '2'])
    expect(spots(build(readTable(p, field)))).toEqual({ T1: [[-10, 28], [-8, 32]], T2: [[8, 28], [16, 28]] })
  })

  it('reads pairs of numbers under merged set headings, with nothing to say which is which', () => {
    const p = plan('Student,Drill #,Set 1,,Set 2,,Set 2A,\nAna Ruiz,F1,-30,40,-22.75,40,-18.5,40\nBo Lee,F2,-28.5,44.25,-21,44,-16.5,43.75\n,F3,-25.75,47.75,-18.5,47.5,-14,47')
    expect(p.roles).toEqual(['name', 'label', 'x', 'y', 'x', 'y', 'x', 'y'])
    expect(isLong(p)).toBe(false)
    const show = build(readTable(p, field))
    expect(show.sets.map((s) => s.name)).toEqual(['1', '2', '2A'])
    expect(spots(show).F2).toEqual([[-28.5, 44.25], [-21, 44], [-16.5, 43.75]])
  })

  it('reads pairs of numbers', () => {
    const p = plan('Label,Set 1 X,Set 1 Y,Set 2 X,Set 2 Y\nT1,-10,28,-8,32\nT2,8,28,16,28')
    expect(p.roles).toEqual(['label', 'x', 'y', 'x', 'y'])
    expect(columnSets(p)).toEqual([null, '1', '1', '2', '2'])
    expect(spots(build(readTable(p, field)))).toEqual({ T1: [[-10, 28], [-8, 32]], T2: [[8, 28], [16, 28]] })
  })
})

describe('our own spreadsheet', () => {
  it('comes back with the same people, sets, holds and exact spots', () => {
    const truth = makeTruth(12, 9)
    const people = truth.people.map((p) => ({
      label: `${p.symbol}${p.number}`, name: p.name && `${p.name}, "Jr"`, id: '', section: '', where: '',
      dots: p.spots.map((at, i) => ({ set: truth.sets[i]!.name, counts: truth.sets[i]!.counts, hold: i === 3 ? 8 : 0, measure: '', side: '', depth: '', at: { x: at.x + 0.111, y: at.y }, where: '' })),
    }))
    const show = build({ title: 'Mine', people, unread: [], remarks: [] })
    const csv = makeCsv(makeSheet(show, 0.25), { people: show.performers.map((p) => p.id), sets: show.sets.map((_, i) => i) })
    const p = plan(csv)
    expect(p.roles).toEqual(['set', 'label', 'name', 'section', 'counts', 'hold', 'skip', 'skip', 'measure', 'lastMeasure', 'side', 'depth', 'x', 'y', 'skip', 'skip', 'skip', 'skip'])
    const back = build(readTable(p, field))
    expect(spots(back)).toEqual(spots(show))
    expect(back.sets.map((s) => [s.name, s.counts, s.hold, s.subset])).toEqual(show.sets.map((s) => [s.name, s.counts, s.hold, s.subset]))
    expect(back.sections.map((s) => [s.name, s.code])).toEqual(show.sections.map((s) => [s.name, s.code]))
    expect(back.performers.map((q) => q.name)).toEqual(show.performers.map((q) => q.name))
    expect(back.music.meters).toEqual(show.music.meters)
  })
})

describe('text copied out of a printed sheet', () => {
  it('reads it line by line', () => {
    const parsed = textAsSheet('Performer: Ana  Symbol: T  Label: 1\nSet  Counts  Side 1-Side 2  Front-Back\n1  0  Side 1: 2.0 steps outside 45 yd ln  On Front Hash (HS)\n2  16  Side 1: On 45 yd ln  4.0 steps behind Front Hash (HS)\n')
    expect(parsed.people).toHaveLength(1)
    expect(parsed.people[0]).toMatchObject({ label: 'T1', name: 'Ana' })
    expect(spots(build(parsed))).toEqual({ T1: [[-10, 28], [-8, 32]] })
  })
  it('gives nothing for ordinary writing', () => {
    expect(textAsSheet('Meet at the 50 yard line at 7.\nBring your dot book.').people).toEqual([])
    expect(planTable(splitTable('a,b\nc,d'))).toBeNull()
    expect(planTable([])).toBeNull()
  })
})
