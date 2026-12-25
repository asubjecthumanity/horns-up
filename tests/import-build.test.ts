import { describe, expect, it } from 'vitest'
import { FIELD_PRESETS } from '@core/field'
import { buildShow, guessCounts, guessField, type Built, type BuildOptions, type Finding } from '@core/import/build'
import { ImportError, type ParsedShow } from '@core/import/parsed'
import { groupSections } from '@core/import/sections'
import { labelOf } from '@core/ops'

type Row = [set: string, counts: number | null, side: string, depth: string]
const FH = 'On Front Hash (HS)'
const sheets = (people: Record<string, Row[]>, title = ''): ParsedShow => ({
  title, unread: [], remarks: [],
  people: Object.entries(people).map(([label, rows], i) => ({
    label: label.replace(/\*$/, ''), name: '', id: '', section: '', where: `page ${i + 1}`,
    dots: rows.map(([set, counts, side, depth]) => ({ set, counts, measure: '', side, depth, where: `page ${i + 1}` })),
  })),
})
const build = (parsed: ParsedShow, more: Partial<BuildOptions> = {}): Built =>
  buildShow(parsed, { field: FIELD_PRESETS.highSchool, title: '', countsAre: guessCounts(parsed), mirrored: false, groups: groupSections(parsed.people), ...more })
const finding = ({ findings }: Built, key: Finding['key']): Finding | undefined => findings.find((f) => f.key === key)
const xs = ({ show }: Built, label: string): number[] => {
  const p = show.performers.find((q) => labelOf(show, q) === label)!
  return show.sets.map((s) => s.positions[p.id]!.x)
}
const counts = ({ show }: Built): number[][] => show.sets.map((s) => [s.counts, s.hold])

describe('what the counts column means', () => {
  const rows = (...n: number[]): ParsedShow => sheets({ T1: n.map((c, i): Row => [String(i + 1), c, `Side 1: ${i} steps outside 45 yd ln`, FH]) })
  it('takes them as the counts to get to the set', () => {
    expect(counts(build(rows(0, 8, 16), { countsAre: 'toHere' }))).toEqual([[0, 0], [8, 0], [16, 0]])
  })
  it('takes them as the counts until the next set', () => {
    expect(guessCounts(rows(8, 16, 0))).toBe('toNext')
    expect(counts(build(rows(8, 16, 0))).slice(1)).toEqual([[8, 0], [16, 0]])
  })
  it('takes them as counts since the start', () => {
    expect(guessCounts(rows(0, 8, 24, 40, 48, 72))).toBe('running')
    expect(counts(build(rows(0, 8, 24, 40, 48, 72))).map(([c]) => c)).toEqual([0, 8, 16, 16, 8, 24])
    // These could just as well be real moves that happen to get longer.
    expect(guessCounts(rows(0, 8, 12, 16, 32))).toBe('toHere')
  })
})

describe('what to check before trusting an import', () => {
  it('has nothing to say about a clean show', () => {
    const built = build(sheets({ T1: [['1', 0, 'Side 1: On 45 yd ln', FH], ['2', 8, 'Side 1: On 40 yd ln', FH]], T2: [['1', 0, 'Side 2: On 45 yd ln', FH], ['2', 8, 'Side 2: On 40 yd ln', FH]] }, 'Harbor Lights'))
    expect(built.findings).toEqual([])
    expect(built.show.title).toBe('Harbor Lights')
    expect(xs(built, 'T1')).toEqual([-8, -16])
  })
  it('keeps both people when a label is used twice, and says which one was renamed', () => {
    const built = build(sheets({ T1: [['1', 0, 'Side 1: On 45 yd ln', FH]], 'T1*': [['1', 0, 'Side 2: On 45 yd ln', FH]] }))
    expect(built.show.performers).toHaveLength(2)
    expect(new Set(built.show.performers.map((p) => labelOf(built.show, p))).size).toBe(2)
    const twins = finding(built, 'duplicates')!
    expect(twins.lines[0]!.text).toMatch(/^T1 is on page 1 and page 2\./)
    expect(twins.lines[0]!.people).toHaveLength(2)
  })
  it('holds people at their last dot when a row cannot be read, and names the row', () => {
    const built = build(sheets({ T1: [['1', 0, 'Side 1: On 45 yd ln', FH], ['2', 8, 'Side 1: ?? steps', FH], ['3', 8, 'Side 1: On 35 yd ln', FH]] }))
    expect(xs(built, 'T1')).toEqual([-8, -8, -24])
    const { lines } = finding(built, 'unread')!
    expect(lines[0]).toMatchObject({ set: 1, people: [built.show.performers[0]!.id] })
    expect(lines[0]!.text).toMatch(/^T1, set 2 \(page 1\)/)
  })
  it('takes a missing row as a hold, and a late start as waiting at the first spot', () => {
    const built = build(sheets({
      T1: [['1', 0, 'Side 1: On 45 yd ln', FH], ['3', 8, 'Side 1: On 40 yd ln', FH]],
      T2: [['1', 0, 'Side 2: On 45 yd ln', FH], ['2', 8, 'Side 2: On 40 yd ln', FH], ['3', 8, 'Side 2: On 35 yd ln', FH]],
      T3: [['2', 8, 'Side 2: On 30 yd ln', FH], ['3', 8, 'Side 2: On 25 yd ln', FH]],
    }))
    expect(xs(built, 'T1')).toEqual([-8, -8, -16])
    expect(xs(built, 'T3')).toEqual([32, 32, 40])
    expect(finding(built, 'holds')).toBeDefined()
    expect(finding(built, 'noStart')!.lines[0]!.text).toMatch(/^T3 /)
  })
  it('uses the most common counts when sheets disagree, and says who differs', () => {
    const at = (c: number): Row[] => [['1', 0, 'Side 1: On 45 yd ln', FH], ['2', c, 'Side 1: On 40 yd ln', FH]]
    const built = build(sheets({ T1: at(8), T2: at(8), T3: at(12) }))
    expect(built.show.sets[1]!.counts).toBe(8)
    expect(finding(built, 'counts')!.lines[0]!.text).toMatch(/Set 2: T3 has 12 counts/)
  })
  it('points at dots off the field and at moves nobody can march', () => {
    const built = build(sheets({ T1: [['1', 0, 'Side 1: On 45 yd ln', FH], ['2', 8, 'Side 2: 40 steps outside goal line', FH]], T2: [['1', 0, 'Side 2: On 45 yd ln', FH], ['2', 8, 'Side 2: On 40 yd ln', FH]] }))
    expect(finding(built, 'offField')!.lines.map((l) => l.text)).toEqual(['T1 in set 2.'])
    expect(finding(built, 'bigSteps')!.lines[0]!.text).toMatch(/^T1 would walk 128 steps in 8 counts/)
  })
  it('swaps left and right when asked', () => {
    const parsed = sheets({ T1: [['1', 0, 'Side 1: On 45 yd ln', FH], ['2', 8, 'Side 2: On 40 yd ln', FH]] })
    expect(xs(build(parsed, { mirrored: true }), 'T1')).toEqual([8, -16])
  })
  it('refuses when nothing at all could be used', () => {
    expect(() => build(sheets({}))).toThrow(ImportError)
  })
})

describe('guessing the field', () => {
  it('goes by the hashes the dots name', () => {
    const on = (hash: string): string => guessField(sheets({ T1: [['1', 0, 'Side 1: On 45 yd ln', `4 steps behind Front Hash (${hash})`]] })).preset
    expect([on('HS'), on('CH'), on('NFL')]).toEqual(['highSchool', 'college', 'nfl'])
  })
})
