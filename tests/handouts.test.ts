/** What paper and phones say, and to whom: the wording fixes that came out of the first readers' reviews. */
import { describe, expect, it } from 'vitest'
import { restoreRevision } from '@core/arrange'
import { coordinateOf } from '@core/coords'
import { FIELD_PRESETS } from '@core/field'
import { findPeople } from '@core/find'
import * as ops from '@core/ops'
import { hasWords, plainLetters } from '@core/text'
import type { Move, Pt, Show } from '@core/types'
import { makeCards, type CardOptions } from '@share/cards'
import { makeCharts, makeStoryboard } from '@share/charts'
import { makeCountSheet } from '@share/countsheet'
import { packBook } from '@share/dotbook/encode'
import { openBook, type Book } from '@share/dotbook/format'
import { directions } from '@share/dotbook/help'
import { makeOpenMarch } from '@share/openmarch'
import { noteLines, type Sheets } from '@share/page'
import { dated, isSame, sameDrill, stampOf } from '@share/versions'
import { audienceName, changedSince, faceWords, isHeard, makeSheet, sideWords, strideLabel } from '@share/words'
import { pasteCells, pasteRefusal, refusal, typeCell } from '../src/app/dialogs/countCells'
import { showWith } from './helpers'

const ROUND = 0.25
/** Three trumpets who walk 8 to 5 straight up the field, set after set. */
function marching(sets = 4): { show: Show; ids: string[] } {
  const { show: first, ids } = showWith(3)
  let show = first
  for (let i = 1; i < sets; i++) show = ops.nudge(ops.addSet(show, i - 1, 16), i, ids, 0, 8)
  return { show, ids }
}
const into = (show: Show, index: number, move: Move): Show => ops.mapSet(show, index, (s) => ({ ...s, moves: [move] }))
const wordsOf = (sheets: Sheets): string => Array.from({ length: sheets.count }, (_, i) => sheets.page(i).ops.flatMap((o) => (o.k === 'text' ? [o.s] : [])).join(' ')).join(' ')
const cards = (show: Show, over: Partial<CardOptions> = {}): string => {
  const sheet = makeSheet(show, ROUND)
  return wordsOf(makeCards(sheet, { paper: 'letter', size: 'quarter', people: show.performers.map((p) => p.id), sets: show.sets.map((_, i) => i), order: 'stack', bars: true, steps: 'here', mids: false, notes: true, privateNotes: false, blankRows: 0, stamp: '', ...over }))
}
const phone = (show: Show): Book => openBook(packBook(makeSheet(show, ROUND), { people: show.performers.map((p) => p.id), names: true, notes: true, stamp: '' }))

describe('words a student can use', () => {
  it('turns people by things they can see, never by degrees', () => {
    const said = (d: number): string => faceWords(d)
    expect([0, 90, 180, 270].map(said)).toEqual(['Face front', 'Face side 2', 'Face the back', 'Face side 1'])
    expect([45, 141, -45, 315, 225].map(said)).toEqual(['Face halfway between front and side 2', 'Face halfway between the back and side 2', 'Face halfway between front and side 1', 'Face halfway between front and side 1', 'Face halfway between the back and side 1'])
    expect([20, 70, 112, 160, 340].map(said)).toEqual(['Face front, turned a little to side 2', 'Face side 2, turned a little to the front', 'Face side 2, turned a little to the back', 'Face the back, turned a little to side 2', 'Face front, turned a little to side 1'])
    for (let d = -720; d < 720; d += 7) expect(said(d)).not.toMatch(/\d{2}|°/)
  })
  it('does not ask for a turn that reads the same as before', () => {
    const { show, ids } = marching(3)
    const turned = ops.mapSet(ops.mapSet(show, 1, (s) => ({ ...s, facings: { [ids[0]!]: 90 } })), 2, (s) => ({ ...s, facings: { [ids[0]!]: 93 } }))
    expect(makeSheet(turned, ROUND).dots(ids[0]!).map((d) => d.facing)).toEqual([null, 'Face side 2', null])
  })
  it('keeps "Hold" for the counts after arriving', () => {
    expect([Infinity, 33, 8, 7.99, 6.39].map((s) => strideLabel(s))).toEqual(['Stand still', 'Tiny steps', '8 to 5', '7.9 to 5', '6.3 to 5'])
    expect([Infinity, 33, 8].map((s) => strideLabel(s, true))).toEqual(['Still', 'Tiny', '8:5'])
    const { show } = marching(2)
    const still = ops.addSet(show, 1, 8)
    expect(cards(still)).toContain('Stand still')
    expect(cards(still)).not.toContain('Hold')
  })
  it('names the goal line, on paper and in the help', () => {
    const { highSchool: field } = FIELD_PRESETS
    const on = coordinateOf({ x: -80, y: 0 }, field)
    const beside = coordinateOf({ x: 82, y: 0 }, field)
    expect([sideWords(on, field, 'full'), sideWords(on, field, 'short')]).toEqual(['Side 1: on goal line', 'S1: on goal'])
    expect([sideWords(beside, field, 'full'), sideWords(beside, field, 'short')]).toEqual(['Side 2: 2 outside goal line', 'S2: 2 out goal'])
    expect(directions({ field, rounding: ROUND }, { x: 82, y: 4 })).toEqual(['Go to side 2 and find the goal line. From there, go 2 steps away from the 50.', 'From the front side line, go 4 steps away from the stands.'])
  })
  it('says a dot as directions, for every field', () => {
    const say = (kind: 'highSchool' | 'floor' | 'canadian', at: Pt): string => directions({ field: FIELD_PRESETS[kind], rounding: ROUND }, at).join(' ')
    expect(say('highSchool', { x: 0, y: 28 })).toBe('Stand on the 50 yard line. Stand right on the front hash.')
    expect(say('highSchool', { x: -11, y: 26 })).toBe('Go to side 1 and find the 45 yard line. From there, go 3 steps away from the 50. From the front hash, go 2 steps toward the stands.')
    expect(say('highSchool', { x: 7, y: 60 })).toBe('Go to side 2 and find the 45 yard line. From there, go 1 step toward the 50. From the back hash, go 4 steps away from the stands.')
    expect(say('canadian', { x: 2, y: 0 })).toBe('Start on the 55 yard line. Go 2 steps onto side 2. Stand right on the front side line.')
    expect(say('floor', { x: -8, y: 3 })).toBe('Go to side 1. Stand on the 8-step line. From the front edge, go 3 steps away from the audience.')
  })
})

describe('a freeze in the middle of a move', () => {
  const at = { x: 0, y: 24 }
  const frozen = (stops: { count: number; at: Pt }[]): { show: Show; id: string } => {
    const { show, ids } = marching(2)
    return { show: into(show, 1, { id: 'm', kind: 'waypoints', performerIds: [ids[0]!], stops: { [ids[0]!]: stops } }), id: ids[0]! }
  }
  const lines = ({ show, id }: { show: Show; id: string }): string[] => makeSheet(show, ROUND).dots(id)[1]!.how
  it('is one instruction', () => {
    expect(lines(frozen([{ count: 6, at }, { count: 10, at }]))).toEqual(['Stand still, counts 6 to 10: On 50, 4 in front of FH'])
    expect(lines(frozen([{ count: 6, at }]))).toEqual(['Count 6: On 50, 4 in front of FH'])
  })
  it('at either end is waiting and arriving early', () => {
    expect(lines(frozen([{ count: 4, at: { x: 0, y: 20 } }]))).toEqual(['Wait 4 counts, then go'])
    expect(lines(frozen([{ count: 12, at: { x: 0, y: 28 } }]))).toEqual(['Arrive on count 12'])
  })
  it('is not told a second time as the halfway point, on cards or phones', () => {
    const { show, id } = frozen([{ count: 6, at }, { count: 10, at }])
    expect(cards(show, { mids: true, people: [id] })).not.toContain('ct 8')
    // Without the instructions on the card, the halfway point is the only word about it.
    expect(cards(show, { mids: true, notes: false, people: [id] })).toContain('ct 8')
    const dots = phone(show).dots
    expect(dots[0]![1]).toMatchObject({ lines: ['Stand still, counts 6 to 10: On 50, 4 in front of FH'], mid: { count: 8, told: true } })
    expect(dots[1]![1]!.mid).toMatchObject({ count: 8, told: false })
  })
})

describe('the key on a card', () => {
  const { show } = marching(3)
  it('explains every short word it uses, and no others', () => {
    const text = cards(show)
    expect(text).toContain('S1, S2: left and right of the 50, seen from the stands.')
    expect(text).toContain('FH: front hash.')
    expect(text).not.toContain('BSL:')
    expect(text).not.toContain('Tiny:')
    const low = ops.nudge(ops.addSet(show, 2, 32), 3, show.performers.map((p) => p.id), 1, -32)
    expect(cards(ops.nudge(low, 1, [show.performers[0]!.id], 0, -7.5))).toMatch(/FSL: front side line\..*Tiny: steps under 6 inches\./)
  })
  it('stays beside the note about changes', () => {
    const marked = ops.takeRevision(show, 'Camp')
    const now = ops.nudge(marked, 1, [show.performers[0]!.id], 2, 0)
    const text = cards(now, { changes: changedSince(makeSheet(now, ROUND), marked.revisions[0]!) })
    expect(text).toContain('Bar at the edge: changed since Camp.')
    expect(text).toContain('S1, S2:')
  })
  it('talks about edges on a floor, which has no hashes or yard lines', () => {
    const text = cards({ ...show, field: FIELD_PRESETS.floor })
    expect(text).toMatch(/left and right of the center, seen from the stands/)
    expect(text).toMatch(/[FB]E: (front|back) edge\./)
    expect(text).not.toMatch(/hash|the 50/)
  })
})

describe('private notes about people', () => {
  const { show, ids } = marching(2)
  const secret = ops.updatePerformer(show, ids[0]!, { notes: 'Knee brace, weak ankle' })
  it('print only when asked for, and never leave in a file for others', () => {
    expect(cards(secret)).not.toContain('Knee')
    expect(cards(secret, { privateNotes: true })).toContain('Knee')
    expect(JSON.stringify(phone(secret))).not.toContain('Knee')
    expect(makeOpenMarch(makeSheet(secret, ROUND))).not.toContain('Knee')
  })
})

describe('what changed since a version', () => {
  const { show, ids } = marching(4)
  const before = ops.takeRevision(show, 'Camp')
  const since = (now: Show) => changedSince(makeSheet(now, ROUND), before.revisions[0]!)
  const marked = (now: Show): Record<string, string[]> => Object.fromEntries([...since(now).sets].map(([id, sets]) => [id, now.sets.filter((s) => sets.has(s.id)).map((s) => s.name)]))
  const [a, b, c] = ids as [string, string, string]

  it('is nothing for the same show', () => {
    expect(since(before).people.size).toBe(0)
    expect(isSame(before, before.revisions[0]!)).toBe(true)
  })
  it('marks a facing, a count and a name', () => {
    expect(marked(ops.mapSet(before, 2, (s) => ({ ...s, facings: { [a]: 90 } })))).toEqual({ [a]: ['3', '4'] })
    expect(marked(ops.mapSet(before, 2, (s) => ({ ...s, counts: 12 })))).toEqual({ [a]: ['3'], [b]: ['3'], [c]: ['3'] })
    expect(marked(ops.updateSet(before, 2, { name: '3X' }))).toEqual({ [a]: ['3X'], [b]: ['3X'], [c]: ['3X'] })
  })
  it('marks the walk as well as the dot', () => {
    expect(marked(ops.nudge(before, 1, [a], 3, 0))).toEqual({ [a]: ['2', '3'] })
    const bent = into(before, 2, { id: 'm', kind: 'curve', performerIds: [b], bend: 4 })
    expect(marked(bent)).toEqual({ [b]: ['3'] })
    const more = into(before, 2, { id: 'm', kind: 'curve', performerIds: [b], bend: 6 })
    const kept = ops.takeRevision(bent, 'Bent')
    expect([...changedSince(makeSheet({ ...kept, sets: more.sets }, ROUND), kept.revisions.at(-1)!).people]).toEqual([b])
  })
  it('puts a new step size on the line that prints it', () => {
    const now = ops.nudge(before, 2, [a], 0, 4)
    const bars = (steps: CardOptions['steps']): number => {
      const sheet = makeSheet(now, ROUND)
      const page = makeCards(sheet, { paper: 'letter', size: 'full', people: [a], sets: [0, 1, 2, 3], order: 'stack', bars: true, steps, mids: false, notes: false, privateNotes: false, blankRows: 0, stamp: '', changes: changedSince(sheet, before.revisions[0]!) }).page(0)
      return page.ops.filter((o) => o.k === 'rect' && o.fill && o.w < 5).length
    }
    // Sets 3 and 4 changed. With the walk out beside each dot, set 2 shows the new step into 3.
    expect([bars('here'), bars('next')]).toEqual([2, 3])
  })
  it('reads the old sheet on the field it was written for', () => {
    const college = { ...before, field: FIELD_PRESETS.college }
    // The front hash went from 28 steps to 32, so every dot measured from it reads differently.
    expect(since(college).people).toEqual(new Set(ids))
    expect(since(college).was(a, before.sets[1]!.id)!.spot).toMatchObject({ ref: 'front hash', yDir: 'on' })
    expect(sameDrill(college)).toBeNull()
  })
  it('gives the field back with the version', () => {
    const college = { ...before, field: FIELD_PRESETS.college }
    const back = restoreRevision(college, before.revisions[0]!)
    expect(back.field).toEqual(FIELD_PRESETS.highSchool)
    expect(isSame(back, before.revisions[0]!)).toBe(true)
  })
  it('says the day once', () => {
    const day = new Date(2026, 11, 25)
    expect(dated('Handed out Dec 25', day)).toBe('Handed out Dec 25, 2026')
    expect(dated('Handed out 25 Dec', day)).toBe('Handed out Dec 25, 2026')
    expect(dated('Handed out Dec 25, 2026', day)).toBe('Handed out Dec 25, 2026')
    expect(dated('Version 2', day)).toBe('Version 2, Dec 25, 2026')
    expect(dated('Before Dec 2', day)).toBe('Before Dec 2, Dec 25, 2026')
    expect(stampOf({ ...before, revisions: [] }, 'Handed out Dec 25', day)).toBe('Handed out Dec 25, 2026')
  })
})

describe('notes', () => {
  it('for a deleted section stay, and say that nobody gets them', () => {
    const { show, ids } = marching(2)
    const other = ops.addSection(show, { ...show.sections[0]!, id: 'flutes', name: 'Flute', code: 'F' })
    const noted = ops.mapSet(other, 1, (s) => ({ ...s, notes: [{ id: 'n1', audience: 'tpt', text: 'Horns up' }, { id: 'n2', audience: 'all', text: 'Breathe' }] }))
    expect(isHeard('tpt', noted)).toBe(true)
    expect(isHeard('flutes', noted)).toBe(false)
    const next = ops.removeSection(noted, 'tpt')
    expect(next.sets[1]!.notes.map((n) => [audienceName(n.audience, next), n.text])).toEqual([['Trumpet (deleted)', 'Horns up'], ['Everyone', 'Breathe']])
    expect(isHeard(next.sets[1]!.notes[0]!.audience, next)).toBe(false)
    // Nobody new may inherit it by standing in a section with the same name.
    const again = ops.addPerformers(ops.addSection(next, { ...show.sections[0]!, id: 'tpt2' }), 'tpt2', 2, { x: 0, y: 0 }).show
    expect(isHeard(next.sets[1]!.notes[0]!.audience, again)).toBe(false)
    expect(ids).toHaveLength(3)
  })
  it('are whole on the storyboard and the count sheet, and say who they are for', () => {
    const { show } = marching(4)
    const long = 'Leave on count 1, two by two, and keep the horn angle ten degrees above the box in front of you until everyone has arrived on count 16, then breathe together and stop. '.repeat(3).trim()
    const noted = ops.mapSet(show, 1, (s) => ({ ...s, notes: [{ id: 'n1', audience: 'tpt', text: long }, { id: 'n2', audience: 'guard', text: 'Flags low' }] }))
    const sheet = makeSheet(noted, ROUND)
    const all = noted.sets.map((_, i) => i)
    for (const across of [2, 3, 4, 5] as const) {
      const board = makeStoryboard(sheet, { paper: 'letter', sets: all, across, view: 'director', notes: true, ink: false, plain: false, stamp: '' })
      expect(wordsOf(board).replace(/\s+/g, ' ')).toContain(`Trumpet: ${long}`)
      expect(wordsOf(board).replace(/\s+/g, ' ')).toContain('Guard: Flags low')
      for (let i = 0; i < board.count; i++) for (const o of board.page(i).ops) if (o.k === 'text') expect(o.y).toBeLessThan(792 - 18)
    }
    expect(wordsOf(makeCountSheet(sheet, { paper: 'letter', sets: all, times: true, moves: true, roomy: false, stamp: '' })).replace(/\s+/g, ' ')).toContain(`Trumpet: ${long}`)
  })
  it('keep a long section name in one piece', () => {
    const lines = noteLines('Mellophones and French horns', 'Horns up on 5', 120, 9)
    expect(lines.map((l) => l.lead + l.text).join(' ')).toBe('Mellophones and French horns: Horns up on 5')
    expect(noteLines('Guard', 'Up', 200, 9)).toEqual([{ lead: 'Guard: ', text: 'Up' }])
  })
})

describe('finding a name', () => {
  it('ignores accents, marks and capitals', () => {
    const names: [string, string][] = [['Zoë', 'zoe'], ['Núñez', 'nunez'], ['Łukasz', 'lukasz'], ['Nguyễn', 'NGUYEN'], ['Đặng', 'dang'], ['Bjørn Åse', 'bjorn ase'], ['Weiß', 'weiss'], ['O’Brien', 'obrien'], ['Smith-Jones', 'smith jones'], ['İpek Işık', 'ipek isik']]
    for (const [name, typed] of names) {
      expect(hasWords(`T4 ${name} Trumpet`, typed), typed).toBe(true)
      expect(hasWords(`T4 ${name} Trumpet`, name), name).toBe(true)
    }
    expect(plainLetters('Łódź')).toBe('lodz')
    expect(hasWords('T4 Zoë Núñez', 'nunez t4')).toBe(true)
    expect(hasWords('T4 Zoë Núñez', '')).toBe(true)
    expect(hasWords('T4 Zoë Núñez', 'zoey')).toBe(false)
  })
  it('works the same in the app', () => {
    const { show, ids } = marching(2)
    const named = ops.updatePerformer(show, ids[1]!, { name: 'Łukasz Nguyễn' })
    expect(findPeople(named, 'nguyen').map((m) => m.ids)).toEqual([[ids[1]]])
  })
})

describe('what a chart leaves out', () => {
  /** Words outside every clipped picture: the ones that surely reach the paper. */
  const plainWords = (show: Show): { words: string; numbersAt: number[] } => {
    const people = show.performers.map((p) => p.id)
    const { ops: drawn } = makeCharts(makeSheet(show, ROUND), { paper: 'letter', sets: [0], people, split: 'together', view: 'director', zoom: 'field', labels: 'label', paths: false, ghostNext: false, notes: true, ink: false, plain: false, stamp: '' }).page(0)
    let deep = 0
    const words = drawn.filter((o) => (o.k === 'clip' ? deep++ : o.k === 'end' ? deep-- : 0, !deep)).flatMap((o) => (o.k === 'text' ? [o] : []))
    return { words: words.map((t) => t.s).join(' '), numbersAt: words.filter((t) => t.s === '50').map((t) => t.x) }
  }
  it('says so under the picture when labels do not fit', () => {
    const { show } = showWith(300)
    const crowd = { ...show, sets: show.sets.map((s) => ({ ...s, forms: [], positions: Object.fromEntries(show.performers.map((p, i) => [p.id, { x: (i % 20) * 0.5, y: 20 + Math.floor(i / 20) * 0.5 }])) })) }
    expect(plainWords(crowd).words).toMatch(/\d+ labels do not fit here/)
  })
  it('names somebody far off the field, and does not shrink the field for them', () => {
    const { show, ids } = showWith(8)
    const lost = ops.setPositions(show, 0, { [ids[2]!]: { x: 700, y: 30 } })
    expect(plainWords(lost).words).toContain('T3 is too far off the field to show')
    expect(plainWords(lost).numbersAt).toEqual(plainWords(show).numbersAt)
    expect(plainWords(show).words).not.toContain('too far')
  })
})

describe('numbers the count sheet cannot take', () => {
  const { show } = marching(4)
  it('change nothing and say what is allowed', () => {
    for (const text of ['1000', 'abc', '0', '-4', '1.5', '']) {
      expect(typeCell(show, 1, 'counts', text, 'slides'), text).toBe(show)
      expect(refusal('counts', text)).toBe('Counts can be a whole number from 1 to 512, or a sum like 8+8.')
    }
    expect(refusal('hold', '600')).toBe('A hold can be a whole number from 0 to 512, or a sum like 8+8.')
    expect(['16', '8+8', '512'].map((t) => refusal('counts', t))).toEqual([null, null, null])
    expect(['', '0', '8'].map((t) => refusal('hold', t))).toEqual([null, null, null])
    expect(refusal('note', 'abc')).toBeNull()
    expect(typeCell(show, show.sets.length, 'counts', '1000', 'slides')).toBe(show)
  })
  it('are named after a paste, while the rest goes in', () => {
    const text = 'soon\t8\n24\t\n1000\t600'
    expect(pasteCells(show, 1, 'counts', text, 'slides').sets.slice(1).map((s) => [s.counts, s.hold])).toEqual([[16, 8], [24, 0], [16, 0]])
    expect(pasteRefusal('counts', text)).toBe('“soon”, “1000”, “600” changed nothing. Counts can be a whole number from 1 to 512, or a sum like 8+8.')
    expect(pasteRefusal('counts', '16\t8\n\n24')).toBeNull()
  })
})
