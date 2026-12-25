/**
 * Turns the loose words of a printed coordinate sheet back into performers and their rows.
 *
 * A PDF only knows where each piece of text sits on the page. Programs arrange the same facts differently, and people
 * rename the headings, so a row is recognised by what it says: a side-to-side dot next to a front-to-back dot.
 * Headings and positions then tell which number is the set, the measure or the counts, and where one performer's card
 * ends and the next begins. Works on one to any number of cards per page.
 *
 * Nothing that looks like part of a dot is dropped without a word: it is read, or it is listed as unread.
 */
import { holdIn, readCounts, readSetLine, type Counted, type SetFacts } from './facts'
import { cellsOf, say, toLines, unglue, unstick, type Line, type TextItem, type Word } from './lines'
import { isDepth, isLabel, isSetName, isSide, tidyLabel, tidyName, tidySet, type ParsedDot, type ParsedPerson, type ParsedShow, type UnreadRow } from './parsed'

// ───────────────────────── One dot on one line

interface Found { before: Word[]; side: Word[]; depth: Word[]; after: Word[] }

const LONGEST_HALF = 14
const STARTS_SIDE = /^\(?(side|sd?[12ab]?|s[lr]|left|right|[lr]|stage|on|at|split.*|between|goal|\d.*|[.¼½¾⅓⅔⅛⅜⅝⅞].*)\W*$/i
/** What can be left on a line of its own when a long cell wraps: "On back" with "hash" underneath. */
const PIECE = /^\W*(on|at|of|from|front|back|home|visitors?|behind|line|ln)\W*$/i
/** Words that belong to a dot. Finding one outside the part that was read means part of the dot was missed. */
const DOT_WORD = /^\W*\d*(side.*|sd?[12]|left|right|stage|in|inside|out|outside|steps?|stps?|split.*|yds?|yards?|hash.*|fh|bh|fsl|bsl)\W*$/i
const hasDotWord = (words: Word[]): boolean => words.some((w) => DOT_WORD.test(w.text))
/** Everything a dot can be made of, numbers and small words included. */
const VOCABULARY = /^\W*([\d.:+-]*|\d*(side.*|sd?[12ab]?|[abfilor]|left|right|stage|in|ins|inside|out|outs|outside|of|the|on|at|to|from|and|steps?|stps?|split.*|between|yds?|yards?|ln|line|yardline|hash.*|fh|bh|fsl|bsl|front|back|behind|bhd|beh|home|visitors?|hs|ncaa|nfl|ch|goal))\W*$/i
const strangers = (words: Word[]): number => words.filter((w) => !VOCABULARY.test(w.text)).length
/** Half a dot in a cell of its own, such as "2.5 In" or "Behind FH". */
const isPart = (cell: Word[]): boolean => strangers(cell) === 0 && /\b(in|out|inside|outside|behind|bhd|front|hash|fh|bh|fsl|bsl)\b/i.test(say(cell))
/** A line with a number and a direction or a mark in it that nothing made sense of. */
function looksLikeRow(words: Word[]): boolean {
  const text = say(words).replace(/\bs(ide)?\s*[12ab]\b/gi, ' ')
  return strangers(words) <= 2 && /\d/.test(text) && /\b(in|out|inside|outside|behind|bhd|front|hash|fh|bh|fsl|bsl)\b/i.test(text)
}

/** A side-to-side dot with a front-to-back dot after it, and whatever stands around them. */
function findDot(words: Word[], from = 0): { row: Found; end: number } | null {
  const gapAfter = (i: number): number => {
    const next = words.findIndex((w, k) => k > i && w.gap)
    return next < 0 ? words.length : next
  }
  const found = (s: number, e: number, f: number): { row: Found; end: number } => ({ row: { before: words.slice(from, s), side: words.slice(s, e), depth: words.slice(e, f), after: words.slice(f) }, end: f })
  // A bare number in front of the dot is a set, a measure or the counts. "0 | S1 45" is not "0 steps on the 45".
  const loose = (s: number): boolean => {
    const next = words[s + 1]
    if (!next) return false
    // Snare drum 1 is S1 too: "S1 | Side 2: On 45".
    if (/^s\d+$/i.test(words[s]!.text)) return next.gap && /^\(?(side|sd?[12]|s[lr]|left|right|stage)/i.test(next.text)
    return /^\d+$/.test(words[s]!.text) && (next.gap || /^\(?(side|sd?[12]|s[lr]|left|right|[lr]|stage|on|at|split|between|goal)/i.test(next.text))
  }
  // Most sheets have clear columns, and reading those costs a fraction of trying every way to cut the line.
  for (let s = from; s < words.length; s = gapAfter(s)) {
    // Never step over part of a dot to get to a clearer one: the card on the left would lose its row.
    if (words.slice(from, s).some((w, i) => DOT_WORD.test(w.text) && !loose(from + i))) break
    if (!STARTS_SIDE.test(words[s]!.text) || loose(s)) continue
    const e = gapAfter(s)
    const f = gapAfter(e)
    if (e < words.length && f - s <= 2 * LONGEST_HALF && isSide(say(words.slice(s, e))) && isDepth(say(words.slice(e, f)))) return found(s, e, f)
  }
  for (let s = from; s < words.length; s++) {
    if (!STARTS_SIDE.test(words[s]!.text) || loose(s)) continue
    const ends: number[] = []
    for (let e = Math.min(words.length - 1, s + LONGEST_HALF); e > s; e--) if (isSide(say(words.slice(s, e)))) ends.push(e)
    // "S1 50 +2 out FSL" can be cut in two places. A visible gap between columns settles it.
    ends.sort((a, b) => Number(words[b]!.gap) - Number(words[a]!.gap) || b - a)
    for (const e of ends) for (let f = Math.min(words.length, e + LONGEST_HALF); f > e; f--) if (isDepth(say(words.slice(e, f)))) return found(s, e, f)
  }
  return null
}

const findDots = (words: Word[]): Found[] => {
  const out: Found[] = []
  for (let hit = findDot(words); hit; hit = findDot(words, hit.end)) out.push(hit.row)
  return out
}

/** The dot on one card's part of a line, but only when no other part of a dot is left lying around it. */
function wholeDot(words: Word[], head: Head | null): Found | null {
  // S1 in the label column is a snare drum, not a side: "S1 | On 50" is on the 50.
  const labelled = head && /^s[12]$/i.test(words[0]!.text) && ['label', 'symbol'].includes(head.columns[nearest(head.columns, words[0]!)]!.is) ? 1 : 0
  const row = findDot(words, labelled)?.row
  if (row && labelled) row.before.unshift(words[0]!)
  if (!row) return null
  // Rehearsal marks and names are free text, and may well say "Out chorus". S1 can be a snare drum.
  const free = head?.columns.filter((c) => ['measure', 'title', 'name', 'label', 'symbol'].includes(c.is)) ?? []
  // Half a dot can look whole: "Side 1: 2 steps outside | 50 yd ln" must never come in as "on the 50".
  if (hasDotWord(row.before.filter((w) => !free.some((c) => w.x < c.end && w.end > c.x)))) return null
  const notes = head?.columns.filter((c) => c.is === 'other') ?? []
  const after = cellsOf(row.after)
  if (row.after[0] && !row.after[0].gap && hasDotWord(after[0]!)) return null
  if (after.some((cell) => isPart(cell) && !notes.some((c) => cell[0]!.x < c.end && cell.at(-1)!.end > c.x))) return null
  return row
}

// ───────────────────────── Headings

type Kind = 'set' | 'measure' | 'counts' | 'hold' | 'title' | 'label' | 'symbol' | 'name' | 'id' | 'section' | 'side' | 'depth' | 'piece' | 'other'
interface Column { is: Kind; text: string; x: number; end: number }
interface Head {
  columns: Column[]
  x: number
  end: number
  size: number
  /** One of our own dot cards. Their rows never wrap, so every other line on them is a note. */
  ours: boolean
}

const HEADINGS: [Kind, RegExp][] = [
  ['other', /^(next\s?step|step\s?size|(next|to)\s?(set|dot)|notes?|comments?|instructions?|facing|face|distance|interval|size)$/i],
  ['side', /^(side\s?(1|a)?\s?(-|to|\/|–)\s?side(\s?(2|b))?|side\s?1\s?side\s?2|left\s?(-|to|\/|–)\s?right|side to side|horizontal|yard\s?lines?|x)$/i],
  ['depth', /^((front|home)\s?(-|to|\/|–)?\s?(back|visitor|away)|vertical|y)$/i],
  ['set', /^(sets?|page|tab|chart|#)(\s?(#|no\.?|number))?$/i],
  ['measure', /^(meas(ures?)?|m{1,2}s?|bars?)\.?$/i],
  ['counts', /^(counts?|cts?|cnts?)\.?$/i],
  ['hold', /^holds?(\s?(counts?|cts?))?$/i],
  ['title', /^(set\s)?title$/i],
  ['label', /^(label|performer|position|spot|marcher)$/i],
  ['symbol', /^symbol$/i],
  ['name', /^name$/i],
  ['id', /^id$/i],
  ['section', /^(section|instrument)$/i],
  ['piece', /^(side|side of (the )?field|steps?|stps?|steps? \S+( \S+){0,3}|in\s?(\/|or)\s?out|inside\s?(\/|or)\s?outside|dir(ection)?|front\s?(\/|or)\s?behind|f\s?\/\s?b|hash(\s?marks?)?|ref(erence)?|yd\s?(ln|line)|yard|line)$/i],
]
const STARTS_TABLE = /^(sets?|page|tab|chart|#|label|performer|position|spot|marcher|symbol)\W*$/i
const isOurs = (columns: Column[]): boolean => /^Set\|Counts\|(Hold\|)?(Bars\|)?Side to side\|Front to back(\|step|\|size)?$/.test(columns.map((c) => c.text).join('|'))

/** The heading rows on this line, one per card. */
function findHeads(words: Word[]): Head[] {
  // Most lines are rows, and this is a quick way to know.
  if (!words.some((w) => STARTS_TABLE.test(w.text))) return []
  interface Group extends Column { size: number }
  const groups: Group[] = []
  const stray = (g: Group | undefined): boolean => g?.is === 'other' && !HEADINGS[0]![1].test(g.text)
  for (let i = 0; i < words.length; ) {
    let used = 0
    for (let n = Math.min(5, words.length - i); n > 0 && !used; n--) {
      const part = words.slice(i, i + n)
      const is = HEADINGS.find(([, re]) => re.test(say(part)))?.[0]
      if (!is || (is === 'piece' && part.some((w, k) => k > 0 && w.gap))) continue
      // The "Hash" of "Back Hash", from a row on the card beside this one.
      if (is === 'piece' && !part[0]!.gap && stray(groups.at(-1))) continue
      groups.push({ is, text: say(part), x: part[0]!.x, end: part.at(-1)!.end, size: part[0]!.size })
      used = n
    }
    if (!used) {
      const w = words[i]!
      const last = groups.at(-1)
      if (last?.is === 'other' && !w.gap && last.end === words[i - 1]?.end) {
        last.text += ` ${w.text}`
        last.end = w.end
      } else groups.push({ is: 'other', text: w.text, x: w.x, end: w.end, size: w.size })
    }
    i += used || 1
  }
  // A card beside this one may have its own rows or its name on the same line. Those are not headings.
  const isValue = (g: Group): boolean => stray(g) && /[\d:]/.test(g.text)
  const pure = !groups.some(isValue)
  const runs: number[][] = []
  groups.forEach((g, i) => {
    if (isValue(g)) runs.push([])
    if (g.is === 'other') return
    const run = runs.at(-1)
    if (!run || (g.is !== 'piece' && run.some((k) => groups[k]!.is === g.is))) runs.push([i])
    else run.push(i)
  })
  const kinds = (run: number[]): Kind[] => run.map((k) => groups[k]!.is)
  const heads = runs.filter((run) => {
    const is = kinds(run)
    return run.length >= 3 && is.some((k) => k === 'side' || k === 'depth' || k === 'counts' || k === 'piece') && is.some((k) => k === 'set' || k === 'label' || k === 'symbol')
  })
  const head = (first: number, end: number): Head => {
    const columns = groups.slice(first, end).map(({ is, text, x, end }) => ({ is, text, x, end }))
    return { columns, x: columns[0]!.x, end: columns.at(-1)!.end, size: groups[first]!.size, ours: isOurs(columns) }
  }
  return heads.map((run, n) => {
    let [first, last] = [run[0]!, run.at(-1)!]
    // Our own headings are known word for word, so a note on the next card is never taken for one more.
    for (const end of [last + 2, last + 1]) {
      const own = head(first, end)
      if (own.ours) return own
    }
    const keep = (i: number): boolean => groups[i]?.is === 'other' && (pure || !stray(groups[i]!))
    const space = (i: number): number => groups[i + 1]!.x - groups[i]!.end
    // What stands between two tables belongs to the one it is closer to: the widest space is the gutter.
    const next = heads[n + 1]?.[0]
    if (next !== undefined) {
      let gutter = last
      for (let i = last; i < next; i++) if (space(i) > space(gutter)) gutter = i
      while (last < gutter && keep(last + 1)) last++
    } else while (keep(last + 1)) last++
    const before = heads[n - 1]?.at(-1)
    if (before !== undefined) {
      let gutter = before
      for (let i = before; i < first; i++) if (space(i) > space(gutter)) gutter = i
      while (first > gutter + 1 && keep(first - 1)) first--
    } else while (keep(first - 1)) first--
    return head(first, last + 1)
  })
}

const has = (head: Head, is: Kind): boolean => head.columns.some((c) => c.is === is)
/** A list of sets and their counts with no dots in it, such as a count sheet. */
const isTiming = (head: Head): boolean => has(head, 'set') && has(head, 'counts') && !has(head, 'side') && !has(head, 'depth') && !has(head, 'piece')

const away = (c: Column, w: { x: number; end: number }): number => Math.max(0, c.x - w.end, w.x - c.end) + Math.abs(c.x + c.end - w.x - w.end) / 100
const nearest = (columns: Column[], w: { x: number; end: number }): number => columns.reduce((best, c, i) => (away(c, w) < away(columns[best]!, w) ? i : best), 0)

interface Entry extends Word { cell: number }
/** Words, with joined pieces ("5 - 8") counted as one as long as nothing separates them. */
function entriesOf(words: Word[]): Entry[] {
  const out: Entry[] = []
  let cell = -1
  for (const w of words) {
    if (w.gap || cell < 0) cell++
    const last = out.at(-1)
    if (last && !w.gap && (/[-–+]$/.test(last.text) || /^[-–+]/.test(w.text))) {
      last.text += w.text
      last.end = w.end
    } else out.push({ ...w, cell })
  }
  return out
}

/** Shares out words among the columns they stand under. */
function shareOut(words: Word[], columns: Column[]): string[] {
  const out = columns.map(() => '')
  const add = (i: number, text: string): void => void (out[i] = out[i] ? `${out[i]} ${text}` : text)
  const cells = cellsOf(words)
  if (cells.length === columns.length) {
    cells.forEach((c, i) => add(i, say(c)))
    return out
  }
  const entries = entriesOf(words)
  // Text without any gaps does not say where a word stands, so it goes by the order and what the word looks like.
  if (cells.length === 1 && entries.length === columns.length) return entries.map((e) => e.text)
  if (cells.length === 1 && entries.length < columns.length) {
    const range = columns.findIndex((c) => c.is === 'measure')
    const numbers = columns.flatMap((c, i) => (c.is === 'counts' || c.is === 'hold' ? [i] : []))
    entries.forEach((e, k) => add(!k ? 0 : range >= 0 && !/^\d+$/.test(e.text) ? range : (numbers.shift() ?? nearest(columns, e)), e.text))
    return out
  }
  const under = entries.map((e) => nearest(columns, e))
  // Two cells under one heading means the columns are not lined up with their headings, so the order decides.
  const crossed = under.some((u, i) => i > 0 && u === under[i - 1] && entries[i]!.cell !== entries[i - 1]!.cell)
  entries.forEach((e, i) => add(crossed && entries.length === columns.length ? i : under[i]!, e.text))
  return out
}

type Cells = Partial<Record<Kind, string>>
const byKind = (columns: Column[], texts: string[]): Cells => {
  const out: Cells = {}
  columns.forEach((c, i) => texts[i] && (out[c.is] = out[c.is] ? `${out[c.is]} ${texts[i]}` : texts[i]))
  return out
}

/** What stands before a dot when there are no headings: the set first, then the measure and the counts. */
function guessLeading(words: Word[], knowsSet: boolean): Cells {
  const entries = entriesOf(words).map((e) => e.text)
  const label = /^[a-z]{1,5}-?\d{1,3}$/i.test(entries[0] ?? '')
  if (label && knowsSet) return { label: entries[0], name: entries.slice(1).join(' ') }
  if (label && isSetName(entries[1] ?? '')) return { label: entries[0], ...guessLeading(words.slice(1), false) }
  const [set = '', ...rest] = entries
  const range = rest.find((e) => /^\d+[-–]\d+$/.test(e))
  const numbers = rest.filter((e) => e !== range)
  return range || rest.length < 2 ? { set, measure: range, counts: numbers[0] } : { set, measure: rest[0], counts: rest[1] }
}

// ───────────────────────── Card headers

const KEYS = /\b(performer|symbol|label|id|name|student|title|show|production|song|movement|section|instrument|drill|dot|spot|position)\s*(?:#|no\.?|number|name|id)?\s*:/gi
const FOOTER = /^\W*(printed\b|page\s*\d+|\d+\s+of\s+\d+|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|copyright|©|https?:|www\.)/i
/** "Side to side: Side 1: On 45" says the same thing twice. */
const DOT_KEY = /^\W*(side to side|left to right|horizontal|front to back|vertical|dot|coordinates?|position)\s*:$/i

interface Identity { label: string; name: string; id: string; section: string; title: string; vacant?: boolean }

const spaced = (words: Word[]): string => words.map((w, i) => (i ? (w.gap ? '   ' : ' ') : '') + w.text).join('')

const BIG = 1.9
/** Our own cards: a label far bigger than anything else, with the name and section beside it and the title at the right. */
function readBigLabel(lines: Line[], head: Head): Identity | null {
  const at = lines.findLastIndex((l) => l.words[0]!.size > head.size * BIG)
  if (at < 0) return null
  const { words, y } = lines[at]!
  const { size } = words[0]!
  const beside = words.findIndex((w) => w.size < size * 0.9)
  const label = say(beside < 0 ? words : words.slice(0, beside))
  const above = lines[at - 1]
  const top = above && y - above.y < size ? cellsOf(above.words) : []
  const under = beside < 0 ? [] : cellsOf(words.slice(beside))
  // A name too long for the card ends in dots. They stay, so nobody takes it for the whole name.
  const full = (cell: Word[] | undefined): string => (cell && say(cell) !== '…' ? say(cell) : '')
  const labelEnd = (beside < 0 ? words : words.slice(0, beside)).at(-1)!.end
  if (top[0] && top[0][0]!.x > labelEnd + size) top.unshift([])
  const who = full(top[0])
  // The section stands right under a name. Anything further along is the version.
  const section = under[0] && top[0]?.[0] && Math.abs(under[0][0]!.x - top[0][0].x) < 2 ? full(under[0]) : ''
  const vacant = !!section && who === 'Open spot'
  return { label: label.slice(0, 16), name: section && !vacant ? who : '', id: '', section: (section || who).slice(0, 40), title: full(top[1]).slice(0, 80), ...(vacant && { vacant }) }
}

function readIdentity(lines: Line[], head: Head | null): Identity {
  if (head?.ours) {
    const big = readBigLabel(lines, head)
    if (big) return big
  }
  const said = new Map<string, string>()
  const loose: string[] = []
  for (const { words } of lines) {
    const text = spaced(words)
    if (FOOTER.test(text)) continue
    const keys = [...text.matchAll(KEYS)]
    if (!keys.length) {
      loose.push(...text.split(/\s{3,}/))
      continue
    }
    if (keys[0]!.index > 0) loose.push(...text.slice(0, keys[0]!.index).split(/\s{3,}/))
    keys.forEach((k, i) => {
      const [value = '', ...others] = text.slice(k.index + k[0].length, keys[i + 1]?.index).trim().split(/\s{3,}/)
      const key = k[1]!.toLowerCase()
      if (!said.has(key)) said.set(key, value.trim())
      loose.push(...others)
    })
  }
  const get = (...keys: string[]): string => keys.map((k) => said.get(k)).find((v) => v) ?? ''
  const symbol = get('symbol')
  let label = get('label', 'dot', 'spot', 'position')
  let name = tidyName(get('name', 'student'))
  const performer = tidyName(get('performer'))
  if (performer && !label && isLabel(performer)) label = performer
  else name ||= performer
  // A sheet that prints the symbol and the number apart means them to be read together.
  if (/^[a-z]{1,5}$/i.test(symbol) && /^\d/.test(label)) label = symbol + label
  if (!label && !said.size) {
    for (const text of loose) {
      const m = text.match(/^\W*([a-z]{1,4}\s?-?\d{1,3})\b[\s:,–-]*(.*)$/i)
      if (!m || /^\W*(s[12]\s+\d|side|set|page|on\s|at\s)/i.test(text)) continue
      label = m[1]!
      name ||= tidyName(m[2]!)
      break
    }
  }
  const plain = (t: string): boolean => /[a-z]{3}/i.test(t) && !readSetLine(t) && !/^\W*(cont(inued|\.)?|coordinate|dot|drill|performer|next|step|counts?|holds?|measures?|bars?).{0,20}$/i.test(t) && tidyLabel(t) !== tidyLabel(label) && t !== name
  const title = get('title', 'show', 'production', 'drill', 'song', 'movement') || (loose.find(plain) ?? '')
  return { label: tidyLabel(label), name, id: get('id').slice(0, 24), section: get('section', 'instrument').slice(0, 40), title: title.replace(/\W*\bcont(inued|'d|\.)?\W*$/i, '').slice(0, 80) }
}

const identifies = (lines: Line[]): boolean => {
  const id = readIdentity(lines, null)
  return !!(id.label || id.name || id.id)
}

// ───────────────────────── Cards

interface Row { cells: Cells; side: string; depth: string; /** Said on a line above, for sheets that head each set. */ facts: SetFacts | null; hold: number | null }
interface Card {
  page: number
  column: number
  y: number
  head: Head | null
  header: Line[]
  rows: Row[]
  /** Every line under the headings, for reading the sheet as a table when its dots are cut into columns. */
  body: Word[][]
  facts: SetFacts | null
  /** The 2 of "Card 2 of 3". */
  part: number
}

interface Seen { line: Line; words: Word[]; found: Found[]; heads: Head[] }

/** Splits a page into its columns of cards: the left edge of each. */
function columnEdges(lines: Seen[]): number[] {
  interface Spot { left: number; mid: number; depth: number; right: number; head: boolean; before: Word[] }
  const all = lines.flatMap((l) => l.heads)
  const heads = all.map((h): Spot => {
    const side = h.columns.find((c) => c.is === 'side' || c.is === 'piece')
    return { left: h.x, mid: side?.x ?? h.x + 60, depth: (h.columns.find((c) => c.is === 'depth') ?? h.columns.at(-1)!).x, right: h.end, head: true, before: [] }
  })
  // Every one of our own cards has its headings, and the notes on it can give dots anywhere across it.
  const spots = all.some((h) => h.ours) ? [] : lines.flatMap((l) => l.found).flatMap((r): Spot[] => {
    const mid = r.side[0]!.x
    // A dot under the headings of a card is on that card, even when it is part of a note and starts somewhere else.
    if (heads.some((h) => mid > h.left - 2 && mid < h.right)) return []
    return [{ left: (r.before[0] ?? r.side[0]!).x, mid, depth: r.depth[0]!.x, right: r.depth.at(-1)!.end, head: false, before: r.before }]
  })
  spots.push(...heads)
  spots.sort((a, b) => a.mid - b.mid)
  const groups: Spot[][] = []
  for (const s of spots) {
    if (groups.length && s.mid - groups.at(-1)!.at(-1)!.mid < 80) groups.at(-1)!.push(s)
    else groups.push([s])
  }
  const usual = (group: Spot[]): number => {
    const sizes = group.filter((s) => !s.head).map((s) => cellsOf(s.before).length).sort((a, b) => a - b)
    return sizes[Math.floor(sizes.length / 2)] ?? 0
  }
  return groups.map((group, i) => {
    const last = groups[i - 1]
    if (!last) return -Infinity
    const heads = group.filter((s) => s.head)
    if (heads.length) {
      // Whatever the table to the left prints after its dots, the widest clear strip before this one's headings is the gutter.
      const to = Math.min(...heads.map((h) => h.left))
      const from = Math.max(...(last.some((s) => s.head) ? last.filter((s) => s.head) : last).map((s) => s.depth))
      const taken = lines.filter((l) => l.found.length || l.heads.length).flatMap((l) => l.line.words).filter((w) => w.end > from && w.x < to).sort((a, b) => a.x - b.x)
      let [end, best] = [from, { from, to: from }]
      for (const w of [...taken, { x: to, end: to }]) {
        if (w.x - end > best.to - best.from) best = { from: end, to: w.x }
        end = Math.max(end, w.end)
      }
      // A name above the table can start a little to its left.
      return Math.max((best.from + best.to) / 2, best.to - 30)
    }
    // Without headings, the first table on the page shows how much stands before a dot. More than that is the end of the row to the left.
    const most = usual(groups[0]!)
    const left = Math.min(...group.map((s) => (most && usual(group) > most ? (cellsOf(s.before).at(-most)?.[0]!.x ?? s.left) : s.left)))
    // Halfway through the gutter, so a header that starts a little left of its table still belongs to it.
    return (Math.min(Math.max(...last.map((s) => s.right)), left) + left) / 2
  })
}

/** A table of everyone with the sets side by side: a line per performer, a dot under each "Set 4". */
function acrossPage(seen: Seen[], miss: (words: Word[]) => void): Card | null {
  const named = (words: Word[]): { x: number; facts: SetFacts }[] => {
    const cells = cellsOf(words)
    const sets = cells.flatMap((c) => {
      const facts = findDot(c) ? null : readSetLine(say(c))
      return facts ? [{ x: c[0]!.x, facts }] : []
    })
    return sets.length > 1 && sets.length >= cells.length - 2 && new Set(sets.map((s) => s.facts.set)).size === sets.length ? sets : []
  }
  const top = seen.findIndex(({ line }) => named(line.words).length)
  if (top < 0) return null
  const rows = seen.slice(top + 1).filter((s) => s.found.length > 1)
  // Two lists beside each other would have a label in front of every dot.
  if (!rows.length || rows.filter((s) => s.found.slice(1).every((f) => !f.before.length)).length < rows.length * 0.8) return null

  const column = (is: Kind): Column => ({ is, text: '', x: 0, end: 0 })
  const { line } = seen[top]!
  const head: Head = { columns: [column('label'), column('name'), column('set')], x: 0, end: 0, size: line.size, ours: false }
  const card: Card = { page: line.page, column: 0, y: line.y, head, header: seen.slice(0, top).map((s) => s.line), rows: [], body: [], facts: null, part: 0 }
  let sets = named(line.words)
  for (const { line: { words }, found } of seen.slice(top + 1)) {
    const next = named(words)
    if (next.length) sets = next
    else if (!found.length) {
      if (looksLikeRow(words)) miss(words)
    } else {
      const [label, ...name] = cellsOf(found[0]!.before)
      const used = new Set<string>()
      for (const [i, dot] of found.entries()) {
        const under = sets.findLast((s) => s.x <= dot.side[0]!.x + 12)
        if (i && dot.before.length) miss(dot.before)
        if (!label || !under || used.has(under.facts.set)) miss([...dot.side, ...dot.depth])
        else card.rows.push({ cells: { label: say(label), name: name.map(say).join(' ') }, side: say(dot.side), depth: say(dot.depth), facts: under.facts, hold: null })
        if (under) used.add(under.facts.set)
      }
      const { after } = found.at(-1)!
      if (hasDotWord(after)) miss(after)
    }
  }
  return card
}

interface Notes { unread: UnreadRow[]; plus: boolean; middles: boolean; timings: Map<string, Counted> }

function lookAt(lines: Line[]): Seen[] {
  const seen = lines.map(look)
  // Other people write plain headings too. Only our cards have a label twice as big above them.
  for (const h of seen.flatMap((s) => s.heads)) h.ours &&= lines.some((l) => l.words.some((w) => w.size > h.size * BIG))
  return seen
}

function look(line: Line): Seen {
  // Cards side by side can be a row out of step, so one card's headings may share a line with another's dots.
  const heads = findHeads(line.words)
  let words = line.words.filter((w) => !heads.some((h) => w.x >= h.x && w.end <= h.end))
  let found = findDots(words)
  for (const apart of [unglue, unstick]) {
    const next = apart(words)
    if (next.length === words.length) continue
    const again = findDots(next)
    if (again.length > found.length || (apart === unglue && hasDotWord(next))) [found, words] = [again, next]
  }
  return { line, words, found, heads }
}

/**
 * True when a line's cells stand where the cells of the table before it did. A spreadsheet printed over several pages
 * has its headings on the first one only.
 */
function carriesOn(words: Word[], table: Card): boolean {
  const { head } = table
  if (!head || head.ours || isTiming(head)) return false
  const places = (cell: Word[]): number[] => [cell[0]!.x, cell.at(-1)!.end, (cell[0]!.x + cell.at(-1)!.end) / 2]
  const like = table.body.slice(-8).flatMap(cellsOf).map(places)
  const cells = cellsOf(words).map(places)
  return cells.length > 2 && cells.filter((c) => like.some((l) => c.some((at, i) => Math.abs(at - l[i]!) < 3))).length >= cells.length * 0.75
}

/** `last` is the table the page before ended with. */
function cardsOnPage(lines: Line[], notes: Notes, last: Card | null): Card[] {
  const { unread } = notes
  const page = lines[0]!.page
  const where = `page ${page}`
  const miss = (words: Word[]): void => void unread.push({ where, text: say(words).slice(0, 120), why: 'is not laid out like the rows around it' })
  const seen = lookAt(lines)
  const wide = acrossPage(seen, miss)
  if (wide) return [wide]
  const edges = columnEdges(seen)
  // Each half of every dot can be on a line of its own, under a line that names the set.
  if (!edges.length && seen.some(({ line }, i) => readSetLine(spaced(line.words)) && seen.slice(i + 1, i + 3).some((s) => looksLikeRow(s.line.words)))) edges.push(-Infinity)
  if (!edges.length && last && seen.some(({ line }) => carriesOn(line.words, last))) edges.push(-Infinity)
  if (!edges.length) {
    readChartHeads(lines, notes.timings)
    for (const { line } of seen) if (looksLikeRow(line.words)) miss(line.words)
    return []
  }
  const cards: Card[] = []

  edges.forEach((edge, c) => {
    const until = edges[c + 1] ?? Infinity
    const ours = seen.some((s) => s.heads.some((h) => h.ours && h.x >= edge && h.x < until))
    let card: Card | null = null
    let pending: Line[] = []
    let facts: SetFacts | null = null
    /** Lines that each hold a part of a row: a long cell that wrapped, or a dot written over two lines. */
    let broken: Line[] = []

    const giveUp = (): void => {
      for (const b of broken) {
        const row = card?.head ? byColumn([b.words], card.head) : null
        // Kept with its performer when the set can be read, so the report can name both.
        if (row && row.cells.set && isSetName(row.cells.set) && (row.side || row.depth)) card!.rows.push(row)
        else miss(b.words)
      }
      broken = []
    }
    const open = (head: Head | null, y: number): Card => {
      giveUp()
      card = { page, column: c, y, head, header: pending, rows: [], body: [], facts, part: 0 }
      pending = []
      cards.push(card)
      return card
    }

    for (const { line, words, heads } of seen) {
      const head = heads.find((h) => h.x >= edge && h.x < until)
      if (head) {
        open(head, line.y)
        continue
      }
      const here = words.filter((w) => w.x >= edge && w.x < until)
      if (!here.length) continue
      here[0] = { ...here[0]!, gap: true }
      const goesOn = !card && last && edges.length === 1 && carriesOn(here, last) && (listsPeople(last.head!) || !identifies(pending))
      const now = goesOn ? open(last!.head, line.y) : (card as Card | null)
      const text = say(here)
      const mine: Line = { ...line, words: here }
      const part = text.match(/\bcard (\d+) of \d+$/i)
      if (part && now) {
        now.part = Number(part[1])
        continue
      }
      if (now?.head && isTiming(now.head) && !looksLikeRow(here)) {
        // Notes on a set go on below it, further in.
        if (here[0]!.x < now.head.columns[1]!.x) readTiming(here, now.head, notes.timings)
        continue
      }
      if (now?.head && here.length > 2) now.body.push(here)

      // On our own cards only a row starts under "Set". Notes and halfway points stand further in, and read like dots.
      if (ours && (!now?.head || here[0]!.x > now.head.columns[1]!.x - 1)) {
        pending.push(mine)
        continue
      }
      const dot = wholeDot(here, now?.head ?? null)
      if (dot) {
        const before = say(dot.before)
        // Where people are on the way, and notes about it. The set itself has a line of its own.
        if (/^\W*(counts?|cts?)\b\.?\s*\d/i.test(before) && !(facts && facts.counts === null)) continue
        if (/^\W*(mid(-| )?(sets?|points?|way)?|half( ?way)?|½|1 ?\/ ?2)\W*$/i.test(before)) {
          notes.middles = true
          continue
        }
        const row = rowOf(dot, now?.head ?? null, facts)
        if (row) {
          const isNew = !now || (pending.length > 0 && !now.head?.ours && identifies(pending))
          const to = isNew ? open(null, line.y) : now
          giveUp()
          to.rows.push(row)
          pending = []
          continue
        }
        if (dot.before.length && !ours) {
          miss(here)
          continue
        }
      }
      if (ours) {
        if (looksLikeRow(here) && cellsOf(here).length > 3) miss(here)
        else pending.push(mine)
        continue
      }
      if (FOOTER.test(text)) continue

      const said = now?.head && has(now.head, 'set') ? null : readSetLine(spaced(here))
      if (said) {
        giveUp()
        facts = said
        // The first half of the dot can follow on the same line.
        const same = JSON.stringify(said)
        const most = here.findIndex((_, i) => JSON.stringify(readSetLine(spaced(here.slice(0, i + 1)))) === same) + 1
        if (hasDotWord(here.slice(most))) broken = [{ ...line, words: here.slice(most) }]
        pending.push({ ...line, words: here.slice(0, most) })
        continue
      }
      // A long cell can wrap onto a second or third line, and some sheets give each half of the dot its own.
      // Join lines until they make a whole row.
      const inTable = now?.head && !identifies([mine]) && (hasDotWord(here) || isSetName(here[0]!.text) || here.every((w) => PIECE.test(w.text)))
      const inBlock = !now?.head && facts && !identifies([mine]) && (hasDotWord(here) || broken.length > 0)
      if ((inTable || inBlock) && strangers(here) < 3) {
        const near = broken.at(-1)
        if (near && line.y - near.y > line.size * 2.2) giveUp()
        broken.push(mine)
        const joined = inTable ? byColumn(broken.map((b) => b.words), now!.head!) : byLine(broken.map((b) => b.words), facts!)
        if (joined && (joined.cells.set || joined.facts) && isSide(joined.side) && isDepth(joined.depth)) {
          const isNew = !now || (!now.head && identifies(pending))
          broken = []
          const to = isNew ? open(null, line.y) : now
          to.rows.push(joined)
          if (isNew || !now.head) pending = []
        } else if (broken.length >= 4) giveUp()
        continue
      }
      if (looksLikeRow(here)) miss(here)
      else pending.push(mine)
    }
    giveUp()
  })
  return cards
}

/** What a dot's line says besides the dot, or null when it does not say which set or performer it is for. */
function rowOf(dot: Found, head: Head | null, facts: SetFacts | null): Row | null {
  const row: Row = { cells: {}, side: say(dot.side), depth: say(dot.depth), facts: null, hold: holdIn(say(dot.after)) }
  const lead = spaced(dot.before)
  // "2A - 8 counts, hold 4 - Side 1: ..."
  const said = readSetLine(lead) ?? (!head && dot.before[0] && isSetName(dot.before[0].text) && /\b(counts?|cts?|hold)\b/i.test(lead) ? readSetLine(`Set ${lead}`) : null)
  if (head) {
    const columns = head.columns.filter((c) => c.is !== 'side' && c.is !== 'depth' && c.is !== 'piece')
    const depthAt = head.columns.find((c) => c.is === 'depth')?.x ?? Infinity
    const [first, last] = [columns.filter((c) => c.x < depthAt), columns.filter((c) => c.x > depthAt)]
    if (first.length) row.cells = byKind(first, shareOut(dot.before, first))
    if (last.length && dot.after.length) {
      const after = byKind(last, shareOut(dot.after, last))
      if (after.hold) row.hold = readCounts(after.hold).counts
      for (const key of ['set', 'counts', 'measure', 'label', 'symbol', 'name', 'id'] as const) row.cells[key] ??= after[key]
    }
    // An empty hold column is an answer too: nobody holds. Our cards leave the column out when no set has one.
    if (row.hold === null && (has(head, 'hold') || head.ours)) row.hold = readCounts(row.cells.hold ?? '').counts ?? 0
    if (has(head, 'set')) {
      const { set } = row.cells
      // In text without gaps a note can end up under any heading.
      return set && (isSetName(set) || cellsOf(dot.before).length > 1 || dot.before.length === 1) ? row : null
    }
  } else if (said && (said.counts !== null || dot.before.length < 3)) row.facts = said
  // "Set 2  8": the word is no use, the numbers after it are.
  else row.cells = guessLeading(said ? dot.before.slice(1) : dot.before, !!facts)
  row.facts ??= row.cells.set ? null : facts
  return row.cells.set || row.facts || row.cells.label || head ? row : null
}

/** Reads broken-up lines by where each word stands under the headings. */
function byColumn(lines: Word[][], head: Head): Row | null {
  const starts = head.columns.slice().sort((a, b) => a.x - b.x)
  const text = new Map<Kind, string[]>()
  for (const words of lines)
    for (const w of words) {
      const middle = (w.x + w.end) / 2
      const column = starts.findLast((c) => c.x <= middle + 2) ?? starts[0]!
      text.set(column.is, [...(text.get(column.is) ?? []), w.text])
    }
  const get = (is: Kind): string => (text.get(is) ?? []).join(' ')
  const cells: Cells = {}
  for (const c of starts) if (c.is !== 'side' && c.is !== 'depth') cells[c.is] = get(c.is)
  // A dot that starts too far left spills into the counts, and what is left of it can still look like a whole one.
  const strict = starts.filter((c) => !['side', 'depth', 'name', 'other', 'measure', 'title'].includes(c.is))
  if (strict.some((c) => text.get(c.is)?.some((w) => DOT_WORD.test(w) || /\d\.\d/.test(w)))) return null
  return { cells, side: get('side'), depth: get('depth'), facts: null, hold: has(head, 'hold') ? (readCounts(cells.hold ?? '').counts ?? 0) : null }
}

/** Reads a dot written over several lines under a line that names the set. */
function byLine(lines: Word[][], facts: SetFacts): Row | null {
  const words = lines.flatMap((line) => {
    const key = line.findIndex((_, i) => i < 5 && DOT_KEY.test(say(line.slice(0, i + 1))))
    return line.slice(key + 1).map((w, i) => ({ ...w, gap: i === 0 || w.gap }))
  })
  const dot = wholeDot(words, null)
  return dot && !dot.before.length && !hasDotWord(dot.after) ? { cells: {}, side: say(dot.side), depth: say(dot.depth), facts, hold: null } : null
}

/** A table of everyone, not one performer's card. */
const listsPeople = (head: Head): boolean => has(head, 'label') || has(head, 'symbol')

const nameless = (card: Card): boolean => {
  const id = readIdentity(card.header, card.head)
  return !id.label && !id.name && !id.id && !card.facts
}

/**
 * Puts a page's cards in the order they were dealt: across then down, or down then across. It only matters when a
 * long show runs onto a second card with no name on it, and then the right order is the one in which every
 * nameless card carries on from the card before.
 */
function deal(cards: Card[]): Card[] {
  const down = cards
  const bands = [...new Set(cards.map((c) => c.y))].sort((a, b) => a - b).reduce<number[]>((all, y) => (all.length && y - all.at(-1)! < 40 ? all : [...all, y]), [])
  const band = (c: Card): number => bands.findLastIndex((y) => c.y >= y)
  const across = cards.slice().sort((a, b) => band(a) - band(b) || a.column - b.column)
  const breaks = (list: Card[]): number =>
    list.filter((c, i) => {
      const last = list[i - 1]?.rows.at(-1)?.cells.set
      return i > 0 && nameless(c) && compareSets(last ?? '', c.rows[0]?.cells.set ?? '') >= 0
    }).length
  return breaks(down) < breaks(across) ? down : across
}

/** 2 before 2A before 10. */
export function compareSets(a: string, b: string): number {
  const [pa, pb] = [a, b].map((s) => tidySet(s).match(/^(\d*)(.*)$/)!)
  return Number(pa![1]) - Number(pb![1]) || pa![2]!.length - pb![2]!.length || (pa![2]! < pb![2]! ? -1 : pa![2]! > pb![2]! ? 1 : 0)
}

// ───────────────────────── Pages with counts and no dots

/** One line of a count sheet. */
function readTiming(words: Word[], head: Head, timings: Map<string, Counted>): void {
  const cells = byKind(head.columns, shareOut(words, head.columns))
  const counts = readCounts(cells.counts ?? '')
  // Our own count sheet leaves the column out when nobody holds.
  const knows = has(head, 'hold') || head.columns.some((c) => c.text === 'From the top')
  const hold = cells.hold ? readCounts(cells.hold).counts : (counts.hold ?? (knows ? 0 : null))
  if (cells.set && isSetName(cells.set) && (counts.counts !== null || hold !== null)) timings.set(tidySet(cells.set), { counts: counts.counts, ...(hold !== null && { hold }) })
}

/** Drill charts print "16 counts, hold 8" beside the name of the set, which is much bigger. */
function readChartHeads(lines: Line[], timings: Map<string, Counted>): void {
  const cells = lines.flatMap((l) => cellsOf(l.words).map((words) => ({ words, y: l.y, x: words[0]!.x, size: words[0]!.size })))
  for (const c of cells) {
    const m = say(c.words).match(/^(?:(\d{1,3}) counts|Opening set|Start)(?:, hold (\d{1,3}))?(?:\s+bars .*)?$/)
    if (!m) continue
    const names = cells.filter((n) => n.size > c.size * 1.4 && n.x < c.x && n.y >= c.y - 2 && n.y < c.y + n.size)
    const name = names.sort((a, b) => b.x - a.x)[0]
    if (name) timings.set(tidySet(say(name.words)), { counts: m[1] ? Number(m[1]) : null, hold: Number(m[2] ?? 0) })
  }
}

// ───────────────────────── The whole document

const MOST_ITEMS = 2_000_000

/** `grid` is the sheet as rows of cells, when its dots turned out to be cut into columns that need sorting out first. `people` is empty then. */
export interface SheetReading extends ParsedShow { grid?: string[][] }

export function readSheets(items: TextItem[]): SheetReading {
  const notes: Notes = { unread: [], plus: false, middles: false, timings: new Map() }
  const pages = new Map<number, TextItem[]>()
  for (const item of items.slice(0, MOST_ITEMS)) {
    const list = pages.get(item.page)
    if (list) list.push(item)
    else pages.set(item.page, [item])
  }
  let last: Card | null = null
  const cards = [...pages].sort((a, b) => a[0] - b[0]).flatMap(([, list]) => {
    const lines = toLines(list)
    const found: Card[] = lines.length ? cardsOnPage(lines, notes, last) : []
    // With cards side by side there is no telling which one goes on.
    last = found.every((c) => c.column === 0) ? (found.at(-1) ?? null) : null
    return deal(found)
  })
  const known = cards.filter((c) => !c.head || !isTiming(c.head)).map((card) => ({ card, who: readIdentity(card.header, card.head) }))
  const table = asGrid(known, notes.unread)
  if (table) return table

  const titles = new Map<string, number>()
  const people: ParsedPerson[] = []
  const listed = new Map<string, ParsedPerson>()
  const counter = setCounter()
  let above: SetFacts | null = null

  for (const { card, who } of inOrder(known)) {
    if (who.title) titles.set(who.title, (titles.get(who.title) ?? 0) + 1)
    const where = `page ${card.page}`
    if (card.facts) above = card.facts
    const own: ParsedDot[] = []
    let last: ParsedPerson | null = null
    const nameOf = ({ cells: { label = '', symbol = '', name = '' } }: Row): string => [symbol, label, name].join(' ').trim()
    if (!above) counter.list(card.rows.filter((r) => !r.cells.set && !r.facts).map(nameOf))
    for (const row of card.rows) {
      const { cells } = row
      if (row.facts) above = row.facts
      const set = cells.set ?? above?.set ?? counter.row(nameOf(row), card.page)
      const said = readCounts(cells.counts ?? '')
      const facts = cells.set ? null : (row.facts ?? above)
      if (said.plus || facts?.plus) notes.plus = true
      const hold = row.hold ?? said.hold ?? facts?.hold
      const dot: ParsedDot = {
        set: tidySet(set), counts: said.counts ?? facts?.counts ?? null, measure: (cells.measure || facts?.measure || '').slice(0, 24), side: row.side, depth: row.depth, where, ...(hold !== undefined && { hold }),
      }
      const { label = '', symbol = '', name = '', id = '', section = '' } = cells
      const byRow = card.head ? has(card.head, 'label') || has(card.head, 'symbol') || (has(card.head, 'name') && !who.label) : !!label
      if (!byRow) {
        own.push(dot)
        continue
      }
      const full = tidyLabel(/^\d/.test(label) ? symbol + label : label || symbol)
      if (full || name || id) {
        const key = `${full}|${id || name}`
        last = listed.get(key) ?? { label: full, name: tidyName(name), id, section, dots: [], where }
        if (!listed.has(key)) {
          listed.set(key, last)
          people.push(last)
        }
      }
      if (last) last.dots.push(dot)
      else notes.unread.push({ where, text: `${row.side} | ${row.depth}`, why: 'does not say which performer it is for' })
    }
    if (own.length) addCard(people, { label: who.label, name: who.name, id: who.id, section: who.section, dots: own, where, ...(who.vacant && { vacant: true }) })
    // One of ours can be nothing but blank rows to write in.
    else if (!card.rows.length && !card.head?.ours && (who.label || who.name)) notes.unread.push({ where, text: who.label || who.name, why: 'has a card with no dots on it that could be read' })
  }

  // Charts and count sheets in the same PDF know the holds, even when the coordinate sheets leave them out.
  for (const dot of people.flatMap((p) => p.dots)) {
    const timing = notes.timings.get(dot.set)
    dot.counts ??= timing?.counts ?? null
    if (dot.hold === undefined && timing?.hold !== undefined) dot.hold = timing.hold
  }
  const title = [...titles].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''
  const remarks: ParsedShow['remarks'] = []
  if (counter.used()) remarks.push(COUNTED)
  if (notes.plus) remarks.push(PLUS)
  if (notes.middles) remarks.push({ level: 'note', text: 'Halfway points were left out. Everyone walks straight between sets.' })
  return { title, people, unread: notes.unread, remarks }
}

export const PLUS: ParsedShow['remarks'][number] = { level: 'check', text: 'Counts like “16+8” were read as 16 counts to move and 8 to hold.' }

const COUNTED: ParsedShow['remarks'][number] = { level: 'check', text: 'The pages do not say which set they are for. A new set was started each time the list of performers began again.' }

/** Numbers the sets of lists that never say which set they are for: when somebody comes up again, that is the next set. */
function setCounter(): { list: (names: string[]) => void; row: (name: string, page: number) => string; used: () => boolean } {
  let [set, used, met] = [1, false, new Set<string>()]
  const next = (): void => void ([set, met] = [set + 1, new Set()])
  return {
    // Somebody new can be at the top of the next list, so the whole list is looked at before its first row.
    list: (names) => void (names.some((n) => n && met.has(n)) && next()),
    row: (name, page) => {
      used = true
      if (!name) return String(page)
      if (met.has(name)) next()
      met.add(name)
      return String(set)
    },
    used: () => used,
  }
}

/** Cards cut from a stack come back in the order of the pages. Numbered ones are put back in their own order. */
function inOrder<T extends { card: Card; who: Identity }>(list: T[]): T[] {
  const out = list.slice()
  const places = new Map<string, number[]>()
  list.forEach(({ card, who }, i) => {
    if (!card.part) return
    const key = JSON.stringify([who.label, who.name, who.section])
    places.set(key, [...(places.get(key) ?? []), i])
  })
  for (const at of places.values()) at.map((i) => list[i]!).sort((a, b) => a.card.part - b.card.part).forEach((c, k) => (out[at[k]!] = c))
  return out
}

/** Long shows run onto a second card. The same person with later sets is one person; with the same sets, two. */
function addCard(people: ParsedPerson[], next: ParsedPerson): void {
  const before = !next.label && !next.name && !next.id ? people.at(-1) : people.findLast((p) => p.label === next.label && p.id === next.id && p.name === next.name && p.section === next.section)
  if (before) {
    const known = new Map(before.dots.map((d) => [d.set, d]))
    const repeats = next.dots.filter((d) => known.has(d.set))
    if (!repeats.length) {
      before.dots.push(...next.dots)
      return
    }
    // The same card printed twice adds nothing; a card that repeats its last row on the next page is still one person.
    if (repeats.every((d) => known.get(d.set)!.side === d.side && known.get(d.set)!.depth === d.depth)) {
      before.dots.push(...next.dots.filter((d) => !known.has(d.set)))
      return
    }
  }
  people.push(next)
}

/**
 * Some sheets give every part of a dot a column of its own: side, yard line, steps, in or out. Those are a table more
 * than a sheet, so they go the way of a spreadsheet, where the columns can be checked and corrected.
 */
function asGrid(list: { card: Card; who: Identity }[], unread: UnreadRow[]): SheetReading | null {
  const isRow = (words: Word[]): boolean => !FOOTER.test(say(words)) && !say(words).match(KEYS)
  const headed = list.flatMap(({ card, who }) => (card.head && !card.head.ours ? [{ card, who, head: card.head, body: card.body.filter(isRow) }] : []))
  const lines = headed.reduce((n, { body }) => n + body.length, 0)
  const read = list.reduce((n, { card }) => n + card.rows.filter((r) => isSide(r.side) && isDepth(r.depth)).length, 0)
  const parted = headed.some(({ head }) => head.columns.filter((c) => c.is === 'piece').length > 1)
  // Long cells that wrap also give more lines than rows, so without such columns nearly everything has to be unread.
  if (!lines || read >= lines * (parted ? 0.9 : 0.2)) return null
  const titles = (head: Head): string => head.columns.map((c) => c.text).join('|')
  const counter = setCounter()
  let above: SetFacts | null = null
  const votes = new Map<string, number>()
  for (const { head, body } of headed) votes.set(titles(head), (votes.get(titles(head)) ?? 0) + body.length)
  const usual = [...votes].sort((a, b) => b[1] - a[1])[0]![0]
  const same = headed.filter(({ head }) => titles(head) === usual)
  const { columns } = same[0]!.head
  const labelled = columns.some((c) => c.is === 'label' || c.is === 'symbol')
  const named = columns.some((c) => c.is === 'set')
  const grid = [
    [...(labelled ? [] : ['Label', 'Name']), ...(named ? [] : ['Set', 'Counts', 'Hold']), ...columns.map((c) => c.text)],
    ...same.flatMap(({ card, who, head, body }) => {
      const rows = body.map((words) => shareOut(words, head.columns))
      const nameOf = (row: string[]): string => row.filter((_, i) => ['label', 'symbol', 'name'].includes(head.columns[i]!.is)).join(' ').trim()
      above = card.facts ?? above
      if (!named && !above) counter.list(rows.map(nameOf))
      return rows.map((row) => [
        ...(labelled ? [] : [who.label, who.name]),
        ...(named ? [] : [above?.set ?? counter.row(nameOf(row), card.page), String(above?.counts ?? ''), String(above?.hold ?? '')]),
        ...row,
      ])
    }),
  ]
  const covered = new Set(same.map(({ card }) => `page ${card.page}`))
  const others = headed.filter((h) => !same.includes(h)).flatMap(({ card, body }) => body.map((words) => ({ where: `page ${card.page}`, text: say(words).slice(0, 120), why: 'is under other headings than the rest' })))
  return { title: '', people: [], unread: [...others, ...unread.filter((u) => !covered.has(u.where))], remarks: counter.used() ? [COUNTED] : [], grid }
}
