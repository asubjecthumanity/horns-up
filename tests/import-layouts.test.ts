import { PDFDocument, StandardFonts } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { coordinateOf, type Coordinate } from '@core/coords'
import { FIELD_PRESETS } from '@core/field'
import { buildShow, guessCounts, guessField, type Built } from '@core/import/build'
import { readCounts, readSetLine } from '@core/import/facts'
import type { ParsedShow } from '@core/import/parsed'
import { groupSections } from '@core/import/sections'
import { readSheets } from '@core/import/sheets'
import { planTable, readTable, splitTable, whyUnplaced, type TablePlan } from '@core/import/table'
import { labelOf } from '@core/ops'
import type { Pt } from '@core/types'
import { makeTruth, textOf } from './sheetPdf'

const field = FIELD_PRESETS.highSchool
const truth = makeTruth(24, 8)
const holds = [8, 0, 4, 0, 8, 0, 0, 16]

const build = (parsed: ParsedShow): Built =>
  buildShow(parsed, { field: FIELD_PRESETS[guessField(parsed).preset], title: '', countsAre: guessCounts(parsed), mirrored: false, groups: groupSections(parsed.people) })
/** How far the worst dot is from the truth. Somebody missing is infinitely far. */
const worst = ({ show }: Built): number => {
  const byLabel = new Map(show.performers.map((p) => [labelOf(show, p), p.id]))
  return Math.max(...truth.people.flatMap((p) => p.spots.map((want, i) => {
    const got = show.sets[i]?.positions[byLabel.get(p.symbol + p.number)!]
    return got ? Math.max(Math.abs(got.x - want.x), Math.abs(got.y - want.y)) : Infinity
  })))
}
const checks = (built: Built): string[] => built.findings.filter((f) => f.level === 'check').map((f) => f.text)
const cap = (s: string): string => s.replace(/\b[a-z]/g, (l) => l.toUpperCase())

// ───────────────────────── Tables

interface Cell { c: Coordinate; at: Pt; label: string; set: string; counts: number }
type Column = [heading: string, value: (cell: Cell) => string | number]
const START: Column[] = [['Label', (r) => r.label], ['Set', (r) => r.set], ['Counts', (r) => r.counts]]
const each = (person: (typeof truth.people)[number], i: number): Cell =>
  ({ c: coordinateOf(person.spots[i]!, field), at: person.spots[i]!, label: person.symbol + person.number, set: truth.sets[i]!.name, counts: truth.sets[i]!.counts })
const long = (columns: Column[], headings = true): string => {
  const all = [...START, ...columns]
  return [...(headings ? [all.map(([h]) => h)] : []), ...truth.people.flatMap((p) => truth.sets.map((_, i) => all.map(([, value]) => value(each(p, i)))))].map((r) => r.join('\t')).join('\n')
}
const wide = (columns: Column[]): string =>
  [['', ...truth.sets.flatMap((s) => columns.map((_, k) => (k ? '' : `Set ${s.name}`)))], ['Label', ...truth.sets.flatMap(() => columns.map(([h]) => h))],
    ...truth.people.map((p) => [p.symbol + p.number, ...truth.sets.flatMap((_, i) => columns.map(([, value]) => value(each(p, i))))])].map((r) => r.join('\t')).join('\n')
const planOf = (text: string): TablePlan => planTable(splitTable(text))!

const side: Column = ['Side', ({ c }) => c.side || 1]
const yard: Column = ['Yard line', ({ c }) => c.line]
const steps: Column = ['Steps', ({ c }) => c.xSteps]
const inOut: Column = ['In/Out', ({ c }) => (c.xDir === 'on' ? 'On' : cap(c.xDir))]
const hash: Column = ['Hash', ({ c }) => cap(c.ref)]
const deep: Column = ['Steps front/back', ({ c }) => c.ySteps]
const frontBehind: Column = ['Front/Behind', ({ c }) => (c.yDir === 'on' ? 'On' : c.yDir === 'behind' ? 'Behind' : 'In front')]
const parts = [side, yard, steps, inOut, hash, deep, frontBehind]

describe('dots cut into columns', () => {
  const short: Column[] = [
    ['Side', ({ c }) => `S${c.side || 1}`], ['Yd', yard[1]], ['Stps', ({ c }) => c.xSteps || ''], ['I/O', ({ c }) => ({ on: '', inside: 'I', outside: 'O' })[c.xDir]],
    ['Ref', ({ c }) => c.refShort.split(' ')[0]!], ['Stps', ({ c }) => c.ySteps || ''], ['F/B', ({ c }) => (c.yDir === 'on' ? '' : c.yDir === 'behind' ? 'B' : 'F')],
  ]
  it.each([
    ['side, yard line, steps, in or out, hash, steps, front or behind', long(parts)],
    ['the same without headings', long(parts, false)],
    ['front to back first', long([deep, frontBehind, hash, steps, inOut, yard, side])],
    ['letters and short headings', long(short)],
    ['side and yard line in one cell', long([['Yard line', ({ c }) => `S${c.side || 1} ${c.line}`], ['Steps off', steps[1]], inOut, hash, ['Steps off', deep[1]], frontBehind])],
    ['steps and direction in one cell', long([side, yard, ['Offset', ({ c }) => `${c.xSteps} ${c.xDir === 'on' ? 'on' : c.xDir === 'inside' ? 'in' : 'out'}`], ['F/B offset', ({ c }) => `${c.ySteps} ${c.yDir === 'behind' ? 'behind' : 'front'}`], hash])],
    ['the sets side by side', wide([side, yard, steps, inOut, deep, frontBehind, hash])],
  ])('reads %s', (_, text) => {
    const plan = planOf(text)
    expect(whyUnplaced(plan)).toBeNull()
    expect(worst(build(readTable(plan, field)))).toBe(0)
  })

  it.each([
    ['side', side, /which side of the field/], ['yard line', yard, /with the yard line/], ['steps from the yard line', steps, /steps from the yard line/], ['in or out', inOut, /inside or outside/],
    ['hash', hash, /hash or side line/], ['steps from the hash', deep, /steps from the hash/], ['front or behind', frontBehind, /in front or behind/],
  ] as const)('asks for the %s when it is missing', (_, gone, ask) => {
    expect(whyUnplaced(planOf(long(parts.filter((p) => p !== gone))))).toMatch(ask)
  })

  it('refuses minus steps, because only the writer knows which way minus goes', () => {
    const signed: Column = ['Steps', ({ c }) => (c.xDir === 'outside' ? -c.xSteps : c.xSteps)]
    expect(whyUnplaced(planOf(long([side, yard, signed, hash, deep, frontBehind])))).toMatch(/minus numbers/)
  })

  it('leaves somebody out by name before it puts them on the 50', () => {
    const text = long(parts).split('\n').map((row) => (row.startsWith('F1\t') ? row.replace(/^((?:[^\t]*\t){3})[^\t]*\t[^\t]*/, '$1\t') : row)).join('\n')
    const built = build(readTable(planOf(text), field))
    expect(built.show.performers).toHaveLength(truth.people.length - 1)
    expect(built.findings.find((f) => f.key === 'leftOut')?.lines[0]?.text).toMatch(/^F1/)
  })
})

describe('numbers for x and y', () => {
  const xy = (x: (p: Pt) => string | number, y: (p: Pt) => string | number, names: [string, string] = ['X', 'Y']): string => long([[names[0], ({ at }) => x(at)], [names[1], ({ at }) => y(at)]])
  it.each([
    ['steps', 'steps', 'middle', xy((p) => p.x, (p) => p.y)],
    ['steps from the left', 'steps', 'left', xy((p) => p.x + 80, (p) => p.y)],
    ['yards', 'yards', 'middle', xy((p) => (p.x * 0.625).toFixed(2), (p) => (p.y * 0.625).toFixed(2))],
    ['yards to one decimal', 'yards', 'middle', xy((p) => (p.x * 0.625).toFixed(1), (p) => (p.y * 0.625).toFixed(1))],
    ['yards from the left goal line', 'yards', 'left', xy((p) => ((p.x + 80) * 0.625).toFixed(2), (p) => (p.y * 0.625).toFixed(2))],
    ['feet', 'feet', 'middle', xy((p) => (p.x * 1.875).toFixed(2), (p) => (p.y * 1.875).toFixed(2))],
    ['meters', 'meters', 'middle', xy((p) => (p.x * 0.5715).toFixed(3), (p) => (p.y * 0.5715).toFixed(3))],
  ])('works out %s, and says it is a guess', (_, unit, xFrom, text) => {
    const plan = planOf(text)
    expect(plan.units).toMatchObject({ unit, xFrom })
    expect(plan.guess).toMatch(new RegExp(`^Read as ${unit}`))
    expect(worst(build(readTable(plan, field)))).toBeLessThan(0.13)
  })
  it('does not call it a guess when the headings name the unit', () => {
    for (const names of [['X (yds)', 'Y (yds)'], ['Yards from 50', 'Yards from front']] as [string, string][]) {
      const plan = planOf(xy((p) => p.x * 0.625, (p) => p.y * 0.625, names))
      expect(plan).toMatchObject({ guess: null, units: { unit: 'yards' } })
      expect(worst(build(readTable(plan, field)))).toBeLessThan(0.01)
    }
  })
})

// ───────────────────────── Printed pages

type Text = [text: string | number, x: number]
/** Prints lines of text, starting a page wherever there is a null. */
async function pdf(lines: (Text[] | null)[]): Promise<ParsedShow & { grid?: string[][] }> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  let page = doc.addPage([612, 792])
  let y = 40
  for (const line of lines) {
    if (!line || y > 750) {
      page = doc.addPage([612, 792])
      y = 40
    }
    for (const [text, x] of line ?? []) if (text !== '') page.drawText(String(text), { x, y: 792 - y, size: 9, font })
    if (line) y += 13.5
  }
  return readSheets(await textOf(await doc.save()))
}
const sideWords = (c: Coordinate): string => `Side ${c.side || 1}: ${c.xDir === 'on' ? 'On' : `${c.xSteps} steps ${c.xDir}`} ${c.line} yd ln`
const depthWords = (c: Coordinate): string => `${c.yDir === 'on' ? 'On' : `${c.ySteps} steps ${c.yDir}`} ${c.ref}`
/** A page for every set, as a director prints them. */
const bySet = (top: (i: number) => Text[], headings: Text[], row: (r: Cell) => Text[]): (Text[] | null)[] =>
  truth.sets.flatMap((_, i) => [...(i ? [null] : []), top(i), headings, ...truth.people.map((p) => row(each(p, i)))])
/** Two cards on a page. */
const byPerson = (headings: Text[], row: (r: Cell, i: number) => Text[]): (Text[] | null)[] =>
  truth.people.flatMap((p, k) => [...(k && k % 2 === 0 ? [null] : []), [[`Performer: ${p.symbol}${p.number}`, 40]] as Text[], headings, ...truth.sets.map((_, i) => row(each(p, i), i))])
const timing = (built: Built): [string, number, number][] => built.show.sets.map((s) => [s.name, s.counts, s.hold])
const wanted = (held: boolean): [string, number, number][] => truth.sets.map((s, i) => [s.name, s.counts, held ? holds[i]! : 0])

describe('sets, counts and holds on printed pages', { timeout: 60000 }, () => {
  const list: Text[] = [['Performer', 40], ['Side to side', 140], ['Front to back', 330]]
  const listed = ({ label, c }: Cell): Text[] => [[label, 40], [sideWords(c), 140], [depthWords(c), 330]]
  it('keeps the name and counts of "Set 2A Counts: 8", and knows snare drum S1 from side 1', async () => {
    const built = build(await pdf(bySet((i) => [[`Set ${truth.sets[i]!.name} Counts: ${truth.sets[i]!.counts}`, 40]], list, listed)))
    expect(timing(built)).toEqual(wanted(false))
    expect(built.show.sets.some((s) => /[A-Z]$/.test(s.name))).toBe(true)
    expect(checks(built)).toEqual([])
    expect(worst(built)).toBe(0)
    expect(built.findings.some((f) => f.key === 'noHolds')).toBe(true)
  })
  it('reads the hold on the same line', async () => {
    const built = build(await pdf(bySet((i) => [[`Set ${truth.sets[i]!.name} - ${truth.sets[i]!.counts} counts, hold ${holds[i]}`, 40]], list, listed)))
    expect(timing(built)).toEqual(wanted(true))
    expect(worst(built)).toBe(0)
  })

  const card: Text[] = [['Set', 40], ['Counts', 80], ['Side to side', 150], ['Front to back', 340]]
  it.each([
    ['16+8', card, (n: number, h: number) => [h ? `${n}+${h}` : n, '']],
    ['M16 H8', card, (n: number, h: number) => [h ? `M${n} H${h}` : `M${n}`, '']],
    ['Hold 8 in a note', [...card, ['Notes', 500]] as Text[], (n: number, h: number) => [n, h ? `Hold ${h}` : '']],
  ] as const)('reads %s', async (_, headings, say) => {
    const built = build(await pdf(byPerson(headings as Text[], ({ set, counts, c }, i) => {
      const [first, note] = say(counts, holds[i]!)
      return [[set, 40], [first!, 80], [sideWords(c), 150], [depthWords(c), 340], [note!, 500]]
    })))
    expect(timing(built)).toEqual(wanted(true))
    expect(worst(built)).toBe(0)
  })

  /** A set runs onto a second page after 15 people. */
  const broken = (again: (i: number) => Text[][], headed: boolean): (Text[] | null)[] =>
    truth.sets.flatMap((s, i) => {
      const rows = truth.people.map((p) => listed(each(p, i)))
      return [...(i ? [null] : []), ...(headed ? [[[`Set ${s.name} Counts: ${s.counts}`, 40]] as Text[]] : []), list, ...rows.slice(0, 15), null, ...again(i), ...rows.slice(15)]
    })
  it.each([
    ['nothing said again', () => []],
    ['the headings again', () => [list]],
    ['"Set 4 (continued)"', (i: number) => [[[`Set ${truth.sets[i]!.name} (continued)`, 40]], list]],
  ] as [string, (i: number) => Text[][]][])('follows one set onto the next page: %s', async (_, again) => {
    const built = build(await pdf(broken(again, true)))
    expect(timing(built)).toEqual(wanted(false))
    expect(checks(built)).toEqual([])
    expect(worst(built)).toBe(0)
  })
  it('follows one list of every set down the pages, with its headings only at the top', async () => {
    const built = build(await pdf([list, ...truth.sets.flatMap((s, i) => [[[`Set ${s.name} Counts: ${s.counts}`, 40]] as Text[], ...truth.people.map((p) => listed(each(p, i)))])]))
    expect(timing(built)).toEqual(wanted(false))
    expect(worst(built)).toBe(0)
  })
  it('starts a new set when the list begins again, if no page names one', async () => {
    for (const again of [() => [], () => [list]]) {
      const built = build(await pdf(broken(again, false)))
      expect(built.show.sets.map((s) => s.name)).toEqual(truth.sets.map((_, i) => String(i + 1)))
      expect(worst(built)).toBe(0)
      expect(checks(built).join()).toContain('do not say which set')
    }
  })

  it('sends a printed sheet with split columns on as a table', async () => {
    const at = [40, 75, 120, 160, 195, 245, 285, 335, 420, 470]
    const { grid } = await pdf(byPerson(['Set', 'Counts', 'Hold', ...parts.map(([h]) => h)].map((h, k): Text => [h === 'Steps front/back' ? 'Steps' : h, at[k]!]), (r, i) =>
      [r.set, r.counts, holds[i] || '', ...parts.map(([, value]) => value(r))].map((t, k): Text => [t, at[k]!])))
    const plan = planTable(grid!)!
    expect(whyUnplaced(plan)).toBeNull()
    const built = build(readTable(plan, field))
    expect(timing(built)).toEqual(wanted(true))
    expect(worst(built)).toBe(0)
  })

  it('reads the sets side by side', async () => {
    const sets = truth.sets.slice(0, 2)
    const built = build(await pdf([[['Label', 40], ...sets.map((s, i): Text => [`Set ${s.name}`, 90 + i * 260])], ...truth.people.map((p): Text[] => [[p.symbol + p.number, 40], ...sets.map((_, i): Text => {
      const { c } = each(p, i)
      return [`${sideWords(c)}, ${depthWords(c)}`, 90 + i * 260]
    })])]))
    expect(built.show.sets).toHaveLength(2)
    expect(built.findings.filter((f) => f.key === 'unread')).toEqual([])
    const byLabel = new Map(built.show.performers.map((p) => [labelOf(built.show, p), p.id]))
    for (const p of truth.people) expect(sets.map((_, i) => built.show.sets[i]!.positions[byLabel.get(p.symbol + p.number)!])).toEqual(p.spots.slice(0, 2))
  })
})

describe('counts and set names', () => {
  it.each([
    ['16', { counts: 16 }], ['16+8', { counts: 16, hold: 8, plus: true }], ['16 (hold 8)', { counts: 16, hold: 8 }], ['M16 H8', { counts: 16, hold: 8 }], ['M16', { counts: 16 }],
    ['17-32', { counts: 16 }], ['Hold 8', { counts: 8 }], ['H8', { counts: 8 }], ['soon', { counts: null }],
  ])('reads counts “%s”', (text, want) => expect(readCounts(text)).toEqual(want))
  it.each([
    ['Set 2A Counts: 8', { set: '2A', counts: 8 }], ['Set #3 - 16 counts, hold 8 - m. 9-12', { set: '3', counts: 16, hold: 8, measure: '9-12' }], ['Set: Opener   Counts: 12', { set: 'Opener', counts: 12 }],
  ])('reads “%s”', (text, want) => expect(readSetLine(text)).toMatchObject(want))
})
