/**
 * Reads a dot the way people and other programs write it: "Side 1: 2.5 steps outside 45 yd ln",
 * "S1 45 +2.5 out", "3.00 Inside 25 Stage Right", "12.25 Outside Front Hash", "4 bhd FH (HS)".
 *
 * Every term on a printed sheet can be renamed by whoever printed it, so this goes by the meaning of each word
 * rather than by a fixed pattern, and gives up when a word is left over that it cannot place. A row that is listed
 * as unread is a small chore; a dot in the wrong place is a wrecked rehearsal.
 */
import { FIELD_PRESETS, yardLines } from '../field'
import type { FieldSpec, Pt } from '../types'

/** Whose hash marks a sheet names, when it says so: "(HS)", "(NCAA)". */
export type HashKind = 'highSchool' | 'college' | 'nfl' | 'canadian'

export interface AxisReading {
  ok: true
  /** x or y in our steps. */
  value: number
  hash?: HashKind
  /** Said "left" or "right", which only means something once you know who is looking. */
  leftRight?: boolean
  /** Which mark the distance was counted from, and how far: evidence for the kind of field. */
  from?: 'frontLine' | 'frontHash' | 'backHash' | 'backLine'
  distance?: number
}
export interface Unread {
  ok: false
  /** Finishes the sentence "This row was skipped because it ...". */
  why: string
}
export type AxisResult = AxisReading | Unread

const no = (why: string): Unread => ({ ok: false, why })

// ───────────────────────── Tidying the text

const FRACTIONS: Record<string, number> = {
  '¼': 1 / 4, '½': 1 / 2, '¾': 3 / 4, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8,
}
const DENOMINATORS = new Set([2, 3, 4, 8, 16])
const LONGEST = 160

/** Lower case, fractions as decimals, and the usual slips from scanned or badly spaced PDFs put right. */
function tidy(text: string): string {
  return text
    .slice(0, LONGEST)
    .toLowerCase()
    .replace(/(\d*)\s*([¼½¾⅓⅔⅛⅜⅝⅞])/g, (_, whole: string, f: string) => ` ${Number(whole || 0) + FRACTIONS[f]!} `)
    .normalize('NFKC')
    .replace(/[‐-―−]/g, '-')
    // "2 1/2" is one number; "45 1/2" is a yard line and half a step.
    .replace(/(?:\b(\d{1,2})[\s-]+)?(?<![\d.])(\d{1,2})\s*\/\s*(\d{1,2})(?![\d.])/g, (all, whole: string | undefined, n: string, d: string) => {
      if (!DENOMINATORS.has(Number(d)) || Number(n) >= Number(d)) return all
      const part = Number(n) / Number(d)
      return whole === undefined ? ` ${part} ` : Number(whole) < 20 ? ` ${Number(whole) + part} ` : ` ${whole} ${part} `
    })
    .replace(/(\d),(\d{1,3})(?=\s*st)/g, '$1.$2')
    .replace(/(?<![a-z\d])[il](?=\.\d)/g, '1')
    .replace(/(?<![a-z\d])o(?=\.\d)/g, '0')
    .replace(/([a-z])\./g, '$1 ')
    .replace(/\b(yds?|yards?)\s*(?:[il1|]n|lin)\b/g, '$1 line')
    .replace(/(?<![a-z])[il1|]ine\b/g, 'line')
    .replace(/(?<![\d.])0(?=n\b|ut|f\b)/g, 'o')
    .replace(/\b[\doil]*\d[\doil]*\b/g, (n) => n.replace(/o/g, '0').replace(/[il]/g, '1'))
}

type Token = { kind: 'number'; value: number } | { kind: 'word'; word: string }

const tokens = (s: string): Token[] =>
  (s.match(/\d+(?:\.\d+)?|\.\d+|[a-z]+|@\w+|[+\-/&]/g) ?? []).map((t) =>
    /^[\d.]/.test(t) ? { kind: 'number', value: Number(t) } : { kind: 'word', word: t },
  )

const words = (list: string): ReadonlySet<string> => new Set(list.split(' '))

const STEPS = words('step steps stp stps st sts')
const INSIDE = words('inside in ins insd inward')
const OUTSIDE = words('outside out outs outsd otsd outward')
const ON = words('on at')
const YARD = words('yd yds yard yards yardline ydln ydline yl')
const LINE = words('line ln lines lin')
const FILLER = words('the of from a an mark marks and')

// ───────────────────────── Side to side

/** Distance from the middle line of a yard line, or of a floor's reference line, or null when there is no such line. */
function lineAt(field: FieldSpec, printed: number, saidYards: boolean): number | null {
  if (field.kind === 'floor') return printed % 8 === 0 && printed <= field.width / 2 + 1e-6 ? printed : null
  const middle = Math.max(...yardLines(field).map((l) => l.yard))
  if (printed > middle || printed < 0 || (printed % 5 !== 0 && !saidYards)) return null
  return (middle - printed) * 1.6
}

/** "Side 1: 2.5 steps outside 45 yd ln" → x. `side` fills in when the side is printed in its own column. */
export function readSideToSide(text: string, field: FieldSpec, side?: 1 | 2): AxisResult {
  let leftRight = false
  let said: 1 | 2 | undefined
  let twoSides = false
  const take = (s: 1 | 2): string => {
    if (said && said !== s) twoSides = true
    said = s
    return ' '
  }
  const s = tidy(text)
    // Stage right is the performer's right hand facing the audience, so the audience sees it on their left.
    .replace(/\b(?:stage\s*right|sr)\b/g, () => take(1))
    .replace(/\b(?:stage\s*left|sl)\b/g, () => take(2))
    .replace(/\bside\s*[-:#]?\s*([12ab]|one|two|[il|](?![a-z]))(?![a-z\d])/g, (_, n: string) => take(/^[2b]|two/.test(n) ? 2 : 1))
    .replace(/\bsd?\s?([12])(?![\d.])/g, (_, n: string) => take(n === '2' ? 2 : 1))
    .replace(/\b(left|right|[lr])(?:\s*side)?\b/g, (_, w: string) => {
      leftRight = true
      return take(w[0] === 'l' ? 1 : 2)
    })
    .replace(/(\d)[\s-]*step[\s-]*line\b/g, '$1 @floorline')
  if (twoSides) return no('names both sides of the field')

  const nums: { value: number; is?: 'steps' | 'line'; at: number }[] = []
  let dir: 'in' | 'out' | undefined
  let dirAt = -1
  let split = false
  let goal = false
  let centre = false
  const list = tokens(s)
  for (const [i, t] of list.entries()) {
    if (t.kind === 'number') {
      const next = list[i + 1]
      const after = next?.kind === 'word' ? next.word : ''
      nums.push({ value: t.value, at: i, is: STEPS.has(after) ? 'steps' : YARD.has(after) || LINE.has(after) || after === '@floorline' ? 'line' : undefined })
    } else if (INSIDE.has(t.word) || OUTSIDE.has(t.word)) {
      const now = INSIDE.has(t.word) ? 'in' : 'out'
      if (dir && dir !== now) return no('says both inside and outside')
      dir = now
      dirAt = i
    } else if (/^(split|splitting|between|btw|midway|halfway)$/.test(t.word)) split = true
    else if (/^(goal|gl)$/.test(t.word)) goal = true
    else if (/^(center|centre|ctr|middle|midfield)$/.test(t.word)) centre = true
    else if (!STEPS.has(t.word) && !ON.has(t.word) && !YARD.has(t.word) && !LINE.has(t.word) && !FILLER.has(t.word) && !/^(@floorline|to|[+\-/&])$/.test(t.word)) {
      return no(`has a word that is not part of a side-to-side dot (“${t.word}”)`)
    }
  }
  const which = said ?? side
  const place = (fromMiddle: number): AxisResult => {
    if (Math.abs(fromMiddle) > 1e-9 && !which) return no('does not say which side of the field')
    return { ok: true, value: which === 1 ? -fromMiddle || 0 : fromMiddle, ...(leftRight && { leftRight }) }
  }

  if (split) {
    const [a, b] = nums.map((n) => lineAt(field, n.value, false))
    if (nums.length !== 2 || a == null || b == null) return no('does not name two yard lines to split')
    return place((a + b) / 2)
  }

  let line: number | null
  let steps: number | undefined
  if (goal || centre) {
    if (nums.length > 1) return no('has more numbers than a dot needs')
    line = centre ? 0 : field.kind === 'football' ? field.width / 2 : null
    steps = nums[0]?.value
    if (line === null) return no('names a goal line, and an indoor floor has none')
  } else {
    if (!nums.length) return no('has no yard line')
    if (nums.length > 2) return no('has more numbers than a dot needs')
    let [first, second] = nums
    let lineNum = first!
    if (second) {
      // "2.5 out 45" gives the distance first; "45 2.5 out" gives it last.
      const stepsFirst = first!.is === 'steps' || second.is === 'line' ? true : second.is === 'steps' || first!.is === 'line' ? false : dirAt < second.at
      if (!stepsFirst) [first, second] = [second, first]
      const known = [first, second].some((n) => n!.is)
      if (!known && lineAt(field, second!.value, false) === null && lineAt(field, first!.value, false) !== null) [first, second] = [second, first]
      steps = first!.value
      lineNum = second!
    } else if (first!.is === 'steps') return no('has no yard line')
    line = lineAt(field, lineNum.value, lineNum.is === 'line')
    if (line === null) return no(`counts from ${lineNum.value}, which is not a line on this field`)
  }
  if (steps === undefined) return dir ? no(`says ${dir === 'in' ? 'inside' : 'outside'} but not how many steps`) : place(line)
  if (steps < 1e-9) return place(line)
  // Lines are 8 steps apart, so a bigger number is a misprint or two columns run together. Past the last line there is room.
  if (steps > (line >= field.width / 2 - 1e-6 && dir === 'out' ? 60 : 16)) return no(`is ${steps} steps from its yard line, which is past the next one`)
  if (!dir) return no('does not say inside or outside')
  if (dir === 'in' && line === 0) return no('says inside the middle line, which is as far inside as the field goes')
  return place(dir === 'in' ? line - steps : line + steps)
}

// ───────────────────────── Front to back

type Mark = 'frontLine' | 'frontHash' | 'backHash' | 'backLine'

const HASH_WORDS: Record<string, HashKind> = {
  hs: 'highSchool', highschool: 'highSchool', ch: 'college', college: 'college', col: 'college', ncaa: 'college',
  nfl: 'nfl', pro: 'nfl', ph: 'nfl', cfl: 'canadian', canadian: 'canadian',
}

/** Where a mark is painted. A sheet made for another kind of field still means its own hash marks. */
function markAt(field: FieldSpec, mark: Mark, hash?: HashKind): number | null {
  if (mark === 'frontLine') return 0
  if (mark === 'backLine') return field.depth
  if (!field.hashes.length) return null
  const own = field.preset === 'highSchoolExact' ? 'highSchool' : field.preset
  if (hash && own !== hash && own !== 'custom') {
    const other = FIELD_PRESETS[hash]
    return mark === 'frontHash' ? other.hashes[0]!.y : field.depth - (other.depth - other.hashes[1]!.y)
  }
  return (mark === 'frontHash' ? field.hashes[0] : field.hashes.at(-1))!.y
}

/** "12.75 steps In Front Of Front Hash (HS)" → y. */
export function readFrontToBack(text: string, field: FieldSpec): AxisResult {
  const s = tidy(text)
    .replace(/\bhigh\s*school\b/g, 'hs')
    .replace(/\b(hs|ch|ncaa|nfl)(?=[fb]h\b)/g, '$1 ')
    // The direction goes first, so the "front" in "in front of" is not taken for the front hash.
    .replace(/\bin\s*-?\s*front\b(\s*of\b)?|\binfront(of)?\b|\bifo\b|\bfront\s+of\b/g, ' @before ')
    .replace(/\bfrn?t?\b(?=\s*(?:the\s*)?(?:[fb]h|[fb]sl|front|back|home|visitors?)\b)/g, ' @before ')
    .replace(/\bin\s+back\b(\s*of\b)?|\bback\s+of\b|\b(behind|bhd|bhnd|bhind|beh)\b/g, ' @behind ')
    .replace(/\b(between|split|splitting|midway)\s+(the\s+)?hash(es)?\b/g, ' @middle ')
    .replace(/\b(front|fr|frnt|home|near|back|bk|rear|far|away|visitors?|f|b)\s*(side\s*lines?|side\s*ln|sl|side|line|ln|edge|hash(?:es)?|hsh)\b/g, (_, end: string, what: string) => {
      const front = /^(f(?!ar)|home|near)/.test(end)
      return /^h/.test(what) ? (front ? ' @fh ' : ' @bh ') : front ? ' @fsl ' : ' @bsl '
    })
    .replace(/\bhash\s+front\b/g, ' @fh ')
    .replace(/\bhash\s+back\b/g, ' @bh ')
    .replace(/\b(fh|bh)\b/g, ' @$1 ')
    .replace(/\b(fsl|fss|fs|fe)\b/g, ' @fsl ')
    .replace(/\b(bsl|bss|bs|be)\b/g, ' @bsl ')

  let mark: Mark | undefined
  let middle = false
  let hash: HashKind | undefined
  let dir: 'before' | 'behind' | 'in' | 'out' | undefined
  let steps: number | undefined
  let on = false
  for (const t of tokens(s)) {
    if (t.kind === 'number') {
      if (steps !== undefined) return no('has more numbers than a dot needs')
      steps = t.value
      continue
    }
    const w = t.word
    const found = w === '@fh' ? 'frontHash' : w === '@bh' ? 'backHash' : w === '@fsl' ? 'frontLine' : w === '@bsl' ? 'backLine' : undefined
    const way = w === '@before' ? 'before' : w === '@behind' ? 'behind' : INSIDE.has(w) ? 'in' : OUTSIDE.has(w) ? 'out' : undefined
    if (found) {
      if (mark && mark !== found) return no('names two marks to count from')
      mark = found
    } else if (way) {
      if (dir && dir !== way) return no('points two ways at once')
      dir = way
    } else if (w === 'on') on = true
    else if (w === '@middle' || /^(center|centre|middle)$/.test(w)) middle = true
    else if (HASH_WORDS[w]) hash = HASH_WORDS[w]
    // Left over once the mark is known: "FH 4 front", "FH 4 back".
    else if (w === 'front' && !dir) dir = 'before'
    else if (w === 'back' && !dir) dir = 'behind'
    else if (!STEPS.has(w) && !ON.has(w) && !FILLER.has(w) && !LINE.has(w) && !/^(hash|hashes|off|[+\-])$/.test(w)) {
      return no(`has a word that is not part of a front-to-back dot (“${w.replace('@', '')}”)`)
    }
  }
  const done = (value: number): AxisResult => ({ ok: true, value, ...(hash && { hash }), ...(mark && { from: mark, distance: steps ?? 0 }) })
  if (middle && !mark) {
    const at = field.hashes.length ? (field.hashes[0]!.y + field.hashes.at(-1)!.y) / 2 : field.depth / 2
    if (!steps) return done(at)
    if (dir !== 'before' && dir !== 'behind') return no('does not say in front of or behind')
    return done(dir === 'before' ? at - steps : at + steps)
  }
  if (!mark) return no('does not name a hash or side line')
  const at = markAt(field, mark, hash)
  if (at === null) return no('counts from a hash, and an indoor floor has none')
  if (!steps) return steps === undefined && dir ? no('says which way but not how many steps') : done(at)
  if (on && !dir) return no('says on a line and a number of steps as well')
  if (steps > 120) return no('is more than 120 steps from its line')
  // From a side line there is only one way onto the field, so "12 off the front side line" is clear.
  if (!dir && (mark === 'frontLine' || mark === 'backLine')) dir = 'in'
  if (!dir) return no('does not say in front of or behind')
  const front = mark === 'frontLine' || mark === 'frontHash'
  // Inside means toward the middle of the field: behind the front marks, in front of the back ones.
  const behind = dir === 'behind' || (dir === 'in' && front) || (dir === 'out' && !front)
  return done(behind ? at + steps : at - steps)
}

// ───────────────────────── Both at once

export interface DotReading { at: Pt; x: AxisReading; y: AxisReading }

/** A whole dot in one piece of text: "Side 1: 2.5 steps outside the 45, 4 steps behind the front hash". */
export function readDot(text: string, field: FieldSpec): DotReading | Unread {
  const s = text.slice(0, LONGEST).trim()
  let why: Unread | null = null
  const attempt = (a: string, b: string): DotReading | null => {
    const x = readSideToSide(a, field)
    const y = readFrontToBack(b, field)
    if (x.ok && y.ok) return { at: { x: x.value, y: y.value }, x, y }
    why ??= x.ok ? (y as Unread) : x
    return null
  }
  // Clear separators first, then every gap between words.
  for (const pattern of [/\s*[,;|\n\t]\s*|\s+\/\s+/g, /\s+/g]) {
    for (const m of s.matchAll(pattern)) {
      const hit = attempt(s.slice(0, m.index), s.slice(m.index + m[0].length))
      if (hit) return hit
    }
  }
  return why ?? no('does not give both a yard line and a hash or side line')
}
