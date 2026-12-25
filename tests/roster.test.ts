import { describe, expect, it } from 'vitest'
import { newShow, SECTION_LIBRARY } from '@core/create'
import { FIELD_PRESETS } from '@core/field'
import { calmName, firstLast } from '@core/names'
import * as ops from '@core/ops'
import { applyRoster, entriesOf, freeCode, guessSections, matchSection, moveSection, planRoster, readRoster, renumberSection, rosterSections, type RosterEntry } from '@core/roster'
import { startShow } from '@core/starts'
import type { Show } from '@core/types'

const read = (text: string): RosterEntry[] => entriesOf(readRoster(text))
const band = (): Show => {
  let show = newShow()
  for (const [code, n] of [['T', 4], ['C', 3], ['S', 2]] as const) {
    show = ops.addSection(show, { ...SECTION_LIBRARY.find((s) => s.code === code)!, id: code })
    show = ops.addPerformers(show, code, n).show
  }
  return show
}
const nameAt = (show: Show, label: string): string | undefined => show.performers.find((p) => ops.labelOf(show, p) === label)?.name

describe('reading a roster', () => {
  it('reads rows pasted from a spreadsheet with titles', () => {
    const t = readRoster('Last Name\tFirst Name\tGrade\tInstrument\r\nLopez\tAva\t11\tTrumpet\r\nO’Brien\tSam\t9\tClarinet 2\r\n')
    expect(t.roles).toEqual(['last', 'first', 'ignore', 'section'])
    expect(entriesOf(t)).toEqual([{ name: 'Ava Lopez', section: 'Trumpet', spot: '' }, { name: 'Sam O’Brien', section: 'Clarinet 2', spot: '' }])
  })
  it('works out columns without titles', () => {
    expect(read('Ava Lopez,Trumpet,10\nSam Reed,Clarinet,12\nKim Tran,Snare,9')).toEqual([
      { name: 'Ava Lopez', section: 'Trumpet', spot: '' }, { name: 'Sam Reed', section: 'Clarinet', spot: '' }, { name: 'Kim Tran', section: 'Snare', spot: '' },
    ])
  })
  it('reads quoted "Last, First" from a gradebook export', () => {
    expect(read('"Lopez, Ava","Trumpet"\n"Reed, Sam","Clarinet"').map((e) => e.name)).toEqual(['Ava Lopez', 'Sam Reed'])
    expect(read('Student,Section\n"Lopez, Ava",Trumpet\n"Reed, Sam",Clarinet').map((e) => e.name)).toEqual(['Ava Lopez', 'Sam Reed'])
  })
  it('reads an unquoted last, first list', () => {
    expect(read('Lopez, Ava\nReed, Sam\nTran, Kim').map((e) => e.name)).toEqual(['Ava Lopez', 'Sam Reed', 'Kim Tran'])
  })
  it('reads spot numbers', () => {
    expect(read('Spot,Name\nT4,Ava Lopez\nC 12,Sam Reed')).toEqual([{ name: 'Ava Lopez', section: '', spot: 'T4' }, { name: 'Sam Reed', section: '', spot: 'C12' }])
  })
  it('reads names under section headings', () => {
    expect(read('Trumpets (2):\n1. Ava Lopez\n2. Sam\n\nColor Guard\n- Kim Tran\n')).toEqual([
      { name: 'Ava Lopez', section: 'Trumpets', spot: '' }, { name: 'Sam', section: 'Trumpets', spot: '' }, { name: 'Kim Tran', section: 'Color Guard', spot: '' },
    ])
  })
  it('reads a bare list of names, one word or several', () => {
    expect(read('Ava\nSam\nKim Tran').map((e) => e.name)).toEqual(['Ava', 'Sam', 'Kim Tran'])
    expect(read('  \n ')).toEqual([])
  })
  it('does not lose the first student when there are no titles', () => {
    expect(read('Lopez\tAva\tTrumpet\nReed\tSam\tClarinet')).toHaveLength(2)
  })
  it('ignores emails and empty columns', () => {
    const t = readRoster('Name,,Email,Instrument\nAva Lopez,,ava@example.com,Tpt\nSam Reed,,sam@example.com,Clar.')
    expect(t.roles).toEqual(['name', 'ignore', 'section'])
  })
  it('keeps names with accents, hyphens and several parts', () => {
    expect(read('Zoë Smith-Jones\tFlute\nJosé de la Cruz\tFlute\nBjörn Åkesson\tTuba').map((e) => e.name)).toEqual(['Zoë Smith-Jones', 'José de la Cruz', 'Björn Åkesson'])
  })
})

describe('section names', () => {
  it.each([
    ['1st Trumpet', 'T'], ['Tpt.', 'T'], ['Trumpet II', 'T'], ['Alto Saxophone', 'A'], ['Bari Sax', 'R'], ['Tenor Sax', 'X'], ['tenors', 'Q'], ['Quads', 'Q'],
    ['F Horn', 'M'], ['Euphonium', 'E'], ['Tubas', 'U'], ['Colorguard', 'G'], ['Percussion - Snare', 'S'], ['Bass Drums', 'D'], ['Flutes', 'F'], ['Bass Clarinet', 'C'], ['Drum Majors', 'DM'], ['Cymbals', 'Y'],
  ])('knows %s', (text, code) => {
    expect(matchSection(text, [])).toEqual({ to: { kind: 'new', code }, sure: true })
  })
  it.each([
    ['T-bone', 'B'], ['Bb Clarinet', 'C'], ['B-flat clarinet', 'C'], ['Eb Clar.', 'C'], ['Horn in F', 'M'], ['C Flute', 'F'], ['BBb Tuba', 'U'],
    ['Baritone TC', 'E'], ['Baritone T.C.', 'E'], ['Baritone (BC)', 'E'], ['Euphonium bass clef', 'E'], ['A. Sax', 'A'], ['B Sax', 'R'], ['Sax, Alto', 'A'], ['Saxophone (Tenor)', 'X'], ['altosax', 'A'],
    ['Trumpet III', 'T'], ['3rd Trombones', 'B'], ['Trumpet (Section Leader)', 'T'], ['Bass 2', 'D'], ['Bass Drum 4', 'D'],
    ['Perc-Snare', 'S'], ['Perc - Tenor', 'Q'], ['Drumline/Bass', 'D'], ['Low Brass - Trombone', 'B'], ['Woodwind: Bari', 'R'],
    ['Color Guard - Rifle', 'G'], ['Flags', 'G'], ['Weapon Line', 'G'], ['Dance team', 'G'], ['Guard Captain', 'G'], ['Head Drum Major', 'DM'], ['D.M.', 'DM'],
    ['Flutte', 'F'], ['Clarinett', 'C'], ['Trumpt', 'T'], ['Trumept', 'T'], ['Alto Saxaphone', 'A'], ['Color Gaurd', 'G'], ['Symbals', 'Y'], ['Melophone', 'M'], ['Euphonuim', 'E'], ['Souzaphone', 'U'],
  ])('reads %s', (text, code) => {
    expect(matchSection(text, [])).toEqual({ to: { kind: 'new', code }, sure: true })
  })
  it.each([['Percussion', 'S'], ['Sax', 'A'], ['Tenor', 'X'], ['Low brass', 'E'], ['Tuba/Bass guitar', 'U']])('guesses %s, and says it is a guess', (text, code) => {
    expect(matchSection(text, [])).toEqual({ to: { kind: 'new', code }, sure: false })
  })
  it.each(['Marimba', 'Cello', 'Oboe', 'Basson', 'Bass Guitar', 'English Horn', 'Percussion - Marimba', 'Pit', 'Manager', 'n/a'])('does not pass %s off as something else', (text) => {
    expect(matchSection(text, [])).toBeNull()
  })
  it('puts someone with two instruments where others already are', () => {
    const people = (...sections: string[]): RosterEntry[] => sections.map((section) => ({ name: 'Ava', section, spot: '' }))
    expect(guessSections(people('Flute', 'Picc/Flute'), []).map['Picc/Flute']).toBe('new:F')
    expect(guessSections(people('Flute', 'Picc/Flute', 'Piccolo'), []).map['Picc/Flute']).toBe('new:P')
    expect(guessSections(people('Flute', 'Picc/Flute'), []).check).toEqual(['Picc/Flute'])
  })
  it('prefers sections already in the show', () => {
    const show = ops.updateSection(band(), 'T', { name: 'Trumpets' })
    expect(matchSection('trumpet 3', show.sections)).toEqual({ to: { kind: 'have', sectionId: 'T' }, sure: true })
    expect(matchSection('Marimba', show.sections)).toBeNull()
  })
})

describe('putting names on spots', () => {
  const list = 'Name,Section\nAva Lopez,Trumpet\nSam Reed,Trumpet\nKim Tran,Clarinet\nLee Park,Snare\nJo Hill,Snare\nMax Day,Snare\nPat Roe,Bassoon'
  it('fills blanks in number order and says what is left', () => {
    const show = band()
    const entries = read(list)
    const map = { ...guessSections(entries, show.sections).map, Bassoon: '' }
    const plan = planRoster(show, entries, map, { replace: false })
    expect(plan.seat.map((s) => `${s.label} ${s.name}`)).toEqual(['T1 Ava Lopez', 'T2 Sam Reed', 'C1 Kim Tran', 'S1 Lee Park', 'S2 Jo Hill'])
    expect(plan.extra).toEqual([{ section: 'S', names: ['Max Day'] }])
    expect(plan.skipped.map((e) => e.name)).toEqual(['Pat Roe'])
    expect(plan.open).toEqual(['T3', 'T4', 'C2', 'C3'])
    const next = applyRoster(show, plan, { replace: false, addExtra: true })
    expect(nameAt(next, 'T2')).toBe('Sam Reed')
    expect(nameAt(next, 'S3')).toBe('Max Day')
    expect(next.sets.every((s) => next.performers.every((p) => s.positions[p.id]))).toBe(true)
  })
  it('changes nothing the second time', () => {
    const show = band()
    const entries = read(list)
    const { map } = guessSections(entries, show.sections)
    const opts = { replace: false }
    const once = applyRoster(show, planRoster(show, entries, map, opts), { ...opts, addExtra: true })
    const again = planRoster(once, entries, guessSections(entries, once.sections).map, opts)
    expect([again.seat, again.extra, again.same]).toEqual([[], [], 7])
  })
  it('can start over, clearing names that are not on the new list', () => {
    let show = band()
    show = ops.updatePerformer(show, show.performers[0]!.id, { name: 'Old Name' })
    show = ops.updatePerformer(show, show.performers[3]!.id, { name: 'Gone Too' })
    const entries = read('Ava Lopez,Trumpet\nSam Reed,Trumpet')
    const plan = planRoster(show, entries, guessSections(entries, show.sections).map, { replace: true })
    expect(plan.seat[0]).toMatchObject({ name: 'Ava Lopez', was: 'Old Name' })
    const next = applyRoster(show, plan, { replace: true, addExtra: false })
    expect([nameAt(next, 'T1'), nameAt(next, 'T2'), nameAt(next, 'T4')]).toEqual(['Ava Lopez', 'Sam Reed', undefined])
  })
  it('seats people by spot, and fills vacancies', () => {
    let show = band()
    show = ops.updatePerformer(show, show.performers[2]!.id, { vacant: true })
    const entries = read('Spot,Name\nT3,Ava Lopez\nC2,Sam Reed')
    const next = applyRoster(show, planRoster(show, entries, {}, { replace: false }), { replace: false, addExtra: false })
    const t3 = next.performers.find((p) => p.name === 'Ava Lopez')!
    expect([ops.labelOf(next, t3), t3.vacant, nameAt(next, 'C2')]).toEqual(['T3', undefined, 'Sam Reed'])
  })
  it('adds sections the show does not have', () => {
    const show = band()
    const entries = read('Ava Lopez,Flute\nSam Reed,Flute')
    const { map } = guessSections(entries, show.sections)
    expect(map).toEqual({ Flute: 'new:F' })
    const next = applyRoster(show, planRoster(show, entries, map, { replace: false }), { replace: false, addExtra: true })
    expect(next.sections.at(-1)!.name).toBe('Flute')
    expect(nameAt(next, 'F2')).toBe('Sam Reed')
  })
})

describe('names', () => {
  it('turns the odd "Last, First" around and calms capitals, keeping what was typed', () => {
    const entries = read('Name\tInstrument\nEmma Jackson\tFlute\nYoung, Noah\tFlute\nKIM, ABIGAIL\tAlto Sax\nJT Lee\tTuba\nSmith, John, Jr.\tTuba')
    expect(entries.map((e) => e.name)).toEqual(['Emma Jackson', 'Noah Young', 'Abigail Kim', 'JT Lee', 'John Smith Jr.'])
    expect(entries.map((e) => e.typed)).toEqual([undefined, 'Young, Noah', 'KIM, ABIGAIL', undefined, 'Smith, John, Jr.'])
  })
  it('keeps the section of a "Last, First" in a list split at commas', () => {
    expect(read('Emma Jackson,Flute,11\nYoung, Noah,Flute,10\nAva Torres,Clarinet,9')).toEqual([
      { name: 'Emma Jackson', section: 'Flute', spot: '' }, { name: 'Noah Young', section: 'Flute', spot: '', typed: 'Young, Noah' }, { name: 'Ava Torres', section: 'Clarinet', spot: '' },
    ])
  })
  it('does not turn a whole last, first column into a list of changes', () => {
    expect(read('"Lopez, Ava",Flute\n"REED, SAM",Flute\n"Tran, Kim",Flute').map((e) => e.typed)).toEqual([undefined, 'REED, SAM', undefined])
  })
  it.each([
    ['MCDONALD, RYAN', 'Ryan McDonald'], ["O'BRIEN, SEAN", "Sean O'Brien"], ['NIA O’NEAL', 'Nia O’Neal'], ['DE LA CRUZ, JOSE', 'Jose de la Cruz'], ['SMITH-JONES, MARY-KATE', 'Mary-Kate Smith-Jones'],
    ["DE'ANDRE HUNTER", "De'Andre Hunter"], ['JT KIM', 'JT Kim'], ['J.T. SMITH', 'J.T. Smith'], ['JO LI', 'Jo Li'], ['JOHN SMITH III', 'John Smith III'], ['ANH VAN NGUYEN', 'Anh Van Nguyen'], ['VI TRAN', 'Vi Tran'],
    ['ZOË ÅKESSON', 'Zoë Åkesson'], ['Mary Ann SMITH', 'Mary Ann Smith'], ['emma jackson', 'Emma Jackson'], ['WILLIAM (WILL) DAY', 'William (Will) Day'], ['ABIGAIL MACDONALD', 'Abigail MacDonald'], ['MACY MACK', 'Macy Mack'],
    ['DeShawn McKay', 'DeShawn McKay'], ['Maria de la Cruz', 'Maria de la Cruz'], ['bell hooks', 'Bell Hooks'],
  ])('prints %s as %s', (typed, name) => {
    expect(calmName(firstLast(typed))).toBe(name)
  })
  it('leaves a comma alone when no first name follows it', () => {
    expect(entriesOf({ header: null, rows: [['Ava Lopez, Captain'], ['Sam Reed, Trumpet'], ['Kim Tran']], roles: ['name'] }).map((e) => e.name)).toEqual(['Ava Lopez, Captain', 'Sam Reed, Trumpet', 'Kim Tran'])
  })
})

describe('nobody is dropped', () => {
  const list = 'Name\tInstrument\nAva Lopez\tFlute\nSam Reed\tPicc/Flute\nKim Tran\tMarimba\nLee Park\tmarimba player\nJo Hill\t\nMax Day\tManager\nPat Roe\tMellophone'
  it('starts a section for what it does not know, and asks about it', () => {
    const entries = read(list)
    const { map, check } = guessSections(entries, [])
    expect(map).toEqual({ Flute: 'new:F', 'Picc/Flute': 'new:F', Marimba: 'own:Marimba', 'marimba player': 'own:marimba player', '': 'own:No section yet', Manager: 'own:Manager', Mellophone: 'new:M' })
    expect(check).toEqual(['Picc/Flute', 'Marimba', 'marimba player', '', 'Manager'])
    const sections = rosterSections(entries, { ...map, 'marimba player': 'own:Marimba' })
    expect(sections.map((s) => [s.section.name, s.section.code, s.names])).toEqual([
      ['Flute', 'F', ['Ava Lopez', 'Sam Reed']], ['Mellophone', 'M', ['Pat Roe']], ['Marimba', 'MA', ['Kim Tran', 'Lee Park']], ['No section yet', 'N', ['Jo Hill']], ['Manager', 'MAN', ['Max Day']],
    ])
    expect(sections.reduce((n, s) => n + s.count, 0)).toBe(entries.length)
    const show = startShow({ title: '', ensemble: '', field: FIELD_PRESETS.highSchool, bpm: 144, sections, picture: 'arcs', sets: 2, countsPerSet: 16 })
    expect(show.performers.map((p) => p.name).sort()).toEqual(entries.map((e) => e.name).sort())
    expect(new Set(show.performers.map((p) => ops.labelOf(show, p))).size).toBe(7)
  })
  it('leaves people out only when told to', () => {
    const entries = read(list)
    const { map } = guessSections(entries, [])
    expect(rosterSections(entries, { ...map, Manager: '' }).reduce((n, s) => n + s.count, 0)).toBe(6)
  })
  it('adds them to a show that is already written, and finds the section again next time', () => {
    const show = band()
    const entries = read('Name,Instrument\nAva Lopez,Trumpet\nKim Tran,Marimba\nSam Reed,Marimba\nJo Hill,')
    const { map } = guessSections(entries, show.sections)
    const next = applyRoster(show, planRoster(show, entries, map, { replace: false }), { replace: false, addExtra: true })
    expect(next.sections.slice(-2).map((s) => s.name)).toEqual(['Marimba', 'No section yet'])
    expect([nameAt(next, 'MA2'), nameAt(next, 'N1')]).toEqual(['Sam Reed', 'Jo Hill'])
    const again = guessSections(entries, next.sections)
    expect(again.check).toEqual([])
    expect(planRoster(next, entries, again.map, { replace: false }).same).toBe(4)
  })
  it('asks nothing about people who have a spot', () => {
    expect(guessSections(read('Spot,Name\nT3,Ava Lopez\nC2,Sam Reed'), band().sections).check).toEqual([])
  })
  it('reads headings for parts of the band, but not a student called Bell', () => {
    expect(read('Woodwinds\nAva Lopez\n\nMallets\nSam Reed\nBell').map((e) => [e.name, e.section])).toEqual([['Ava Lopez', 'Woodwinds'], ['Sam Reed', 'Mallets'], ['Bell', 'Mallets']])
    expect(read('Trumpets\nAva Horne\nSam Clarin').map((e) => e.section)).toEqual(['Trumpets', 'Trumpets'])
  })
})

describe('keeping sections in order', () => {
  const labels = (show: Show): string => show.performers.map((p) => ops.labelOf(show, p)).join(' ')
  it('moves a section and its people together', () => {
    const next = moveSection(band(), 'C', -1)
    expect(labels(next)).toBe('C1 C2 C3 T1 T2 T3 T4 S1 S2')
    expect(moveSection(next, 'C', -1)).toBe(next)
    expect(moveSection(next, 'S', 1)).toBe(next)
  })
  it('closes holes in the numbering', () => {
    const show = band()
    const next = renumberSection(ops.removePerformers(show, [show.performers[1]!.id], 'gap'), 'T', 'listed')
    expect(labels(next)).toBe('T1 T2 T3 C1 C2 C3 S1 S2')
    expect(renumberSection(next, 'T', 'listed')).toBe(next)
  })
  it('numbers by last name, people without names last', () => {
    let show = band()
    const ids = show.performers.map((p) => p.id)
    show = ops.updatePerformer(show, ids[0]!, { name: 'Zoe Tran' })
    show = ops.updatePerformer(show, ids[2]!, { name: 'Ava de Lopez' })
    show = ops.updatePerformer(show, ids[3]!, { name: 'Sam Abbot' })
    const next = renumberSection(show, 'T', 'names')
    expect(next.performers.slice(0, 4).map((p) => p.name)).toEqual(['Sam Abbot', 'Ava de Lopez', 'Zoe Tran', undefined])
  })
  it('numbers from side 1 to side 2, and front to back on one line', () => {
    let show = band()
    const [a, b, c, d] = show.performers.map((p) => p.id)
    show = ops.setPositions(show, 0, { [a!]: { x: 10, y: 5 }, [b!]: { x: -10, y: 20 }, [c!]: { x: -10, y: 8 }, [d!]: { x: 0, y: 5 } })
    expect(renumberSection(show, 'T', 'field').performers.slice(0, 4).map((p) => p.id)).toEqual([c, b, d, a])
  })
  it('finds a label letter nobody uses', () => {
    expect(freeCode(band().sections, 'F')).toBe('F')
    expect(freeCode(band().sections, 't')).toBe('tA')
  })
})

describe('headings nobody has heard of', () => {
  it('still start a new group when the other blocks have headings', () => {
    const entries = read('Trumpets\nAva Lopez\nSam Reed\n\nTuba\nBen Okafor\n\nTriangle players\nMax Power')
    expect(entries.map((e) => [e.name, e.section])).toEqual([['Ava Lopez', 'Trumpets'], ['Sam Reed', 'Trumpets'], ['Ben Okafor', 'Tuba'], ['Max Power', 'Triangle players']])
    expect(guessSections(entries, []).map['Triangle players']).toBe('own:Triangle players')
  })
  it('do not swallow a name after a stray blank line', () => {
    expect(read('Trumpets\nAva Lopez\n\nSam Reed\nKim Tran').map((e) => e.name)).toEqual(['Ava Lopez', 'Sam Reed', 'Kim Tran'])
  })
  it('end in a colon', () => {
    expect(read('Pit:\nAva Lopez\nSam Reed').map((e) => e.section)).toEqual(['Pit', 'Pit'])
  })
})
