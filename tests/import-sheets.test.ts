import { describe, expect, it } from 'vitest'
import { FIELD_PRESETS } from '@core/field'
import { buildShow, guessCounts, guessField, type BuildOptions } from '@core/import/build'
import type { ParsedShow } from '@core/import/parsed'
import { groupSections } from '@core/import/sections'
import { placeText, type TextItem } from '@core/import/lines'
import { compareSets, readSheets } from '@core/import/sheets'
import { drawSheets, makeTruth, textOf, type Layout, type Truth } from './sheetPdf'

const options = (parsed: ParsedShow, over: Partial<BuildOptions> = {}): BuildOptions => ({
  field: FIELD_PRESETS[guessField(parsed).preset], title: '', countsAre: guessCounts(parsed), mirrored: false, groups: groupSections(parsed.people), ...over,
})

/** Every difference between a built show and the truth, as text, so a failure says what went wrong. */
function differences(truth: Truth, parsed: ParsedShow, tolerance = 0.001): string[] {
  const { show } = buildShow(parsed, options(parsed))
  const out: string[] = []
  if (show.title !== truth.title) out.push(`title ${show.title}`)
  if (show.performers.length !== truth.people.length) out.push(`${show.performers.length} people`)
  const sets = show.sets.map((s) => `${s.name}/${s.counts}`).join(' ')
  const wanted = truth.sets.map((s) => `${s.name}/${s.counts}`).join(' ')
  if (sets !== wanted) out.push(`sets ${sets} instead of ${wanted}`)
  for (const person of truth.people) {
    const section = show.sections.find((s) => s.code === person.symbol)
    const p = show.performers.find((q) => q.sectionId === section?.id && q.number === person.number)
    if (!p) out.push(`no ${person.symbol}${person.number}`)
    else
      person.spots.forEach((spot, i) => {
        const at = show.sets[i]?.positions[p.id]
        if (!at || Math.abs(at.x - spot.x) > tolerance || Math.abs(at.y - spot.y) > tolerance) out.push(`${person.symbol}${person.number} set ${i}: ${at?.x},${at?.y} instead of ${spot.x},${spot.y}`)
      })
  }
  return out.slice(0, 5)
}

const LAYOUTS: Record<string, Layout> = {
  'four to a page': {},
  'one to a page': { across: 1, down: 1 },
  'two side by side': { across: 2, down: 1 },
  'six to a page in small print': { across: 3, down: 2, wording: 'short' },
  'stage left and right, no measures': { across: 1, down: 1, wording: 'stage', header: 'title', measures: false },
  'counts running into the next column': { merged: true },
  'long cells on two lines': { wrap: true, rowsPerCard: 9 },
  'every letter placed by itself': { letters: true },
  'a page turned sideways': { turned: 'page' },
  'words turned sideways on an upright page': { turned: 'text' },
  'more sets than fit on a card': { rowsPerCard: 7 },
  'more sets than fit, without a heading on the second card': { rowsPerCard: 7, repeatHeader: false },
  'a plain heading and short wording': { header: 'plain', wording: 'short' },
  'rows left out when nobody moves': { skipHolds: true },
  'no footers': { footer: false },
}

// The first test also loads pdf.js.
describe('reading coordinate sheets out of a PDF', { timeout: 30000 }, () => {
  const truth = makeTruth(14, 18)
  truth.people.forEach((person, i) => void (i % 3 && (person.spots[5] = person.spots[4]!)))
  it.each(Object.entries(LAYOUTS))('%s', async (_, layout) => {
    const parsed = readSheets(await textOf(await drawSheets(truth, layout)))
    expect(parsed.unread).toEqual([])
    expect(differences(truth, parsed)).toEqual([])
  })

  it('reads college and pro sheets on the right hashes', async () => {
    for (const preset of ['college', 'nfl'] as const) {
      const show = makeTruth(6, 12, 3, FIELD_PRESETS[preset])
      const parsed = readSheets(await textOf(await drawSheets(show, { field: FIELD_PRESETS[preset] })))
      expect(guessField(parsed)).toMatchObject({ preset, sure: true })
      // Pro hashes are not on the quarter-step grid the sheet rounds to.
      expect(differences(show, parsed, 0.13)).toEqual([])
    }
  })

  it('works out the hashes from how far people stand from them when no sheet says', async () => {
    for (const preset of ['highSchool', 'college'] as const) {
      const show = makeTruth(20, 12, 5, FIELD_PRESETS[preset])
      const parsed = readSheets(await textOf(await drawSheets(show, { field: FIELD_PRESETS[preset], across: 1, down: 1, wording: 'stage', header: 'title' })))
      expect(guessField(parsed).preset).toBe(preset)
      expect(guessField(parsed).sure).toBe(false)
    }
  })

  it('keeps names and ids', async () => {
    const parsed = readSheets(await textOf(await drawSheets(truth)))
    expect(parsed.people.find((p) => p.label === 'F1')).toMatchObject({ name: 'Student 1', id: '100' })
    expect(parsed.people.find((p) => p.label === 'F2')).toMatchObject({ name: '' })
  })

  it('keeps the label when a long name is printed over it', async () => {
    const long = { ...truth, people: truth.people.map((p, i) => (i === 3 ? { ...p, name: 'Maximiliana Featherstonehaugh-Wolverhampton' } : p)) }
    const { people } = readSheets(await textOf(await drawSheets(long)))
    const { symbol, number } = truth.people[3]!
    expect(people.find((p) => p.label === `${symbol}${number}`)!.name).toBe('Maximiliana Featherstonehaugh-Wolverhampton')
  })

  it('reads long cells wrapped around a set number that is centred beside them', () => {
    const line = (y: number, ...cells: [number, string][]) => cells.map(([x, str]) => ({ str, x, y, width: str.length * 3.4, page: 1, size: 7 }))
    const { people, unread } = readSheets([
      ...line(20, [20, 'Performer: Ana Ruiz'], [120, 'Label: C7']),
      ...line(34, [25, 'Set'], [51, 'Counts'], [92, 'Side 1 - Side 2'], [194, 'Front - Back']),
      ...line(50, [98, 'Side 1: 2 outside'], [194, '7.25 in front of']),
      ...line(57, [25, '1'], [51, '0']),
      ...line(64, [98, '45'], [194, 'back hash']),
      ...line(80, [194, 'On back']),
      ...line(87, [25, '2'], [51, '8'], [98, 'On 50']),
      ...line(94, [194, 'hash']),
    ])
    expect(unread).toEqual([])
    expect(people.map((p) => [p.label, p.name])).toEqual([['C7', 'Ana Ruiz']])
    expect(people[0]!.dots.map((d) => [d.set, d.counts, d.side, d.depth])).toEqual([
      ['1', 0, 'Side 1: 2 outside 45', '7.25 in front of back hash'],
      ['2', 8, 'On 50', 'On back hash'],
    ])
  })

  it('tells headings from dots when cards side by side are out of step', async () => {
    const show = makeTruth(6, 17)
    const parsed = readSheets(await textOf(await drawSheets(show, { rowsPerCard: 5, repeatHeader: false, header: 'title' })))
    expect(parsed.unread).toEqual([])
    expect(differences(show, parsed)).toEqual([])
  })

  it('splits counts from the distance they were printed against', async () => {
    const parsed = readSheets(await textOf(await drawSheets(truth, { merged: true, wording: 'stage' })))
    expect(parsed.unread).toEqual([])
    expect(differences(truth, parsed)).toEqual([])
  })

  it('names the performer and set of a row it cannot read, and holds the dot', async () => {
    const spoiled = await drawSheets(truth, { spoil: (p, s, side, depth) => (p === 2 && s === 6 ? ['Side 1: 2.5 paces outside 45 yd ln', depth] : [side, depth]) })
    const parsed = readSheets(await textOf(spoiled))
    const { show, findings } = buildShow(parsed, options(parsed))
    const unread = findings.find((f) => f.key === 'unread')!
    expect(unread.lines).toHaveLength(1)
    const who = `${truth.people[2]!.symbol}${truth.people[2]!.number}`
    expect(unread.lines[0]!.text).toContain(`${who}, set ${truth.sets[6]!.name} (page 1)`)
    expect(unread.lines[0]!.text).toContain('2.5 paces')
    const id = unread.lines[0]!.people![0]!
    expect(show.sets[6]!.positions[id]).toEqual(show.sets[5]!.positions[id])
  })

  it('reads a director sheet: everyone in one set per page', () => {
    const items: TextItem[] = []
    const put = (page: number, y: number, ...cells: [string, number][]): void => cells.forEach(([str, x]) => items.push({ str, x, y, width: str.length * 4, page, size: 8 }))
    ;['1', '2'].forEach((set, i) => {
      put(i + 1, 20, [`Set: ${set}`, 40])
      put(i + 1, 40, ['Symbol', 40], ['Label', 90], ['Side 1-Side 2', 140], ['Front-Back', 330])
      put(i + 1, 52, ['T', 40], ['1', 90], [`Side 1: ${i + 1}.0 steps outside 45 yd ln`, 140], ['On Front Hash (HS)', 330])
      put(i + 1, 64, ['T', 40], ['2', 90], ['Side 2: On 40 yd ln', 140], ['4.0 steps behind Front Hash (HS)', 330])
    })
    const parsed = readSheets(items)
    expect(parsed.people.map((p) => [p.label, p.dots.map((d) => d.set)])).toEqual([['T1', ['1', '2']], ['T2', ['1', '2']]])
  })

  it('returns nothing for a page that is not a sheet', () => {
    const lines = ['Fall schedule', 'Practice is on the field at 7. Bring water.', 'Side 1 parking opens at 6:30']
    expect(readSheets(lines.map((str, i) => ({ str, x: 40, y: 40 + i * 14, width: str.length * 5, page: 1, size: 10 }))).people).toEqual([])
  })

  it('reads a large show', async () => {
    const big = makeTruth(150, 60)
    const items = await textOf(await drawSheets(big))
    const parsed = readSheets(items)
    const built = buildShow(parsed, options(parsed))
    expect(built.show.performers).toHaveLength(150)
    expect(differences(big, parsed)).toEqual([])
  })
})

describe('placing text', () => {
  it('drops watermarks that run another way than the sheet', () => {
    const flat = { str: 'Set 1 on the 45', transform: [10, 0, 0, 10, 50, 700], width: 80 }
    const slanted = { str: 'SAMPLE', transform: [7, 7, -7, 7, 200, 300], width: 90 }
    expect(placeText([flat, slanted], [1, 0, 0, -1, 0, 792], 1)).toMatchObject([{ str: 'Set 1 on the 45', x: 50, y: 92 }])
  })
})

describe('set names', () => {
  it('sorts subsets after their set', () => {
    expect(['10', '2A', '2', 'AA', '2AA', '1', '2B'].sort(compareSets)).toEqual(['AA', '1', '2', '2A', '2B', '2AA', '10'])
  })
})
