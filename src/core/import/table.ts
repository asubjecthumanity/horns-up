/**
 * Spreadsheets of dots: files saved as CSV or TSV, or cells pasted straight out of a spreadsheet.
 *
 * Two shapes are in use. Long: a line per performer per set, with a set column. Wide: a line per performer, with a
 * column or two for each set. What each column holds is guessed from its heading and contents, and can be corrected.
 */
import { STEP_INCHES } from '../geometry'
import type { FieldSpec, Pt } from '../types'
import { readDot } from './coordinates'
import { ImportError, isDepth, isLabel, isSetName, isSide, tidyLabel, tidyName, tidySet, type ParsedDot, type ParsedPerson, type ParsedShow, type UnreadRow } from './parsed'
import { FIELD_PRESETS } from '../field'
import { readSheets, type TextItem } from './sheets'

export type Role =
  | 'skip' | 'label' | 'symbol' | 'number' | 'name' | 'section' | 'id'
  | 'set' | 'measure' | 'lastMeasure' | 'counts' | 'hold'
  | 'side' | 'depth' | 'dot' | 'x' | 'y'

export interface Units {
  unit: 'steps' | 'yards' | 'feet' | 'meters' | 'inches'
  /** Where 0 is across the field. Numbers grow toward side 2. */
  xFrom: 'middle' | 'left'
  /** Where 0 is front to back, and which way numbers grow. */
  yFrom: 'front' | 'back' | 'middleBack' | 'middleFront'
}

export interface TablePlan {
  /** Rows above the first performer. */
  headings: string[][]
  body: string[][]
  roles: Role[]
  units: Units
}

const DOT_ROLES: Role[] = ['side', 'depth', 'dot', 'x', 'y']
const MOST_ROWS = 200_000
const MOST_COLUMNS = 2100
const STEPS_PER: Record<Units['unit'], number> = { steps: 1, yards: 36 / STEP_INCHES, feet: 12 / STEP_INCHES, meters: 39.3700787 / STEP_INCHES, inches: 1 / STEP_INCHES }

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
  ['x', /^(x|steps from the (50|cent(re|er))|x[\s_-]*(steps|pos(ition)?|coord(inate)?|yards|feet|ft|yds?|m|meters))$/i],
  ['y', /^(y|steps from the front|y[\s_-]*(steps|pos(ition)?|coord(inate)?|yards|feet|ft|yds?|m|meters))$/i],
  ['side', /^(side to side|side[\s\d-]*side[\s\d]*|left[\s/-]*(to )?right|l\s?\/\s?r|horizontal|yard ?line)$/i],
  ['depth', /^(front to back|front[\s/-]*back|f\s?\/\s?b|home[\s/-]*visitor|vertical|hash)$/i],
  ['dot', /^(dot|coordinates?|position)$/i],
  ['set', /^(set|sets|page|chart|tab)(\s?(#|no\.?|name|number))?$/i],
  ['measure', /^((first |start )?(meas(ure)?s?|bars?)|mm?)\.?$/i],
  ['lastMeasure', /^(last|end) (meas(ure)?|bar)$/i],
  ['counts', /^(counts?|cts?|cnts?)\.?$/i],
  ['hold', /^hold(\s?counts?)?$/i],
  ['label', /^(label|performer|marcher|drill\s?(#|no\.?|number)|spot|player|dot\s?(#|no\.?|number))$/i],
  ['symbol', /^symbol$/i],
  ['number', /^(number|no\.?|#)$/i],
  ['name', /^(name|student|student name|full name|performer name)$/i],
  ['section', /^(section|instrument|part)$/i],
  ['id', /^(id|uid)$/i],
]

const headingRole = (cell: string): Role | undefined => HEADINGS.find(([, re]) => re.test(tidyHeading(cell)))?.[0]

/** In a wide table, a row that gives the counts or measures of each set. */
const isSpread = (row: string[], word = /^(counts?|cts?|measures?|bars?)$/i): boolean => word.test(row[0]!) && row.slice(1).some((c) => /^\d/.test(c))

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
  const last = Array.from({ length: width }, (_, c) => headings.findLast((r) => !isSpread(r) && (headingRole(r[c]!) || /\b[xy]$/i.test(r[c]!)))?.[c] ?? headings.at(-1)?.[c] ?? '')
  const column = (c: number): string[] => body.map((r) => r[c]!)

  const roles: Role[] = Array.from({ length: width }, (_, c) => {
    const cells = column(c)
    if (!cells.some((x) => x)) return 'skip'
    const both = share(cells, isDot)
    if (both > 0.5) return 'dot'
    const [side, depth] = [share(cells, isSide), share(cells, isDepth)]
    if (side > 0.5 && side >= depth) return 'side'
    if (depth > 0.5) return 'depth'
    const named = headingRole(last[c]!)
    if (named && fits(named, cells)) return named
    // "Set 4 X" in a wide table
    return !numeric(cells) ? 'skip' : /\bx$/i.test(last[c]!) ? 'x' : /\by$/i.test(last[c]!) ? 'y' : 'skip'
  })

  const has = (role: Role): boolean => roles.includes(role)
  const words = has('dot') || (has('side') && has('depth'))
  // Written dots say what they mean. Bare numbers beside them only help when the heading is plain about it, as ours is.
  if (words) roles.forEach((r, c) => (r === 'x' || r === 'y') && !/^steps from the/i.test(last[c]!) && (roles[c] = 'skip'))
  const open = (): number[] => roles.flatMap((r, c) => (r === 'skip' && column(c).some((x) => x) ? [c] : []))
  if (!has('label') && !has('number') && !(has('symbol') && has('number'))) {
    const c = open().find((k) => share(column(k), (x) => /^[a-z]{1,5}[\s-]?\d{1,3}[a-z]?$/i.test(x)) > 0.7) ?? (has('name') ? undefined : open().find((k) => share(column(k), isLabel) > 0.9))
    if (c !== undefined) roles[c] = 'label'
  }
  const single = roles.filter((r) => r === 'dot' || r === 'side' || r === 'x').length < 2
  // When nobody comes up twice, the sets have to run across.
  const who = body.map((r) => r.filter((_, c) => ['label', 'symbol', 'number', 'name', 'id'].includes(roles[c]!)).join('|')).filter((w) => /\w/.test(w))
  const across = body.length > 1 && who.length === body.length && new Set(who).size === who.length
  if (!has('set') && single && !across) {
    const c = open().find((k) => share(column(k), isSetName) > 0.9)
    if (c !== undefined) roles[c] = 'set'
  }
  if (!words && !(has('x') && has('y')) && has('set')) {
    const left = open().filter((c) => numeric(column(c)))
    if (left.length >= 2) {
      roles[left.at(-2)!] = 'x'
      roles[left.at(-1)!] = 'y'
    }
  }
  if (!words && !has('x') && !has('y') && !has('set') && across) {
    const pairs = open().filter((c) => numeric(column(c)))
    if (pairs.length % 2 === 0) pairs.forEach((c, i) => (roles[c] = i % 2 ? 'y' : 'x'))
  }
  if (!has('counts') && has('set')) {
    const c = open().find((k) => k > roles.indexOf('set') && share(column(k), (x) => /^\d{1,3}$/.test(x)) > 0.9)
    if (c !== undefined) roles[c] = 'counts'
  }
  if (!roles.some((r) => DOT_ROLES.includes(r))) return null
  return { headings, body, roles, units: guessUnits(roles, body, last) }
}

const tidyHeading = (s: string): string => s.replace(/[_:]+/g, ' ').replace(/\s+/g, ' ').trim()
const numeric = (cells: string[]): boolean => share(cells, (x) => numberOf(x) !== null) > 0.9
/** A heading is believed only if the cells below can be what it says. */
const fits = (role: Role, cells: string[]): boolean =>
  role === 'x' || role === 'y' || role === 'number' || role === 'hold' || role === 'counts' ? share(cells, (x) => numberOf(x) !== null || /^\d+\s*(cts?|counts?)$/i.test(x)) > 0.7
  : role !== 'side' && role !== 'depth' && role !== 'dot'

function guessUnits(roles: Role[], body: string[][], heading: string[]): Units {
  const all = (role: Role): number[] => roles.flatMap((r, c) => (r === role ? body.flatMap((row) => numberOf(row[c]!) ?? []) : []))
  const span = (v: number[]): [number, number] => v.reduce(([lo, hi], n) => [Math.min(lo, n), Math.max(hi, n)], [Infinity, -Infinity])
  const [x0, x1] = span(all('x'))
  const [y0, y1] = span(all('y'))
  const said = roles.map((r, c) => (r === 'x' || r === 'y' ? heading[c]! : '')).join(' ')
  const named = ([['steps', /steps?/i], ['yards', /\b(yds?|yards?)\b/i], ['feet', /\b(ft|feet)\b/i], ['meters', /\b(m|met(er|re)s?)\b/i], ['inches', /\binch(es)?\b/i]] as const).find(([, re]) => re.test(said))?.[0]
  const xFrom = x0 >= 0 && x1 > 60 ? 'left' : 'middle'
  const reach = xFrom === 'left' ? x1 / 2 : Math.max(-x0, x1)
  // Eighty steps from the middle to the goal line, plus an end zone.
  const unit = named ?? (reach > 340 ? 'inches' : reach > 98 || y1 - y0 > 90 ? 'feet' : 'steps')
  return { unit, xFrom, yFrom: y0 < -10 / STEPS_PER[unit] ? 'middleBack' : 'front' }
}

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
        const m = cell.match(/\bset\s*#?\s*([\w.-]+)/i) ?? cell.match(/^#?(\d{1,3}\s?[a-z]{0,2})\b/i)
        if (m) current = tidySet(m[1]!)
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

export function readTable(plan: TablePlan, field: FieldSpec): ParsedShow {
  const { roles, body, headings } = plan
  const at = (role: Role): number => roles.indexOf(role)
  const cell = (row: string[], role: Role): string => (at(role) < 0 ? '' : row[at(role)]!)
  const whole = (text: string): number | null => {
    const n = numberOf(text.replace(/\s*(cts?|counts?)\.?$/i, ''))
    return n === null || n < 0 ? null : Math.round(n)
  }
  const people = new Map<string, ParsedPerson>()
  const unread: UnreadRow[] = []
  const long = isLong(plan)
  const sets = long ? [] : columnSets(plan)
  const spread = (word: RegExp): (string | undefined)[] => [...headings, ...body].find((r) => isSpread(r, word)) ?? []
  const countRow = long ? [] : spread(/^(counts?|cts?)$/i)
  const measureRow = long ? [] : spread(/^(measures?|bars?)$/i)
  let carried: string[] = []

  body.forEach((row, r) => {
    const where = `row ${headings.length + r + 1}`
    if (!long && isSpread(row)) return
    // Merged cells arrive with the value on the first row only.
    let who = (['label', 'symbol', 'number', 'section', 'name', 'id'] as const).map((role) => cell(row, role))
    if (long && who.every((v) => !v)) who = carried
    else carried = who
    const [label = '', symbol = '', number = '', section = '', name = '', id = ''] = who
    if (who.every((v) => !v)) {
      if (row.some((c) => isSide(c) || isDepth(c))) unread.push({ where, text: row.filter(Boolean).join(' | ').slice(0, 120), why: 'does not say which performer it is for' })
      return
    }
    const full = tidyLabel(label && !/^\d+$/.test(label) ? label : symbol + (label || number))
    const key = JSON.stringify([full.toUpperCase(), section, id, full ? '' : name])
    let person = people.get(key)
    if (!person) people.set(key, (person = { label: full, name: tidyName(name), id: id.slice(0, 24), section: section.slice(0, 40), dots: [], where }))

    const add = (set: string, columns: number[], counts: number | null, measure: string): void => {
      const get = (role: Role): string => row[columns.find((c) => roles[c] === role) ?? -1] ?? ''
      let [side, depth] = [get('side'), get('depth')]
      const both = get('dot')
      const [x, y] = [numberOf(get('x')), numberOf(get('y'))]
      if (both) [side, depth] = halves(both)
      if (!side && !depth && x === null && y === null) return
      const dot: ParsedDot = { set, counts, measure: measure.slice(0, 24), side, depth, where }
      if (x !== null && y !== null) dot.at = place(x, y, plan.units, field)
      else if (!side && !depth) [dot.side, dot.depth] = [get('x'), get('y')]
      if (long && cell(row, 'hold')) dot.hold = whole(cell(row, 'hold')) ?? 0
      person.dots.push(dot)
    }
    if (long) {
      const set = tidySet(cell(row, 'set'))
      if (set) add(set, roles.map((_, c) => c), whole(cell(row, 'counts')), [cell(row, 'measure'), cell(row, 'lastMeasure')].filter(Boolean).join('-'))
      else unread.push({ where, text: row.filter(Boolean).join(' | ').slice(0, 120), why: 'does not say which set it is for' })
      return
    }
    for (const set of new Set(sets.filter((s) => s !== null))) {
      const columns = sets.flatMap((s, c) => (s === set ? [c] : []))
      const beside = (list: (string | undefined)[]): string => columns.map((c) => list[c]).find((v) => v) ?? ''
      add(set, columns, whole(beside(countRow)), beside(measureRow))
    }
  })
  return { title: '', people: [...people.values()].filter((p) => p.dots.length), unread }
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
export function textAsSheet(text: string): ParsedShow {
  const items = text.slice(0, 20_000_000).split(/\r?\n|\r|\f/).map((line, i): TextItem => {
    const str = line.replace(/\t/g, '    ')
    return { str, x: 0, y: i * 12, width: str.length * 5, page: 1, size: 9 }
  })
  return readSheets(items)
}
