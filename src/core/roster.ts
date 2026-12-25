/**
 * Reads a class list however it arrives: rows copied from Excel or Google Sheets, a CSV export, or plain names under
 * section headings. Works out what each column holds by looking inside it, then puts the names on spots.
 */
import { SECTION_LIBRARY } from './create'
import { isRank, namesInstrument, readInstrument, sectionWords } from './instruments'
import { calmName, firstLast } from './names'
import { addPerformers, addSection, labelOf, sortPerformers } from './ops'
import { makeRewriter } from './rewrite'
import type { StartOptions } from './starts'
import type { Id, Performer, PerformerId, Section, Show } from './types'

export type Role = 'name' | 'first' | 'last' | 'lastFirst' | 'section' | 'spot' | 'ignore'

export const ROLE_LABELS: Record<Role, string> = {
  name: 'Full name',
  first: 'First name',
  last: 'Last name',
  lastFirst: 'Last, first',
  section: 'Section',
  spot: 'Spot, like T4',
  ignore: 'Skip',
}

export interface RosterTable {
  /** Column titles when the first row had them. */
  header: string[] | null
  rows: string[][]
  roles: Role[]
}

export interface RosterEntry {
  name: string
  section: string
  spot: string
  /** The name as it stands in the list, when it was turned around or its capitals were calmed down. */
  typed?: string
}

// ───────────────────────── Text → table

/** Splits delimited text, honouring quotes and line breaks inside them. */
export function splitTable(text: string, delimiter: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const endCell = (): void => {
    row.push(cell.trim())
    cell = ''
  }
  const endRow = (): void => {
    endCell()
    if (row.some((c) => c)) rows.push(row)
    row = []
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"'
        i++
      } else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"' && !cell.trim()) {
      quoted = true
      cell = ''
    } else if (c === delimiter) endCell()
    else if (c === '\n') endRow()
    else cell += c
  }
  endRow()
  return rows
}

const HEADERS: [RegExp, Role][] = [
  [/^(last|sur|family)\s*name$|^last$|^surname$/i, 'last'],
  [/^(first|given|preferred)\s*name$|^first$/i, 'first'],
  [/^(student|full|member|performer|marcher)?\s*names?$|^student$|^member$|^performer$|^who$/i, 'name'],
  [/^(section|instrument|inst|part|voice)s?(\s*name)?$/i, 'section'],
  [/^(drill\s*)?(spot|label|dot|number|no|#|id|set|position)\s*(number|#|no)?\.?$|^drill\s*(number|#|id)$/i, 'spot'],
  [/^(grade|year|class|e-?mail|phone|cell|gender|birthday|dob|height|shirt|notes?|parent.*|t-?shirt.*|hat.*|uniform.*|shoe.*)$/i, 'ignore'],
]
const headerRole = (cell: string): Role | null => HEADERS.find(([re]) => re.test(cell.trim()))?.[1] ?? null

const NAME = /^[\p{L}][\p{L}'’.\-]*$/u
const isWord = (s: string): boolean => NAME.test(s)
const isFullName = (s: string): boolean => {
  const parts = s.split(/\s+/)
  return parts.length > 1 && parts.length < 6 && parts.every((p) => isWord(p) || /^\(.*\)$/.test(p))
}
const isLastFirst = (s: string): boolean => /^[^,]+,\s*[^,]+$/.test(s) && s.split(',').every((p) => p.trim().split(/\s+/).every(isWord))
const isSpot = (s: string): boolean => /^[A-Za-z]{1,3}\s?-?\d{1,3}$/.test(s)

export function readRoster(text: string): RosterTable {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ')
  const lines = clean.split('\n').filter((l) => l.trim())
  if (!lines.length) return { header: null, rows: [], roles: [] }
  const share = (re: RegExp): number => lines.filter((l) => re.test(l)).length / lines.length
  const delimiter = share(/\t/) > 0.4 ? '\t' : share(/;/) > 0.6 ? ';' : share(/,/) > 0.5 || lines.some((l) => /^"/.test(l)) ? ',' : null
  let rows = delimiter ? splitTable(clean, delimiter) : fromHeadings(clean)
  if (delimiter === ',') rows = rejoinNames(rows)
  const width = Math.max(...rows.map((r) => r.length))
  rows = rows.map((r) => [...r, ...new Array<string>(width - r.length).fill('')])

  const first = rows[0]!
  const known = first.map(headerRole)
  const titled = known.filter(Boolean).length
  const hasHeader = titled > 0 && (titled >= 2 || first.filter(Boolean).length <= 2 || !first.some((c) => isFullName(c) && !headerRole(c)))
  const header = hasHeader ? first : null
  if (header) rows = rows.slice(1)
  // A plain list was sorted into its columns while reading it; a table has to be guessed.
  const roles: Role[] = delimiter ? guessRoles(rows, header ? known : [], width) : rows.filter((r) => isLastFirst(r[0]!)).length > rows.length / 2 ? ['lastFirst', 'section', 'spot'] : ['name', 'section', 'spot']
  // Empty columns are only noise from the spreadsheet.
  const keep = roles.map((_, i) => i).filter((i) => rows.some((r) => r[i]))
  return { header: header && keep.map((i) => header[i]!), rows: rows.map((r) => keep.map((i) => r[i]!)), roles: keep.map((i) => roles[i]!) }
}

/** In a list split at its commas, the one student written "Young, Noah" has a cell too many and would lose their section. */
function rejoinNames(rows: string[][]): string[][] {
  const widths = new Map<number, number>()
  for (const r of rows) widths.set(r.length, (widths.get(r.length) ?? 0) + 1)
  const usual = [...widths].sort((a, b) => b[1] - a[1])[0]![0]
  const isName = (s: string): boolean => s.split(/\s+/).every(isWord) && !namesInstrument(s)
  return rows.map((r) => {
    if (r.length !== usual + 1) return r
    const at = r.findIndex((c, i) => i + 1 < r.length && isName(c) && isName(r[i + 1]!))
    return at < 0 ? r : [...r.slice(0, at), `${r[at]}, ${r[at + 1]}`, ...r.slice(at + 2)]
  })
}

/** A plain list. Lines that only name a section apply to the names under them. */
function fromHeadings(source: string): string[][] {
  let section = ''
  const out: string[][] = []
  const bare = (line: string): string => line.trim().replace(/^(\d{1,3}[.)]\s*|[-*•]\s+)/, '').trim()
  const headingOf = (text: string): string => text.replace(/[:\s]*(\(\d+\))?[:\s]*$/, '')
  const known = (text: string): boolean => namesInstrument(headingOf(text)) && !isLastFirst(text)
  const blocks = source.split(/\n\s*\n/).map((b) => b.split('\n').map(bare).filter(Boolean)).filter((b) => b.length)
  // When every other block opens with a section, the odd one out does too, even if we have never heard of it.
  const titled = blocks.filter((b) => known(b[0]!)).length
  const oddOnes = new Set(titled >= 2 && titled >= blocks.length - 1 ? blocks.filter((b) => b.length > 1 && !known(b[0]!)).map((b) => b[0]!) : [])
  for (const text of blocks.flat()) {
    const heading = headingOf(text)
    if (known(text) || oddOnes.has(text) || (/:$/.test(text) && !/\d/.test(text))) section = heading
    else {
      const spot = text.match(/^([A-Za-z]{1,3}\d{1,3})[\s:.\-]+(.+)$/)
      out.push(spot ? [spot[2]!, section, spot[1]!] : [text, section, ''])
    }
  }
  return out.length ? out : [['', '', '']]
}

function guessRoles(rows: string[][], titles: (Role | null)[], width: number): Role[] {
  const cells = (i: number): string[] => rows.map((r) => r[i]!).filter(Boolean)
  const rate = (i: number, test: (s: string) => boolean): number => {
    const list = cells(i)
    return list.length ? list.filter(test).length / list.length : 0
  }
  const roles: Role[] = Array.from({ length: width }, (_, i) => titles[i] ?? 'ignore')
  const free = (i: number): boolean => !titles[i]
  const has = (r: Role): boolean => roles.includes(r)
  const columns = Array.from({ length: width }, (_, i) => i)
  const claim = (role: Role, test: (s: string) => boolean, least: number): void => {
    if (has(role)) return
    const best = columns.filter((i) => free(i) && roles[i] === 'ignore').map((i) => ({ i, r: rate(i, test) })).sort((a, b) => b.r - a.r)[0]
    if (best && best.r >= least) roles[best.i] = role
  }
  claim('section', namesInstrument, 0.5)
  claim('spot', isSpot, 0.7)
  // A titled name column can still hold "Lopez, Ava".
  roles.forEach((r, i) => {
    if (r === 'name' && rate(i, isLastFirst) > 0.6) roles[i] = 'lastFirst'
  })
  if (!has('name') && !has('lastFirst') && !has('first') && !has('last')) {
    claim('lastFirst', isLastFirst, 0.6)
    if (!has('lastFirst')) claim('name', isFullName, 0.5)
    if (!has('lastFirst') && !has('name')) {
      const words = columns.filter((i) => roles[i] === 'ignore' && free(i) && rate(i, (s) => s.split(/\s+/).every(isWord)) > 0.7 && new Set(cells(i)).size > cells(i).length * 0.4)
      // Two bare name columns nearly always come out of a gradebook as last name, then first.
      if (words.length >= 2) [roles[words[0]!], roles[words[1]!]] = ['last', 'first']
      else if (words.length) roles[words[0]!] = 'name'
      else claim('name', (s) => /\p{L}/u.test(s), 0.6)
    }
  }
  return roles
}

export function entriesOf(table: RosterTable, roles: Role[] = table.roles): RosterEntry[] {
  const at = (row: string[], role: Role): string => row[roles.indexOf(role)]?.trim() ?? ''
  return table.rows
    .map((row) => {
      const flipped = at(row, 'lastFirst')
      const asked = flipped ? firstLast(flipped) : ''
      const typed = (at(row, 'name') || asked || `${at(row, 'first')} ${at(row, 'last')}`).replace(/\s+/g, ' ').trim()
      const name = calmName(firstLast(typed, (first) => !namesInstrument(first) && !isRank(first)))
      return { name, section: at(row, 'section'), spot: at(row, 'spot').replace(/[\s-]/g, '').toUpperCase(), ...(name === typed ? {} : { typed: flipped || typed }) }
    })
    .filter((e) => e.name)
}

// ───────────────────────── Section names

export type SectionMatch = { to: { kind: 'have'; sectionId: Id } | { kind: 'new'; code: string }; sure: boolean } | null

/**
 * Finds the section someone means: one already in the show if possible, otherwise a standard one to add. When a student
 * is down for two instruments, a section `inUse` wins, so one "Picc/Flute" does not start a section alone.
 */
export function matchSection(text: string, sections: readonly Section[], inUse: ReadonlySet<string> = new Set()): SectionMatch {
  if (!text.trim()) return null
  const words = sectionWords(text)
  const exact = sections.find((s) => s.name.toLowerCase() === text.trim().toLowerCase() || s.code.toLowerCase() === text.trim().toLowerCase()) ?? sections.find((s) => words && sectionWords(s.name) === words)
  if (exact) return { to: { kind: 'have', sectionId: exact.id }, sure: true }
  const read = readInstrument(text)
  if (!read) return null
  const found = read.codes.map((code) => {
    const standard = SECTION_LIBRARY.find((s) => s.code === code)!
    const same = sections.find((s) => sectionWords(s.name) === sectionWords(standard.name)) ?? sections.find((s) => s.equipment === standard.equipment && s.family === standard.family)
    return { code, same }
  })
  const pick = found.find((f) => f.same ?? inUse.has(f.code)) ?? found[0]!
  return { to: pick.same ? { kind: 'have', sectionId: pick.same.id } : { kind: 'new', code: pick.code }, sure: read.sure }
}

// ───────────────────────── Names → spots

/**
 * Where each written section goes: a section id, "new:CODE" for a standard one to add, "own:NAME" for one named the way
 * it was written, or "" to leave those people out.
 */
export type SectionMap = Record<string, string>

const NO_SECTION = 'No section yet'

/** Nobody is left out unless the director says so: whoever plays something unknown gets a section of that name. */
export function guessSections(entries: readonly RosterEntry[], sections: readonly Section[]): { map: SectionMap; /** Written sections worth a look. */ check: string[] } {
  const written = [...new Set(entries.map((e) => e.section))]
  const inUse = new Set(written.flatMap((w) => {
    const read = readInstrument(w)
    return read?.sure ? read.codes : []
  }))
  const map: SectionMap = {}
  const check: string[] = []
  for (const w of written) {
    const m = matchSection(w || NO_SECTION, sections, inUse)
    map[w] = !m ? `own:${w || NO_SECTION}` : m.to.kind === 'have' ? m.to.sectionId : `new:${m.to.code}`
    // Spots like T4 say where people go without any section.
    if (!m?.sure && (w || entries.some((e) => !e.section && !e.spot))) check.push(w)
  }
  return { map, check }
}

/** The section an answer in the map stands for, when the show does not have it yet. */
function sectionToAdd(to: string, sections: readonly Section[]): Omit<Section, 'id'> | null {
  if (to.startsWith('new:')) return SECTION_LIBRARY.find((s) => s.code === to.slice(4))!
  if (!to.startsWith('own:')) return null
  const name = to.slice(4)
  const letters = name.toUpperCase().replace(/[^A-Z]/g, '') || 'S'
  // Letters a standard section would want stay free for it: a marimba is not M, which every reader takes for mellophones.
  const taken = [...sections, ...SECTION_LIBRARY.map((s) => ({ ...s, id: s.code }))]
  const code = [letters.slice(0, 1), letters.slice(0, 2), letters.slice(0, 3)].find((c) => freeCode(taken, c) === c) ?? freeCode(taken, letters.slice(0, 2))
  return { name: cased(name), code, family: 'other', color: OTHER_COLOR, symbol: 'circle', equipment: 'none' }
}
const OTHER_COLOR = '#5a6b62'
const cased = (s: string): string => (/\p{Ll}/u.test(s) && /\p{Lu}/u.test(s) ? s : s.charAt(0).toUpperCase() + s.slice(1).toLowerCase())

/** A roster as the sections of a new show: score order, then whatever the list called its own. */
export function rosterSections(entries: readonly RosterEntry[], map: SectionMap): StartOptions['sections'] {
  const names = new Map<string, string[]>()
  for (const e of entries) {
    const to = map[e.section]
    if (to) names.set(to, [...(names.get(to) ?? []), e.name])
  }
  const order = [...SECTION_LIBRARY.map((s) => `new:${s.code}`), ...[...names.keys()].filter((k) => k.startsWith('own:'))]
  const made: Section[] = []
  return order.filter((to) => names.has(to)).map((to) => {
    const section = sectionToAdd(to, made)!
    made.push({ ...section, id: to })
    return { section, count: names.get(to)!.length, names: names.get(to) }
  })
}

export interface RosterPlan {
  /** Names going onto spots that exist. `was` is the name being replaced, if any. */
  seat: { id: PerformerId; label: string; name: string; was?: string }[]
  /** People with no spot in the drill yet. */
  extra: { section: string; names: string[] }[]
  /** People the director chose to leave out. */
  skipped: RosterEntry[]
  /** Spots in the listed sections still without a name afterwards. */
  open: string[]
  /** Already on the roster exactly as listed. */
  same: number
}

export interface RosterOptions {
  /** Clear the names already in the listed sections first, instead of filling the blanks. */
  replace: boolean
}

export function planRoster(show: Show, entries: RosterEntry[], map: SectionMap, opts: RosterOptions): RosterPlan {
  const plan: RosterPlan = { seat: [], extra: [], skipped: [], open: [], same: 0 }
  const groups = new Map<string, RosterEntry[]>()
  const byLabel = new Map(show.performers.map((p) => [labelOf(show, p).toUpperCase(), p]))
  const seated = new Set<PerformerId>()
  const seat = (p: Performer, name: string): void => {
    seated.add(p.id)
    if (p.name === name && !p.vacant) plan.same++
    else plan.seat.push({ id: p.id, label: labelOf(show, p), name, ...(p.name ? { was: p.name } : {}) })
  }
  const waiting: RosterEntry[] = []
  for (const e of entries) {
    const spot = e.spot ? byLabel.get(e.spot) : undefined
    if (spot && !seated.has(spot.id)) seat(spot, e.name)
    else waiting.push(e)
  }
  for (const e of waiting) {
    const to = map[e.section] ?? ''
    if (!to) {
      plan.skipped.push(e)
      continue
    }
    groups.set(to, [...(groups.get(to) ?? []), e])
  }
  const lower = (s: string | undefined): string => (s ?? '').toLowerCase()
  for (const [to, list] of groups) {
    const spots = show.performers.filter((p) => p.sectionId === to && !seated.has(p.id))
    const left: string[] = []
    for (const e of list) {
      const already = spots.find((p) => !seated.has(p.id) && lower(p.name) === lower(e.name))
      if (already && !opts.replace) seat(already, e.name)
      else left.push(e.name)
    }
    const blank = spots.filter((p) => !seated.has(p.id) && (opts.replace || !p.name))
    left.splice(0, blank.length).forEach((name, i) => seat(blank[i]!, name))
    if (left.length) plan.extra.push({ section: to, names: left })
    for (const p of blank) if (!seated.has(p.id)) plan.open.push(labelOf(show, p))
  }
  return plan
}

/** Writes the names in. With `addExtra`, people without a spot join the end of their section's line in every set. */
export function applyRoster(show: Show, plan: RosterPlan, opts: RosterOptions & { addExtra: boolean }): Show {
  const names = new Map(plan.seat.map((s) => [s.id, s.name]))
  const cleared = new Set(opts.replace ? plan.open : [])
  let next: Show = {
    ...show,
    performers: show.performers.map((p) => {
      const name = names.get(p.id)
      if (name) {
        const { vacant: _, ...rest } = p
        return { ...rest, name }
      }
      if (!cleared.has(labelOf(show, p)) || !p.name) return p
      const { name: _, ...rest } = p
      return rest
    }),
  }
  if (!opts.addExtra) return next
  for (const { section, names: people } of plan.extra) {
    let id = section
    const add = sectionToAdd(section, next.sections)
    if (add) {
      next = addSection(next, add)
      id = next.sections.at(-1)!.id
    }
    next = next.performers.some((p) => p.sectionId === id)
      ? makeRewriter(next, { kind: 'join', sectionId: id, names: people, spots: [], beside: null }).plan('end').show
      : addPerformers(next, id, people.length, undefined, people).show
  }
  return next
}

// ───────────────────────── Keeping sections in order

export function moveSection(show: Show, id: Id, by: -1 | 1): Show {
  const from = show.sections.findIndex((s) => s.id === id)
  const to = from + by
  if (from < 0 || to < 0 || to >= show.sections.length) return show
  const sections = show.sections.slice()
  ;[sections[from], sections[to]] = [sections[to]!, sections[from]!]
  return { ...show, sections, performers: sortPerformers(sections, show.performers) }
}

/** 'listed' only closes the holes in the numbering; 'names' goes A to Z by last name; 'field' goes side 1 to side 2. */
export type NumberOrder = 'listed' | 'names' | 'field'

export function renumberSection(show: Show, sectionId: Id, order: NumberOrder, setIndex = 0): Show {
  const people = show.performers.filter((p) => p.sectionId === sectionId)
  const at = show.sets[setIndex]!.positions
  const lastFirst = (p: Performer): string => (p.name ?? '').trim().toLowerCase().split(/\s+/).reverse().join(' ')
  if (order === 'names') people.sort((a, b) => Number(!a.name) - Number(!b.name) || lastFirst(a).localeCompare(lastFirst(b)) || a.number - b.number)
  // Two people on the same yard line count from the front, the way a file is read.
  if (order === 'field') people.sort((a, b) => (Math.abs(at[a.id]!.x - at[b.id]!.x) < 0.25 ? at[a.id]!.y - at[b.id]!.y : at[a.id]!.x - at[b.id]!.x))
  const number = new Map(people.map((p, i) => [p.id, i + 1]))
  if (people.every((p) => p.number === number.get(p.id))) return show
  return { ...show, performers: sortPerformers(show.sections, show.performers.map((p) => (number.has(p.id) ? { ...p, number: number.get(p.id)! } : p))) }
}

/** A label nobody else in the show uses yet, starting from the one that was asked for. */
export function freeCode(sections: readonly Section[], wanted: string): string {
  const used = new Set(sections.map((s) => s.code.toUpperCase()))
  if (!used.has(wanted.toUpperCase())) return wanted
  for (let i = 0; i < 26; i++) {
    const next = `${wanted}${String.fromCharCode(65 + i)}`
    if (!used.has(next.toUpperCase())) return next
  }
  return wanted
}
