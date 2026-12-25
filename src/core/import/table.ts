/**
 * Spreadsheets of dots: files saved as CSV or TSV, or cells pasted straight out of a spreadsheet.
 *
 * Two shapes are in use. Long: a line per performer per set, with a set column. Wide: a line per performer, with a
 * column or two for each set. What each column holds is guessed from its heading and contents, and can be corrected.
 */
import type { FieldSpec, Pt } from '../types'
import { readDot, readFrontToBack, readSideToSide } from './coordinates'
import { holdIn, readCounts } from './facts'
import type { TextItem } from './lines'
import { ImportError, isDepth, isLabel, isSetName, isSide, tidyLabel, tidyName, tidySet, type ParsedDot, type ParsedPerson, type ParsedShow, type UnreadRow } from './parsed'
import { DEPTH_PARTS, findParts, isBare, joinDepth, joinSide, looksLikePart, SIDE_PARTS, type Part } from './parts'
import { FIELD_PRESETS } from '../field'
import { PLUS, readSheets, type SheetReading } from './sheets'
import { guessUnits, STEPS_PER, type Units } from './units'
import { listWords } from '../words'

export type Role =
  | 'skip' | 'label' | 'symbol' | 'number' | 'name' | 'section' | 'id'
  | 'set' | 'measure' | 'lastMeasure' | 'counts' | 'hold'
  | 'side' | 'depth' | 'dot' | 'x' | 'y'
  | Part

export interface TablePlan {
  /** Rows above the first performer. */
  headings: string[][]
  body: string[][]
  roles: Role[]
  units: Units
  /** Why the units are what they are, when that is a guess. Null when the file names them or somebody chose them. */
  guess: string | null
  /** Rows of a printed sheet that did not make it into the table. */
  missed: UnreadRow[]
  /** What the reader took for granted on the way here. */
  remarks: ParsedShow['remarks']
}

const PART_ROLES: readonly Role[] = [...SIDE_PARTS, ...DEPTH_PARTS]
export const DOT_ROLES: readonly Role[] = ['side', 'depth', 'dot', 'x', 'y', ...PART_ROLES]
const MOST_ROWS = 200_000
const MOST_COLUMNS = 2100

// ───────────────────────── Cells

export function splitTable(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '')
  const mark = delimiterOf(clean)
  if (!mark) return []
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const endCell = (): void => {
    // Spreadsheet exports, ours included, put an apostrophe in front of text that looks like a formula.
    row.push(cell.replace(/\s+/g, ' ').trim().replace(/^'(?=[=+\-@])/, ''))
    cell = ''
  }
  const endRow = (): void => {
    endCell()
    if (row.some((c) => c)) rows.push(row)
    row = []
    if (rows.length > MOST_ROWS) throw new ImportError(`This table has more than ${MOST_ROWS.toLocaleString('en-US')} rows. Split it into smaller files.`)
  }
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]!
    if (quoted) {
      if (ch !== '"') cell += ch
      else if (clean[i + 1] === '"') {
        cell += '"'
        i++
      } else quoted = false
    } else if (ch === '"' && !cell.trim()) {
      cell = ''
      quoted = true
    } else if (ch === mark) endCell()
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++
      endRow()
    } else cell += ch
  }
  endRow()
  const width = rows.reduce((most, r) => Math.max(most, r.length), 0)
  if (width > MOST_COLUMNS) throw new ImportError(`This table has ${width} columns. The most that can be read is ${MOST_COLUMNS}.`)
  return rows.map((r) => [...r, ...Array<string>(width - r.length).fill('')])
}

/** The character that splits the first lines into the most even columns. */
function delimiterOf(text: string): string | null {
  const lines = text.slice(0, 200_000).split(/\r?\n|\r/).filter((l) => l.trim()).slice(0, 30).map((l) => l.replace(/"[^"]*"/g, ''))
  let best: { mark: string; score: number } | null = null
  for (const mark of ['\t', ';', ',', '|']) {
    const counts = lines.map((l) => l.split(mark).length - 1)
    const usual = counts.slice().sort((a, b) => a - b)[Math.floor(counts.length / 2)] ?? 0
    if (!usual) continue
    const score = counts.filter((c) => c === usual).length / counts.length
    if (!best || score > best.score + 0.2) best = { mark, score }
  }
  return best?.mark ?? null
}

const numberOf = (cell: string): number | null => {
  const s = cell.replace(/[−–]/g, '-').replace(/\s/g, '').replace(/^(-?\d+),(\d+)$/, '$1.$2')
  return /^[-+]?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : null
}

// ───────────────────────── Guessing the columns

const HEADINGS: [Role, RegExp][] = [
  ['x', /^(x\b.*|pos(ition)?\s?x|(steps|yards|yds?|feet|ft|meters|distance)?\s?from (the )?(50|cent(re|er)|middle|left)\b.*)$/i],
  ['y', /^(y\b.*|pos(ition)?\s?y|(steps|yards|yds?|feet|ft|meters|distance)?\s?from (the )?(front|home)( side ?line)?)$/i],
  ['side', /^(side to side|side[\s\d-]*side[\s\d]*|left[\s/-]*(to )?right|l\s?\/\s?r|horizontal|yard ?line)$/i],
  ['depth', /^(front to back|front[\s/-]*back|f\s?\/\s?b|home[\s/-]*visitor|vertical|hash)$/i],
  ['dot', /^(dot|coordinates?|position)$/i],
  ['set', /^(set|sets|page|chart|tab)(\s?(#|no\.?|name|number))?$/i],
  ['measure', /^((first |start )?(meas(ure)?s?|bars?)|mm?)\.?$/i],
  ['lastMeasure', /^(last|end) (meas(ure)?|bar)$/i],
  ['counts', /^((move|moving|travel)?\s?(counts?|cts?|cnts?)\.?|moves?|beats|counts? to (get )?(here|set))$/i],
  ['hold', /^(holds?|halt)(\s?(counts?|cts?|for))?$/i],
  ['label', /^(label|performer|marcher|drill\s?(#|no\.?|number)|spot|player|dot\s?(#|no\.?|number))$/i],
  ['symbol', /^symbol$/i],
  ['number', /^(number|no\.?|#)$/i],
  ['name', /^(name|student|student name|full name|performer name)$/i],
  ['section', /^(section|instrument|part)$/i],
  ['id', /^(id|uid)$/i],
]

const headingRole = (cell: string): Role | undefined => HEADINGS.find(([, re]) => re.test(tidyHeading(cell)))?.[0]

/** "Set 4 X", "5A X", "X4", "4_y": an axis and the set it is for. */
const AXIS = /^(?:(?:set|page)?\s*#?\s*(\d{1,3}[a-z]?))?[\s-]*([xy])$|^([xy])[\s-]*(?:set)?\s*#?(\d{1,3}[a-z]?)$/i
const axisOf = (cell: string): { axis: 'x' | 'y'; set: string } | null => {
  const m = tidyHeading(cell).match(AXIS)
  return m && { axis: (m[2] ?? m[3])!.toLowerCase() as 'x' | 'y', set: m[1] ?? m[4] ?? '' }
}

/** In a wide table, a row that gives the counts or measures of each set. */
const isSpread = (row: string[], word = /^(counts?|cts?|holds?|measures?|bars?)$/i): boolean => word.test(row[0]!) && row.slice(1).some((c) => /^\d/.test(c))

const isDot = (cell: string): boolean => cell.length > 5 && cell.length < 160 && 'at' in readDot(cell, FIELD_PRESETS.highSchool)
const share = (cells: string[], test: (cell: string) => boolean): number => {
  const filled = cells.filter((c) => c).slice(0, 400)
  return filled.length ? filled.filter(test).length / filled.length : 0
}

export function planTable(rows: string[][]): TablePlan | null {
  if (rows.length < 2) return null
  const written = (cell: string): boolean => !headingRole(cell) && (isSide(cell) || isDepth(cell) || isDot(cell))
  let first = rows.findIndex((r) => r.filter(written).length > 0)
  if (first < 0) {
    // Numbers only: the first row with two or more, below one that is mostly words or directly at the top.
    first = rows.findIndex((r) => r.filter((c) => numberOf(c) !== null).length >= 2 && r.some((c) => /[a-z]/i.test(c)) === rows.slice(1).some((s) => s.some((c) => /[a-z]/i.test(c))) && !r.some(headingRole))
    if (first < 0) return null
  }
  const headings = rows.slice(0, first)
  const body = rows.slice(first)
  const width = rows[0]!.length
  // Headings can take two rows, sets above and halves below. The lowest one that says something counts.
  const last = Array.from({ length: width }, (_, c) => headings.findLast((r) => !isSpread(r) && (headingRole(r[c]!) || axisOf(r[c]!)))?.[c] ?? headings.at(-1)?.[c] ?? '')
  const column = (c: number): string[] => body.map((r) => r[c]!)

  const cellsAt = Array.from({ length: width }, (_, c) => column(c))
  const filled = cellsAt.map((cells) => cells.some((x) => x))
  const roles: Role[] = cellsAt.map((cells, c) => {
    if (!filled[c]) return 'skip'
    const both = share(cells, isDot)
    if (both > 0.5) return 'dot'
    const [side, depth] = [share(cells, isSide), share(cells, isDepth)]
    if (side > 0.5 && side >= depth) return 'side'
    if (depth > 0.5) return 'depth'
    const named = headingRole(last[c]!)
    if (named && fits(named, cells)) return named
    return (numeric(cells) && axisOf(last[c]!)?.axis) || 'skip'
  })

  const has = (role: Role): boolean => roles.includes(role)
  const open = (): number[] => roles.flatMap((r, c) => (r === 'skip' && filled[c] ? [c] : []))
  // A heading nobody knows is a reason not to guess what is under it.
  const silent = (c: number): boolean => /^((set|page|chart)?\s*#?\s*\d{0,3}[a-z]{0,2}|column\s?\d+|unnamed.*)$/i.test(last[c]!)
  if (!(has('x') && has('y'))) assignParts(roles, cellsAt, last)
  const parted = roles.some((r) => PART_ROLES.includes(r))
  if (!parted && !DOT_ROLES.some(has)) {
    // "Left-right" and "Front-back" over bare numbers are x and y by another name.
    const across = open().filter((c) => numeric(cellsAt[c]!) && headingRole(last[c]!) === 'side' && !/line/i.test(last[c]!))
    const deep = open().filter((c) => numeric(cellsAt[c]!) && headingRole(last[c]!) === 'depth' && !/hash/i.test(last[c]!))
    if (across.length && across.length === deep.length) {
      for (const c of across) roles[c] = 'x'
      for (const c of deep) roles[c] = 'y'
    }
  }
  const words = parted || has('dot') || (has('side') && has('depth'))
  // Written dots say what they mean. Bare numbers beside them only help when the heading is plain about it, as ours is.
  if (words) roles.forEach((r, c) => (r === 'x' || r === 'y') && !/^steps from the/i.test(last[c]!) && (roles[c] = 'skip'))
  if (!has('label') && !has('number') && !(has('symbol') && has('number'))) {
    const c = open().find((k) => share(cellsAt[k]!, (x) => /^[a-z]{1,5}[\s-]?\d{1,3}[a-z]?$/i.test(x)) > 0.7) ?? (has('name') ? undefined : open().find((k) => silent(k) && share(cellsAt[k]!, isLabel) > 0.9))
    if (c !== undefined) roles[c] = 'label'
  }
  const single = roles.filter((r) => r === 'dot' || r === 'side' || r === 'x' || r === 'yardLine').length < 2
  // When nobody comes up twice, the sets have to run across.
  const who = body.map((r) => r.filter((_, c) => ['label', 'symbol', 'number', 'name', 'id'].includes(roles[c]!)).join('|')).filter((w) => /\w/.test(w))
  const across = body.length > 1 && who.length === body.length && new Set(who).size === who.length
  if (!has('set') && single && !across) {
    const c = open().find((k) => silent(k) && share(cellsAt[k]!, isSetName) > 0.9)
    if (c !== undefined) roles[c] = 'set'
  }
  if (!words && !(has('x') && has('y')) && has('set')) {
    const left = open().filter((c) => silent(c) && numeric(cellsAt[c]!))
    if (left.length >= 2) {
      roles[left.at(-2)!] = 'x'
      roles[left.at(-1)!] = 'y'
    }
  }
  if (!words && !has('x') && !has('y') && !has('set') && across) {
    const pairs = open().filter((c) => numeric(cellsAt[c]!))
    if (pairs.length % 2 === 0 && pairs.every(silent)) pairs.forEach((c, i) => (roles[c] = i % 2 ? 'y' : 'x'))
  }
  if (!has('counts') && has('set')) {
    const c = open().find((k) => k > roles.indexOf('set') && silent(k) && share(cellsAt[k]!, (x) => readCounts(x).counts !== null) > 0.9)
    if (c !== undefined) roles[c] = 'counts'
  }
  if (!roles.some((r) => DOT_ROLES.includes(r))) return null
  const under = (role: Role): string[] => cellsAt.flatMap((cells, c) => (roles[c] === role ? cells : []))
  const { units, why } = guessUnits(under('x'), under('y'), roles.map((r, c) => (r === 'x' || r === 'y' ? last[c]! : '')).join(' '), numberOf)
  return { headings, body, roles, units, guess: has('x') && has('y') ? why : null, missed: [], remarks: [] }
}

/** Works out which columns hold the parts of a dot, once for each set when the sets run across. */
function assignParts(roles: Role[], columns: string[][], last: string[]): void {
  const bare = roles.map((r, c) => (r === 'side' || r === 'depth') && isBare(columns[c]!))
  const open = roles.flatMap((r, c) => (columns[c]!.some((x) => x) && (r === 'skip' || r === 'side' || r === 'depth') ? [c] : []))
  // "Side, Steps, In/Out, Yard line" over and over: the same headings, or the same with a set in front.
  const plain = (c: number): string => tidyHeading(last[c]!).replace(/^(set|page|chart)?\s*#?\s*\d+[a-z]?\b\s*-?\s*/i, '').replace(/\.\d+$/, '').toLowerCase()
  let groups = [open]
  if (!roles.includes('set'))
    search: for (let start = 0; start < open.length; start++)
      for (let size = 3; start + 2 * size <= open.length; size++) {
        const again = (open.length - start) % size === 0 && open.every((c, i) => i < start + size || plain(c) === plain(open[i - size]!))
        if (!again || !open.slice(start).some(plain)) continue
        groups = Array.from({ length: (open.length - start) / size }, (_, k) => open.slice(start + k * size, start + (k + 1) * size))
        break search
      }

  for (const group of groups) {
    const whole = { side: false, depth: false }
    for (const c of group) if (!bare[c] && (roles[c] === 'side' || roles[c] === 'depth')) whole[roles[c]] = true
    if (roles.includes('dot')) whole.side = whole.depth = true
    const found = findParts(group.filter((c) => roles[c] === 'skip' || bare[c]).map((index) => ({ index, heading: last[index]!, cells: columns[index]! })), whole)
    for (const half of [SIDE_PARTS, DEPTH_PARTS]) {
      const mine = [...found].filter(([, part]) => half.includes(part))
      // A lone column of marks, with no steps anywhere, is read as it stands: everyone is right on them.
      if (mine.length === 1 && bare[mine[0]![0]]) continue
      for (const [c, part] of mine) roles[c] = part
    }
  }
}

const tidyHeading = (s: string): string => s.replace(/[_:()[\]]+/g, ' ').replace(/\s+/g, ' ').trim()
const numeric = (cells: string[]): boolean => share(cells, (x) => numberOf(x) !== null) > 0.9
/** A heading is believed only if the cells below can be what it says. */
const fits = (role: Role, cells: string[]): boolean =>
  role === 'counts' || role === 'hold' ? share(cells, (x) => readCounts(x).counts !== null) > 0.7
  : role === 'x' || role === 'y' || role === 'number' ? share(cells, (x) => numberOf(x) !== null) > 0.7
  : role !== 'side' && role !== 'depth' && role !== 'dot'

// ───────────────────────── Reading

/** A table with a set column has a line per performer per set. Without one, the sets run across. */
export const isLong = (plan: TablePlan): boolean => plan.roles.includes('set')

/** For a wide table, which set each dot column belongs to. */
export function columnSets(plan: TablePlan): (string | null)[] {
  const { roles, headings } = plan
  // The heading row that names the most sets, with merged cells filled along.
  const names = headings
    .map((row) => {
      let current = ''
      return row.map((cell, c) => {
        const set = axisOf(cell)?.set || (cell.match(/\bset\s*#?\s*([\w.-]+)/i) ?? cell.match(/^#?(\d{1,3}\s?[a-z]{0,2})\b/i))?.[1]
        if (set) current = tidySet(set)
        else if (cell && !headingRole(cell)) current = ''
        return DOT_ROLES.includes(roles[c]!) ? current : ''
      })
    })
    .sort((a, b) => new Set(b).size - new Set(a).size)[0] ?? []
  const complete = roles.every((r, c) => !DOT_ROLES.includes(r) || names[c])
  let n = 0
  let open = new Set<Role>()
  return roles.map((role, c) => {
    if (!DOT_ROLES.includes(role)) return null
    if (complete) return names[c]!
    if (role === 'dot' || open.has(role) || !open.size) {
      n++
      open = new Set()
    }
    open.add(role)
    return String(n)
  })
}

const holdCounts = (text: string): number => holdIn(text) ?? readCounts(text).counts ?? 0
const show = (row: string[]): string => row.filter(Boolean).join(' | ').slice(0, 120)

export function readTable(plan: TablePlan, field: FieldSpec): ParsedShow {
  const { roles, body, headings } = plan
  const at = (role: Role): number => roles.indexOf(role)
  const cell = (row: string[], role: Role): string => (at(role) < 0 ? '' : row[at(role)]!)
  const people = new Map<string, ParsedPerson>()
  const unread: UnreadRow[] = [...plan.missed]
  const long = isLong(plan)
  const sets = long ? [] : columnSets(plan)
  const spread = (word: RegExp): (string | undefined)[] => [...headings, ...body].find((r) => isSpread(r, word)) ?? []
  const countRow = long ? [] : spread(/^(counts?|cts?)$/i)
  const holdRow = long ? [] : spread(/^holds?$/i)
  const measureRow = long ? [] : spread(/^(measures?|bars?)$/i)
  const markHeading = headings.findLast((r) => r[at('mark')])?.[at('mark')] ?? ''
  let carried: string[] = []
  let plus = false

  body.forEach((row, r) => {
    const where = `row ${headings.length + r + 1}`
    if (!long && isSpread(row)) return
    // Merged cells arrive with the value on the first row only.
    let who = (['label', 'symbol', 'number', 'section', 'name', 'id'] as const).map((role) => cell(row, role))
    if (long && who.every((v) => !v)) who = carried
    else carried = who
    const [label = '', symbol = '', number = '', section = '', name = '', id = ''] = who
    const hasDot = (): boolean => row.some((c, k) => c && DOT_ROLES.includes(roles[k]!))
    if (who.every((v) => !v)) {
      if (hasDot()) unread.push({ where, text: show(row), why: 'does not say which performer it is for' })
      return
    }
    const full = tidyLabel(label && !/^\d+$/.test(label) ? label : symbol + (label || number))
    const key = JSON.stringify([full.toUpperCase(), section, id, full ? '' : name])
    let person = people.get(key)
    if (!person) people.set(key, (person = { label: full, name: tidyName(name), id: id.slice(0, 24), section: section.slice(0, 40), dots: [], where }))

    const add = (set: string, columns: number[], counts: string, hold: string | null, measure: string): void => {
      const get = (role: Role): string => row[columns.find((c) => roles[c] === role) ?? -1] ?? ''
      const uses = (parts: readonly Part[]): boolean => columns.some((c) => (parts as readonly Role[]).includes(roles[c]!))
      let [side, depth] = [get('side'), get('depth')]
      const both = get('dot')
      if (both) [side, depth] = halves(both)
      if (uses(SIDE_PARTS)) side = [joinSide(get), side].filter(Boolean).join(' ')
      if (uses(DEPTH_PARTS)) depth = [joinDepth(get, markHeading), depth].filter(Boolean).join(' ')
      const [x, y] = [numberOf(get('x')), numberOf(get('y'))]
      if (columns.every((c) => !row[c] || !DOT_ROLES.includes(roles[c]!))) {
        if (long) unread.push({ where, text: show(row), why: 'has no dot in it' })
        return
      }
      const said = readCounts(counts)
      plus ||= !!said.plus
      const held = hold !== null ? holdCounts(hold) : said.hold
      const dot: ParsedDot = { set, counts: said.counts, measure: measure.slice(0, 24), side, depth, where, ...(held !== undefined && { hold: held }) }
      if (x !== null && y !== null) dot.at = place(x, y, plan.units, field)
      else if (!side && !depth) [dot.side, dot.depth] = [get('x'), get('y')]
      person.dots.push(dot)
    }
    if (long) {
      const set = tidySet(cell(row, 'set'))
      if (set) add(set, roles.map((_, c) => c), cell(row, 'counts'), at('hold') < 0 ? null : cell(row, 'hold'), [cell(row, 'measure'), cell(row, 'lastMeasure')].filter(Boolean).join('-'))
      else if (hasDot()) unread.push({ where, text: show(row), why: 'does not say which set it is for' })
      return
    }
    for (const set of new Set(sets.filter((s) => s !== null))) {
      const columns = sets.flatMap((s, c) => (s === set ? [c] : []))
      const beside = (list: (string | undefined)[]): string => columns.map((c) => list[c]).find((v) => v) ?? ''
      add(set, columns, beside(countRow), holdRow.length ? beside(holdRow) : null, beside(measureRow))
    }
  })
  const left = leftOut(plan)
  const remarks = [...plan.remarks]
  if (left.length) remarks.push({ level: 'check', text: `${left.length === 1 ? `The column ${left[0]} was left out, though it looks` : `The columns ${listWords(left)} were left out, though they look`} like part of a dot. If the dots are wrong, go back to the columns.` })
  if (plus) remarks.push(PLUS)
  return { title: '', people: [...people.values()].filter((p) => p.dots.length), unread, remarks }
}

/** Columns nobody uses that say in or out, name a hash, and so on. */
function leftOut({ roles, headings, body }: TablePlan): string[] {
  return roles.flatMap((role, index) => {
    if (role !== 'skip') return []
    const heading = headings.findLast((r) => r[index])?.[index] ?? ''
    return looksLikePart({ index, heading, cells: body.map((r) => r[index]!) }) ? [`“${heading || body.find((r) => r[index])![index]!}”`] : []
  })
}

/** What to do about the reason most dots cannot be placed. */
const ASK: [RegExp, string][] = [
  [/\bminus\b/, 'Some steps are minus numbers, and only the writer knows which way minus goes. Change them in the spreadsheet: plain numbers, and a column that says inside or outside, or in front or behind.'],
  [/which side of the field/, 'Choose the column that says which side of the field each dot is on. Without it, half the band would land on the wrong side.'],
  [/inside or outside$/, 'Choose the column that says inside or outside the yard line.'],
  [/(inside|outside) but not how many/, 'Choose the column with the steps from the yard line.'],
  [/no yard line/, 'Choose the column with the yard line. Steps do not say where a dot is without it.'],
  [/name a hash or side line/, 'Choose the column that names the hash or side line.'],
  [/in front of or behind$/, 'Choose the column that says in front or behind.'],
  [/which way but not how many/, 'Choose the column with the steps from the hash or side line.'],
]

/**
 * Tries the first few hundred rows. When most of them have no complete dot, says what is missing: bringing in the few
 * that happen to work would leave a band full of people standing in the wrong place.
 */
export function whyUnplaced(plan: TablePlan): string | null {
  const field = FIELD_PRESETS.highSchool
  const dots = readTable({ ...plan, body: plan.body.slice(0, 400) }, field).people.flatMap((p) => p.dots)
  const reasons = new Map<string, number>()
  let example = ''
  for (const dot of dots) {
    if (dot.at || (isSide(dot.side) && isDepth(dot.depth))) continue
    const x = readSideToSide(dot.side, field)
    const y = readFrontToBack(dot.depth, field)
    const why = !x.ok ? x.why : !y.ok ? y.why : ''
    example ||= `“${[dot.side, dot.depth].filter(Boolean).join(' | ').slice(0, 80)}” ${why}.`
    const ask = ASK.find(([re]) => re.test(`${dot.side} ${dot.depth} ${why}`))?.[1] ?? ''
    reasons.set(ask, (reasons.get(ask) ?? 0) + 1)
  }
  const bad = [...reasons.values()].reduce((a, b) => a + b, 0)
  if (dots.length && bad <= dots.length / 2) return null
  return [...reasons].sort((a, b) => b[1] - a[1])[0]?.[0] || `Most rows cannot be read as dots. ${example}`.trim()
}

function place(x: number, y: number, { unit, xFrom, yFrom }: Units, field: FieldSpec): Pt {
  const k = STEPS_PER[unit]
  const middle = field.depth / 2
  return {
    x: xFrom === 'left' ? x * k - field.width / 2 : x * k,
    y: yFrom === 'front' ? y * k : yFrom === 'back' ? field.depth - y * k : yFrom === 'middleBack' ? middle + y * k : middle - y * k,
  }
}

/** Cuts "Side 1: 2 steps inside 45 / 4 behind front hash" where one half ends and the other begins. */
function halves(text: string): [string, string] {
  const words = text.split(/\s+/)
  for (let i = words.length - 1; i > 0; i--) {
    const side = words.slice(0, i).join(' ').replace(/[\s,;/|]+$/, '')
    const depth = words.slice(i).join(' ').replace(/^[\s,;/|]+/, '')
    if (isSide(side) && isDepth(depth)) return [side, depth]
  }
  return [text, '']
}

/** Text copied out of a printed sheet has no cells, but its lines still read like one. */
export function textAsSheet(text: string): SheetReading {
  const items = text.slice(0, 20_000_000).split(/\r?\n|\r|\f/).map((line, i): TextItem => {
    const str = line.replace(/\t/g, '    ')
    return { str, x: 0, y: i * 12, width: str.length * 5, page: 1, size: 9 }
  })
  return readSheets(items)
}
