/**
 * Turns the loose words of a printed coordinate sheet back into performers and their rows.
 *
 * A PDF only knows where each piece of text sits on the page. Vendors arrange the same facts differently, and people
 * rename the headings, so a row is recognised by what it says: a side-to-side dot next to a front-to-back dot.
 * Headings and positions then tell which number is the set, the measure or the counts, and where one performer's card
 * ends and the next begins. Works on one to any number of cards per page.
 */
import { isDepth, isLabel, isSetName, isSide, tidyLabel, tidyName, tidySet, type ParsedDot, type ParsedPerson, type ParsedShow, type UnreadRow } from './parsed'

/** One piece of text. x to the right and y down, in points, from the top left of the page as people read it. */
export interface TextItem { str: string; x: number; y: number; width: number; page: number; size?: number }

// ───────────────────────── From PDF space to reading order

type Matrix = readonly number[]
const times = (m: Matrix, n: Matrix): number[] => [
  m[0]! * n[0]! + m[2]! * n[1]!, m[1]! * n[0]! + m[3]! * n[1]!,
  m[0]! * n[2]! + m[2]! * n[3]!, m[1]! * n[2]! + m[3]! * n[3]!,
  m[0]! * n[4]! + m[2]! * n[5]! + m[4]!, m[1]! * n[4]! + m[3]! * n[5]! + m[5]!,
]

/**
 * Places raw PDF text on an upright page. Landscape sheets are often stored sideways, either by turning the page or by
 * turning every word on it, so whichever way most of the text runs is taken as "across".
 */
export function placeText(raw: { str: string; transform: Matrix; width: number }[], view: Matrix, page: number): TextItem[] {
  const placed = raw.filter((r) => r.str.trim()).map((r) => {
    const m = times(view, r.transform)
    const quarters = (Math.atan2(m[1]!, m[0]!) * 2) / Math.PI
    const whole = Math.round(quarters)
    // Text on a slant is a watermark, never part of the table.
    return { str: r.str, width: r.width, x: m[4]!, y: m[5]!, size: Math.hypot(m[2]!, m[3]!), turn: Math.abs(quarters - whole) < 0.05 ? whole & 3 : -1 }
  })
  const votes = [0, 0, 0, 0]
  for (const p of placed) if (p.turn >= 0) votes[p.turn]! += p.str.length
  const turn = votes.indexOf(Math.max(...votes))
  const cos = [1, 0, -1, 0][turn]!
  const sin = [0, 1, 0, -1][turn]!
  return placed
    .filter((p) => p.turn === turn)
    .map(({ str, width, x, y, size }) => ({ str, width, size, page, x: x * cos + y * sin, y: y * cos - x * sin }))
}

// ───────────────────────── Lines and words

/** `gap` marks a word that starts a new column. */
interface Word { text: string; x: number; end: number; gap: boolean }
interface Line { y: number; size: number; words: Word[]; page: number }

function toLines(items: TextItem[]): Line[] {
  const sorted = items.filter((i) => i.str.trim() && Number.isFinite(i.x) && Number.isFinite(i.y)).sort((a, b) => a.y - b.y || a.x - b.x)
  const rows: { y: number; size: number; items: TextItem[] }[] = []
  for (const item of sorted) {
    const size = item.size ?? 9
    const row = rows.at(-1)
    if (row && item.y - row.y < Math.max(1.5, Math.min(size, row.size) * 0.45)) row.items.push(item)
    else rows.push({ y: item.y, size, items: [item] })
  }
  return rows.map(({ y, size, items: list }) => {
    const words: Word[] = []
    let end = -Infinity
    for (const item of list.sort((a, b) => a.x - b.x)) {
      const per = item.width / item.str.length
      const here = item.size ?? size
      for (const m of item.str.matchAll(/\S+/g)) {
        const x = item.x + m.index * per
        const right = x + m[0].length * per
        const last = words.at(-1)
        // Some programs place every letter, or every few, on its own. A piece that starts well before the last one ended
        // is a long name printed over the next heading, not more of the same word.
        const over = m.index === 0 && x - end < here * -0.3
        if (last && m.index === 0 && !over && x - end < here * 0.12) {
          last.text += m[0]
          last.end = right
        } else {
          // Runs of three or more spaces stand for a column break inside one piece of text.
          const spaces = m.index > 0 ? item.str.slice(0, m.index).match(/\s*$/)![0].length : 0
          words.push({ text: m[0], x, end: right, gap: !last || over || spaces >= 3 || (m.index === 0 && x - end > here * 0.75) })
        }
        end = right
      }
    }
    return { y, size, words, page: list[0]!.page }
  })
}

const cut = (words: Word[], where: (text: string, next: string) => string): Word[] =>
  words.flatMap((w, k) => {
    const parts = where(w.text, say(words.slice(k + 1, k + 4))).split(' ')
    if (parts.length === 1) return [w]
    const per = (w.end - w.x) / w.text.length
    let at = w.x
    return parts.map((text, i) => {
      const word = { text, x: at, end: at + text.length * per, gap: i === 0 && w.gap }
      at = word.end
      return word
    })
  })

/** Puts back spaces lost where columns ran together: "16Side 1", "16S1", "yd lnOn Front Hash". */
const unglue = (words: Word[]): Word[] =>
  cut(words, (text) => text.replace(/(\d)(?=[A-Z][a-z]|S[12]\b|side|left|right|stage|split)/g, '$1 ').replace(/([a-z)])(?=[A-Z\d])/g, '$1 '))

/** "162.75 Inside 40" is 16 counts and 2.75 steps: nobody is ten steps from the nearest yard line, though from a hash they can be. */
const unstick = (words: Word[]): Word[] =>
  cut(words, (text, next) => (/^(steps? )?(inside|outside|in|out) \d/i.test(next) ? text.replace(/^(\d{1,3})(\d(?:\.\d+)?)$/, '$1 $2') : text))

const say = (words: Word[]): string => words.map((w) => w.text).join(' ')

// ───────────────────────── Rows

interface Row { before: Word[]; side: Word[]; depth: Word[] }

const LONGEST_HALF = 14
const STARTS_SIDE = /^\(?(side|sd?[12ab]?|s[lr]|left|right|[lr]|stage|on|at|split.*|between|goal|\d.*|[.¼½¾⅓⅔⅛⅜⅝⅞].*)\W*$/i
/** What can be left on a line of its own when a long cell wraps: "On back" with "hash" underneath. */
const PIECE = /^\W*(on|at|of|from|front|back|home|visitors?|behind|line|ln)\W*$/i
/** Words that belong to a dot. Finding one outside the part that was read means part of the dot was missed. */
const DOT_WORD = /^\W*\d*(side.*|sd?[12]|left|right|stage|in|inside|out|outside|steps?|stps?|split.*|yds?|yards?|hash.*|fh|bh|fsl|bsl)\W*$/i
const hasDotWord = (words: Word[]): boolean => words.some((w) => DOT_WORD.test(w.text))

/** Every side-to-side dot followed by a front-to-back dot on this line, with whatever stands before each. */
function findRows(words: Word[]): Row[] {
  const rows: Row[] = []
  let from = 0
  while (from < words.length) {
    const hit = nextRow(words, from)
    if (!hit) break
    const { row, end } = hit
    // The rest of the same cell, up to the next column.
    const nextGap = words.findIndex((w, i) => i >= end && w.gap)
    const tail = words.slice(end, nextGap < 0 ? undefined : nextGap)
    // Half a dot can look whole: "Side 1: 2 steps outside | 50 yd ln" must never come in as "on the 50".
    // Without anything before it there is no set to put it in either.
    if (row.before.length && !hasDotWord(row.before) && !hasDotWord(tail)) rows.push(row)
    from = end
  }
  return rows
}

function nextRow(words: Word[], from: number): { row: Row; end: number } | null {
  const gapAfter = (i: number): number => {
    const next = words.findIndex((w, k) => k > i && w.gap)
    return next < 0 ? words.length : next
  }
  // A bare number in front of the dot is a set, a measure or the counts. "0 | S1 45" is not "0 steps on the 45".
  const loose = (s: number): boolean => {
    const next = words[s + 1]
    return /^\d+$/.test(words[s]!.text) && !!next && (next.gap || /^\(?(side|sd?[12]|s[lr]|left|right|[lr]|stage|on|at|split|between|goal)/i.test(next.text))
  }
  // Most sheets have clear columns, and reading those costs a fraction of trying every way to cut the line.
  for (let s = from; s < words.length; s = gapAfter(s)) {
    // Never step over part of a dot to get to a clearer one: the card on the left would lose its row.
    if (hasDotWord(words.slice(from, s))) break
    if (!STARTS_SIDE.test(words[s]!.text) || loose(s)) continue
    const e = gapAfter(s)
    const f = gapAfter(e)
    if (e < words.length && f - s <= 2 * LONGEST_HALF && isSide(say(words.slice(s, e))) && isDepth(say(words.slice(e, f)))) return { row: { before: words.slice(from, s), side: words.slice(s, e), depth: words.slice(e, f) }, end: f }
  }
  for (let s = from; s < words.length; s++) {
    if (!STARTS_SIDE.test(words[s]!.text) || loose(s)) continue
    const ends: number[] = []
    for (let e = Math.min(words.length - 1, s + LONGEST_HALF); e > s; e--) if (isSide(say(words.slice(s, e)))) ends.push(e)
    // "S1 50 +2 out FSL" can be cut in two places. A visible gap between columns settles it.
    ends.sort((a, b) => Number(words[b]!.gap) - Number(words[a]!.gap) || b - a)
    for (const e of ends) {
      for (let f = Math.min(words.length, e + LONGEST_HALF); f > e; f--) {
        if (!isDepth(say(words.slice(e, f)))) continue
        return { row: { before: words.slice(from, s), side: words.slice(s, e), depth: words.slice(e, f) }, end: f }
      }
    }
  }
  return null
}

// ───────────────────────── Headings

type Column = 'set' | 'measure' | 'counts' | 'title' | 'label' | 'symbol' | 'name' | 'id' | 'side' | 'depth'
interface Head { columns: { is: Column; x: number; end: number }[]; x: number }

const HEADINGS: [Column, RegExp][] = [
  ['side', /^(side\s?(1|a)?\s?(-|to|\/|–)\s?side(\s?(2|b))?|side\s?1\s?side\s?2|left\s?(-|to|\/|–)\s?right|side to side|horizontal|yard\s?lines?|x)$/i],
  ['depth', /^((front|home)\s?(-|to|\/|–)?\s?(back|visitor|away)|vertical|y)$/i],
  ['set', /^(sets?|page|tab|chart|#)(\s?(#|no\.?|number))?$/i],
  ['measure', /^(meas(ures?)?|m{1,2}s?|bars?)\.?$/i],
  ['counts', /^(counts?|cts?|cnts?)\.?$/i],
  ['title', /^(set\s)?title$/i],
  ['label', /^(label|performer|position|spot)$/i],
  ['symbol', /^symbol$/i],
  ['name', /^name$/i],
  ['id', /^id$/i],
]

/** The heading rows on this line, one per card. */
function findHeads(words: Word[]): Head[] {
  const found: Head['columns'] = []
  for (let i = 0; i < words.length; ) {
    let used = 0
    for (let n = Math.min(5, words.length - i); n > 0 && !used; n--) {
      const text = say(words.slice(i, i + n))
      const hit = HEADINGS.find(([, re]) => re.test(text))
      if (hit) {
        found.push({ is: hit[0], x: words[i]!.x, end: words[i + n - 1]!.end })
        used = n
      }
    }
    // One stray word is tolerated by simply not being a column.
    i += used || 1
  }
  const heads: Head[] = []
  for (const c of found) {
    const now = heads.at(-1)
    if (!now || now.columns.some((k) => k.is === c.is)) heads.push({ columns: [c], x: c.x })
    else now.columns.push(c)
  }
  return heads.filter((h) => h.columns.length >= 3 && h.columns.some((c) => c.is === 'side' || c.is === 'depth' || c.is === 'counts') && h.columns.some((c) => c.is === 'set' || c.is === 'label' || c.is === 'symbol'))
}

/** Shares out the words before the dot among the columns they stand under. */
function sortLeading(words: Word[], head: Head | null): Partial<Record<Column, string>> {
  const out: Partial<Record<Column, string>> = {}
  const columns = head?.columns.filter((c) => c.is !== 'side' && c.is !== 'depth') ?? []
  // Joined pieces ("5 - 8") count as one entry as long as nothing separates them.
  const entries: Word[] = []
  for (const w of words) {
    const last = entries.at(-1)
    if (last && !w.gap && (/[-–]$/.test(last.text) || /^[-–]/.test(w.text))) {
      last.text += w.text
      last.end = w.end
    } else entries.push({ ...w })
  }
  if (!columns.length) {
    const names: Column[] = entries.length > 2 ? ['set', 'measure', 'counts'] : ['set', 'counts']
    entries.slice(0, 3).forEach((e, i) => (out[names[i]!] = e.text))
    return out
  }
  const add = (is: Column, text: string): void => void (out[is] = out[is] ? `${out[is]} ${text}` : text)
  if (entries.length === columns.length) entries.forEach((e, i) => add(columns[i]!.is, e.text))
  else
    for (const e of entries) {
      const away = (c: { x: number; end: number }): number => Math.max(0, c.x - e.end, e.x - c.end) + Math.abs(c.x + c.end - e.x - e.end) / 100
      add(columns.reduce((a, b) => (away(b) < away(a) ? b : a)).is, e.text)
    }
  return out
}

// ───────────────────────── Card headers

const KEYS = /\b(performer|symbol|label|id|name|student|title|show|production|song|movement|section|instrument|drill|dot|spot|position|set)\s*(?:#|no\.?|number|name|id)?\s*:/gi
const FOOTER = /^\W*(printed\b|page\s*\d+|\d+\s+of\s+\d+|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|copyright|©|https?:|www\.)/i

interface Identity { label: string; name: string; id: string; section: string; title: string; set: string }

function readIdentity(lines: Word[][]): Identity {
  const said = new Map<string, string>()
  const loose: string[] = []
  for (const words of lines) {
    const text = words.map((w, i) => (i ? (w.gap ? '   ' : ' ') : '') + w.text).join('')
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
  const title = get('title', 'show', 'production', 'drill', 'song', 'movement') || (loose.find((t) => /[a-z]{3}/i.test(t) && !/^\W*(cont(inued|\.)?|coordinate|dot|drill|performer).{0,20}$/i.test(t) && tidyLabel(t) !== tidyLabel(label) && t !== name) ?? '')
  return { label: tidyLabel(label), name, id: get('id').slice(0, 24), section: get('section', 'instrument').slice(0, 40), title: title.replace(/\W*\bcont(inued|'d|\.)?\W*$/i, '').slice(0, 80), set: get('set') }
}

// ───────────────────────── Cards

interface Card { page: number; column: number; y: number; head: Head | null; header: Word[][]; rows: { before: Partial<Record<Column, string>>; side: string; depth: string }[] }

/** Splits a page into its columns of cards: the left edge of each. */
function columnEdges(lines: { found: Row[]; heads: Head[] }[]): number[] {
  const spots = lines.flatMap((l) => [...l.found.map((r) => ({ left: (r.before[0] ?? r.side[0]!).x, mid: r.side[0]!.x, right: r.depth.at(-1)!.end })), ...l.heads.map((h) => ({ left: h.x, mid: h.columns.find((c) => c.is === 'side')?.x ?? h.x + 60, right: h.columns.at(-1)!.end }))])
  spots.sort((a, b) => a.mid - b.mid)
  const groups: { left: number; right: number; last: number }[] = []
  for (const s of spots) {
    const g = groups.at(-1)
    if (g && s.mid - g.last < 80) {
      g.left = Math.min(g.left, s.left)
      g.right = Math.max(g.right, s.right)
      g.last = s.mid
    } else groups.push({ left: s.left, right: s.right, last: s.mid })
  }
  // Halfway through the gutter, so a header that starts a little left of its table still belongs to it.
  return groups.map((g, i) => (i ? (Math.min(groups[i - 1]!.right, g.left) + g.left) / 2 : -Infinity))
}

function cardsOnPage(lines: Line[], unread: UnreadRow[]): Card[] {
  const seen = lines.map((line) => {
    // Cards side by side can be a row out of step, so one card's headings may share a line with another's dots.
    const heads = findHeads(line.words)
    let words = line.words.filter((w) => !heads.some((h) => w.x >= h.x && w.end <= h.columns.at(-1)!.end))
    let found = findRows(words)
    for (const apart of [unglue, unstick]) {
      const next = apart(words)
      if (next.length === words.length) continue
      const again = findRows(next)
      if (again.length > found.length || apart === unglue) [found, words] = [again, next]
    }
    return { line, words, found, heads }
  })
  const edges = columnEdges(seen)
  if (!edges.length) return []
  const cards: Card[] = []

  edges.forEach((edge, c) => {
    const until = edges[c + 1] ?? Infinity
    const inside = (w: Word): boolean => w.x >= edge && w.x < until
    let card: Card | null = null
    let pending: Word[][] = []
    let broken: { words: Word[]; y: number; size: number }[] = []

    const giveUp = (): void => {
      for (const b of broken) {
        const row = card?.head ? byColumn([b.words], card.head) : null
        // Kept with its performer when the set can be read, so the report can name both.
        if (row && row.before.set && isSetName(row.before.set) && (row.side || row.depth)) card!.rows.push(row)
        else unread.push({ where: `page ${lines[0]!.page}`, text: say(b.words).slice(0, 120), why: 'is not laid out like the rows around it' })
      }
      broken = []
    }
    const open = (head: Head | null, y: number): Card => {
      giveUp()
      card = { page: lines[0]!.page, column: c, y, head, header: pending, rows: [] }
      pending = []
      cards.push(card)
      return card
    }

    for (const { line, words, found, heads } of seen) {
      const head = heads.find((h) => h.x >= edge && h.x < until)
      if (head) {
        open(head, line.y)
        continue
      }
      const here = words.filter(inside)
      if (!here.length) continue
      const row = found.find((r) => inside(r.side[0]!))
      if (row) {
        const isNew = !card || (pending.length > 0 && identifies(pending))
        const now: Card = isNew ? open(null, line.y) : card!
        giveUp()
        const before = row.before.filter(inside)
        now.rows.push({ before: sortLeading(before, now.head), side: say(row.side), depth: say(row.depth) })
        pending = []
        continue
      }
      const text = say(here)
      if (FOOTER.test(text)) continue
      // A long cell can wrap onto a second or third line. Join lines until they make a whole row.
      if (card && (card as Card).head && !identifies([here]) && (hasDotWord(here) || isSetName(here[0]!.text) || here.every((w) => PIECE.test(w.text)))) {
        const now: Card = card
        const near = broken.at(-1)
        if (near && line.y - near.y > line.size * 2.2) giveUp()
        broken.push({ words: here, y: line.y, size: line.size })
        const joined = byColumn(broken.map((b) => b.words), now.head!)
        if (joined && joined.before.set && isSide(joined.side) && isDepth(joined.depth)) {
          now.rows.push(joined)
          broken = []
        } else if (broken.length >= 4) giveUp()
        continue
      }
      pending.push(here)
    }
    giveUp()
  })
  return cards
}

const nameless = (card: Card): boolean => {
  const id = readIdentity(card.header)
  return !id.label && !id.name && !id.id && !id.set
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
      const last = list[i - 1]?.rows.at(-1)?.before.set
      return i > 0 && nameless(c) && compareSets(last ?? '', c.rows[0]?.before.set ?? '') >= 0
    }).length
  return breaks(down) < breaks(across) ? down : across
}

/** 2 before 2A before 10. */
export function compareSets(a: string, b: string): number {
  const [pa, pb] = [a, b].map((s) => tidySet(s).match(/^(\d*)(.*)$/)!)
  return Number(pa![1]) - Number(pb![1]) || pa![2]!.length - pb![2]!.length || (pa![2]! < pb![2]! ? -1 : pa![2]! > pb![2]! ? 1 : 0)
}

const identifies = (lines: Word[][]): boolean => {
  const id = readIdentity(lines)
  return !!(id.label || id.name || id.id || id.set)
}

/** Reads broken-up lines by where each word stands under the headings. */
function byColumn(lines: Word[][], head: Head): Card['rows'][number] | null {
  const starts = head.columns.slice().sort((a, b) => a.x - b.x)
  const text = new Map<Column, string[]>()
  for (const words of lines)
    for (const w of words) {
      const middle = (w.x + w.end) / 2
      const column = starts.findLast((c) => c.x <= middle + 2) ?? starts[0]!
      text.set(column.is, [...(text.get(column.is) ?? []), w.text])
    }
  const get = (is: Column): string => (text.get(is) ?? []).join(' ')
  const before: Partial<Record<Column, string>> = {}
  for (const c of starts) if (c.is !== 'side' && c.is !== 'depth') before[c.is] = get(c.is)
  // A dot that starts too far left spills into the counts, and what is left of it can still look like a whole one.
  if (starts.some((c) => c.is !== 'side' && c.is !== 'depth' && c.is !== 'name' && text.get(c.is)?.some((w) => DOT_WORD.test(w) || /\d\.\d/.test(w)))) return null
  return { before, side: get('side'), depth: get('depth') }
}

// ───────────────────────── The whole document

const countOf = (text: string | undefined): number | null => {
  const m = text?.match(/\d+(?:\.\d+)?/)
  return m ? Math.round(Number(m[0])) : null
}

const MOST_ITEMS = 2_000_000

export function readSheets(items: TextItem[]): ParsedShow {
  const unread: UnreadRow[] = []
  const pages = new Map<number, TextItem[]>()
  for (const item of items.slice(0, MOST_ITEMS)) {
    const list = pages.get(item.page)
    if (list) list.push(item)
    else pages.set(item.page, [item])
  }
  const titles = new Map<string, number>()
  const people: ParsedPerson[] = []
  const bySet = new Map<string, ParsedPerson>()

  for (const [page, list] of [...pages].sort((a, b) => a[0] - b[0])) {
    for (const card of deal(cardsOnPage(toLines(list), unread))) {
      const who = readIdentity(card.header)
      if (who.title) titles.set(who.title, (titles.get(who.title) ?? 0) + 1)
      const where = `page ${page}`

      // A director's sheet lists everybody for one set instead of every set for one person.
      if (card.head && !card.head.columns.some((c) => c.is === 'set')) {
        for (const row of card.rows) {
          const { label = '', symbol = '', name = '', id = '' } = row.before
          const full = tidyLabel(/^\d/.test(label) ? symbol + label : label || symbol)
          const key = `${full}|${id || name}`
          let person = bySet.get(key)
          if (!person) {
            person = { label: full, name: tidyName(name), id, section: '', dots: [], where }
            bySet.set(key, person)
            people.push(person)
          }
          person.dots.push({ set: tidySet(who.set || String(page)), counts: null, measure: '', side: row.side, depth: row.depth, where })
        }
        continue
      }

      const dots = card.rows.map((row): ParsedDot => ({
        set: tidySet(row.before.set ?? ''), counts: countOf(row.before.counts), measure: (row.before.measure ?? '').slice(0, 24), side: row.side, depth: row.depth, where,
      }))
      if (dots.length || who.label || who.name) addCard(people, { label: who.label, name: who.name, id: who.id, section: who.section, dots, where })
    }
  }
  const title = [...titles].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''
  return { title, people: people.filter((p) => p.dots.length), unread }
}

/** Long shows run onto a second card. The same person with later sets is one person; with the same sets, two. */
function addCard(people: ParsedPerson[], next: ParsedPerson): void {
  const before = !next.label && !next.name && !next.id ? people.at(-1) : people.findLast((p) => p.label === next.label && p.id === next.id && p.name === next.name)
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
