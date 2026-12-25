import { describe, expect, it } from 'vitest'
import { emptySet, newShow, SECTION_LIBRARY } from '@core/create'
import { FIELD_PRESETS } from '@core/field'
import { buildShow, guessCounts, guessField, type Built } from '@core/import/build'
import { groupSections } from '@core/import/sections'
import { readSheets } from '@core/import/sheets'
import { labelOf } from '@core/ops'
import { sampleShow } from '@core/sample'
import type { DrillSet, Move, Performer, Pt, Show } from '@core/types'
import { makeCards, type CardOptions } from '@share/cards'
import { makeCharts, makeStoryboard } from '@share/charts'
import { makeCountSheet } from '@share/countsheet'
import type { Sheets } from '@share/page'
import { writePdf } from '@share/pdf'
import { makeSheet } from '@share/words'
import { dice, textOf } from './sheetPdf'

/** Every thing our cards can print beside a dot, on few enough people to try every kind of card. */
function busyShow(): Show {
  const roll = dice(11)
  const at = (far: number): number => Math.round((roll() * 2 - 1) * far * 4) / 4
  const section = (name: string, id: string) => ({ ...SECTION_LIBRARY.find((s) => s.name === name)!, id })
  const base = newShow({ title: 'Harbor Lights' })
  const performers: Performer[] = [
    { id: 'a', sectionId: 'flute', number: 1, name: 'Ana Ruiz-McDonald', notes: 'Shares a dot book with F2. Set 4 is yours to call. Watch the drum major in 45.' },
    { id: 'b', sectionId: 'flute', number: 2 },
    { id: 'c', sectionId: 'flute', number: 13, name: 'Bo' },
    { id: 'd', sectionId: 'drum', number: 1, vacant: true },
    { id: 'e', sectionId: 'drum', number: 2, name: 'Maximiliana Featherstonehaugh-Wolverhampton' },
    { id: 'f', sectionId: 'guard', number: 1, name: 'Symbol Smith', label: 'Rifle 7' },
    { id: 'g', sectionId: 'guard', number: 2 },
  ]
  const names = ['1', '2', '2A', '3', '4', '5', '5A', '5B', '6', '7', '8', '9', '10', '11', '12', '13']
  const counts = [0, 16, 8, 12, 8, 24, 8, 8, 16, 32, 8, 16, 6, 5, 16, 8]
  const holds: Record<number, number> = { 0: 8, 2: 4, 5: 8, 9: 16, 15: 12 }
  let spots = performers.map((): Pt => ({ x: at(70), y: 42 + at(38) }))
  const ids = performers.map((p) => p.id)
  const moves = (i: number): Move[] =>
    i === 3 ? [{ kind: 'straight', id: 'm3', performerIds: ids.slice(0, 3), delay: 4 }]
    : i === 4 ? [{ kind: 'curve', id: 'm4', performerIds: ids, bend: 4 }]
    : i === 5 ? [{ kind: 'waypoints', id: 'm5', performerIds: ids, stops: Object.fromEntries(ids.map((id, k) => [id, [{ count: 8, at: { x: -30 + k * 9, y: 25 } }, { count: 16, at: { x: 1.25 + k, y: 60 } }]])) }]
    : i === 6 ? [{ kind: 'follow', id: 'm6', performerIds: ids, path: [spots[0]!, { x: spots[0]!.x + 6, y: spots[0]!.y }], smooth: false }]
    : []
  return {
    ...base,
    sections: [section('Flute', 'flute'), section('Snare', 'drum'), section('Color guard', 'guard')],
    performers,
    music: { ...base.music, marks: [{ count: 8, label: 'A' }, { count: 60, label: 'Out chorus' }] },
    sets: names.map((name, i): DrillSet => {
      // Somebody always stands still, so a card can say "Hold" where a step size goes.
      if (i) spots = spots.map((p, k) => ((i + k) % 5 ? { x: Math.max(-78, Math.min(78, p.x + at(8))), y: Math.max(0, Math.min(84, p.y + at(6))) } : p))
      return {
        ...emptySet(name, counts[i]!),
        hold: holds[i] ?? 0,
        subset: /[A-Z]/.test(name),
        positions: Object.fromEntries(ids.map((id, k) => [id, spots[k]!])),
        facings: (i === 7 ? { a: 90, b: 180, c: 33 } : {}) as Record<string, number>,
        moves: moves(i),
        notes: i === 2 ? [{ id: 'n1', audience: 'Everyone', text: 'Step out on the right foot in 4 counts, 2 behind the line. Hold 8 at the front hash if the tempo sags, then go on count 1.' }] : i === 8 ? [{ id: 'n2', audience: 'Flute', text: 'Label: T9. Set 3 again' }, { id: 'n3', audience: 'Everyone', text: '8 counts' }] : [],
      }
    }),
  }
}

const print = (show: Show, over: Partial<CardOptions> = {}): Sheets =>
  makeCards(makeSheet(show, 0.25), { paper: 'letter', size: 'quarter', people: show.performers.map((p) => p.id), sets: show.sets.map((_, i) => i), order: 'stack', bars: true, steps: 'next', mids: false, notes: true, privateNotes: true, blankRows: 0, stamp: 'Version 3, Dec 25', ...over })
const read = async (sheets: Sheets): Promise<Built & { unread: string[] }> => {
  const parsed = readSheets(await textOf(await writePdf(sheets)))
  const field = FIELD_PRESETS[guessField(parsed).preset]
  return { ...buildShow(parsed, { field, title: '', countsAre: guessCounts(parsed), mirrored: false, groups: groupSections(parsed.people) }), unread: parsed.unread.map((u) => u.text) }
}
/** What is on the paper about a show, so two shows can be held side by side. */
const facts = (show: Show, cut = ''): unknown => ({
  title: show.title,
  sets: show.sets.map((s) => [s.name, s.counts, s.hold, !!s.subset]),
  people: show.performers.map((p) => [labelOf(show, p), p.name?.startsWith('Maximiliana') ? p.name.replace(cut, '') : (p.name ?? ''), !!p.vacant, show.sections.find((s) => s.id === p.sectionId)!.name]).sort(),
  dots: Object.fromEntries(show.performers.map((p) => [labelOf(show, p), show.sets.map((s) => `${s.positions[p.id]!.x || 0},${s.positions[p.id]!.y || 0}`)])),
})

const combinations = (['quarter', 'half', 'full'] as const).flatMap((size) =>
  (['next', 'here', 'off'] as const).flatMap((steps) => [true, false].flatMap((notes) => [true, false].flatMap((mids) => [true, false].map((bars): Partial<CardOptions> => ({ size, steps, notes, mids, bars }))))))
const nameOf = (o: Partial<CardOptions>): string => [o.size, `steps ${o.steps}`, ...(o.notes ? ['notes'] : []), ...(o.mids ? ['halfway points'] : []), ...(o.bars ? ['bars'] : [])].join(', ')

describe('our own dot cards read back exactly', { timeout: 60000 }, () => {
  const show = busyShow()
  it.each(combinations.map((o) => [nameOf(o), o] as const))('%s', async (_, options) => {
    for (const order of ['stack', 'across'] as const) {
      const back = await read(print(show, { ...options, order }))
      expect(back.unread).toEqual([])
      expect(back.findings.filter((f) => f.level === 'check')).toEqual([])
      // The one name too long for a small card is cut on the paper as well.
      const long = back.show.performers.find((p) => p.name?.startsWith('Maximiliana'))!.name!
      const whole = show.performers.find((p) => p.name?.startsWith('Maximiliana'))!.name!
      expect(whole.startsWith(long.replace(/…$/, ''))).toBe(true)
      expect(facts(back.show, long)).toEqual(facts(show, whole))
    }
  })
})

const check = (back: Built & { unread: string[] }): void => {
  expect(back.unread).toEqual([])
  expect(back.findings.filter((f) => f.level === 'check')).toEqual([])
}
const steps = (show: Show): [string, number, number][] => show.sets.map((s) => [s.name, s.counts, s.hold])
/** The furthest anybody came back from where they were, in either direction. */
const furthest = (show: Show, back: Show): number => {
  const byLabel = new Map(back.performers.map((p) => [labelOf(back, p), p.id]))
  return Math.max(...show.performers.flatMap((p) => show.sets.map((s, i) => {
    const [a, b] = [s.positions[p.id]!, back.sets[i]!.positions[byLabel.get(labelOf(show, p))!]!]
    return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))
  })))
}
/** Cards are written to a quarter step. */
const HALF_A_QUARTER = 0.1251
const together = (...parts: Sheets[]): Sheets => {
  const pages = parts.flatMap((p) => Array.from({ length: p.count }, (_, i) => () => p.page(i)))
  return { title: 'All of it', count: pages.length, page: (i) => pages[i]!() }
}

describe('our own dot cards with other choices', { timeout: 120000 }, () => {
  const show = busyShow()
  it('reads A4, blank rows to write in, and no version printed', async () => {
    for (const size of ['quarter', 'half', 'full'] as const) {
      const back = await read(print(show, { size, paper: 'a4', blankRows: 3, stamp: '' }))
      check(back)
      expect(steps(back.show)).toEqual(steps(show))
      expect(furthest(show, back.show)).toBe(0)
    }
  })

  it('reads cards for some of the sets and some of the people', async () => {
    const back = await read(print(show, { sets: [3, 4, 5, 6], people: ['c', 'f'] }))
    check(back)
    expect(back.show.sets.map((s) => [s.name, s.counts, s.hold])).toEqual([['3', 0, 12], ['4', 8, 0], ['5', 24, 8], ['5A', 8, 0]])
    expect(back.show.performers.map((p) => labelOf(back.show, p)).sort()).toEqual(['F13', 'Rifle 7'])
  })

  it.each(['college', 'nfl', 'canadian', 'floor'] as const)('reads a show on the %s field', async (preset) => {
    const field = FIELD_PRESETS[preset]
    const there: Show = { ...show, field, sets: show.sets.map((s) => ({ ...s, moves: [], positions: Object.fromEntries(Object.entries(s.positions).map(([id, p]) => [id, { x: Math.max(-field.width / 2, Math.min(field.width / 2, p.x)), y: Math.min(field.depth, p.y) }])) })) }
    const parsed = readSheets(await textOf(await writePdf(print(there))))
    expect(parsed.unread).toEqual([])
    const back = buildShow(parsed, { field, title: '', countsAre: 'toHere', mirrored: false, groups: groupSections(parsed.people) })
    expect(furthest(there, back.show)).toBeLessThanOrEqual(HALF_A_QUARTER)
  })
})

describe('the sample show', { timeout: 240000 }, () => {
  const show = sampleShow()
  const all = show.sets.map((_, i) => i)
  const people = show.performers.map((p) => p.id)
  const sheet = makeSheet(show, 0.25)

  it.each(['quarter', 'half', 'full'] as const)('comes back whole from %s cards as they print by default', async (size) => {
    const back = await read(print(show, { size, steps: 'here' }))
    check(back)
    expect(back.show.performers).toHaveLength(76)
    expect(steps(back.show)).toEqual(steps(show))
    expect(back.show.sets.reduce((n, s) => n + s.counts + s.hold, 0)).toBe(show.sets.reduce((n, s) => n + s.counts + s.hold, 0))
    expect(furthest(show, back.show)).toBeLessThanOrEqual(HALF_A_QUARTER)
  })

  // A coordinate sheet from elsewhere without holds, in one file with the pages that have them.
  const bare = print({ ...show, sets: show.sets.map((s) => ({ ...s, hold: 0 })) }, { size: 'full', steps: 'off', notes: false, bars: false, people: people.slice(0, 6) })
  const chart = { paper: 'letter' as const, sets: all, view: 'director' as const, notes: true, ink: false, plain: false, stamp: '' }
  it('reads the holds from every page we print them on', async () => {
    const charts = makeCharts(sheet, { ...chart, people, split: 'together', zoom: 'field', labels: 'label', paths: false, ghostNext: false })
    const boards = ([2, 3, 4, 5] as const).map((across) => makeStoryboard(sheet, { ...chart, across }))
    const lists = [true, false].map((on) => makeCountSheet(sheet, { paper: 'letter', sets: all, times: on, moves: on, roomy: on, stamp: '' }))
    for (const pages of [charts, ...boards, ...lists]) {
      const items = await textOf(await writePdf(together(bare, pages)))
      // Our cards say outright that nobody holds, so they have to look like somebody else's here.
      const parsed = readSheets(items.map((i) => (i.str === 'Front to back' ? { ...i, str: 'Front-Back' } : i)))
      const back = buildShow(parsed, { field: show.field, title: '', countsAre: 'toHere', mirrored: false, groups: groupSections(parsed.people) })
      expect(back.show.performers).toHaveLength(6)
      expect(steps(back.show)).toEqual(steps(show))
    }
  })
})
