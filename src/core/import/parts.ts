/**
 * Dots cut into columns. Many bands keep a side, a yard line, steps, and in or out in four cells, and the same again
 * front to back. This says which column is which part, and puts the parts back together as words, so they are read by
 * the same strict rules as a written dot: a dot with a part missing is refused, never placed.
 */
import { isDepth, isSide } from './parsed'

export type Part = 'sideOf' | 'yardLine' | 'xSteps' | 'xWay' | 'ySteps' | 'yWay' | 'mark'
export const SIDE_PARTS: readonly Part[] = ['sideOf', 'xSteps', 'xWay', 'yardLine']
export const DEPTH_PARTS: readonly Part[] = ['ySteps', 'yWay', 'mark']

// ───────────────────────── What a cell looks like

const NUMBER = String.raw`(?:\d+(?:[.,]\d+)?(?:[ -]\d\/\d+)?|\.\d+|\d\/\d+|\d*[¼½¾⅓⅔⅛⅜⅝⅞])`
const STEPS = String.raw`(?:${NUMBER}\s*(?:steps?|stps?|st)?)`
const SIDE = String.raw`(?:(?:side|sd?)?\s*[-:#]?\s*[12ab]|left|right|[lr]|s[lr]|stage\s*(?:left|right)|side\s*(?:one|two))`
const LINE = String.raw`(?:(?:[0-5]?[05])(?:\s*(?:yds?|yards?)?\s*(?:ln|lines?)?)?|goal(?:\s*(?:ln|line))?)`
const cell = (pattern: string): RegExp => new RegExp(`^${pattern}$`, 'i')

const SIDE_CELL = cell(SIDE)
const LINE_CELL = cell(LINE)
const SIDE_LINE_CELL = cell(`(?=.*\\D)(?:${SIDE}\\s*[:,-]?\\s*${LINE}|${LINE}\\s*[,(-]?\\s*${SIDE}\\)?)`)
const STEPS_CELL = cell(`[-−+]?${STEPS}`)
const WAY_CELL = cell(`(?:${STEPS}\\s*)?(?:in|out|inside|outside|ins|outs|insd|otsd|i|o|on)(?:\\s*(?:of|from))?`)
const FRONT_CELL = cell(`(?:${STEPS}\\s*)?(?:in\\s*-?\\s*front(?:\\s*of)?|infront|front(?:\\s*of)?|ifo|fo|f|behind|bhd|bhnd|beh|back|b|on)`)
const MARK_CELL = /^(?:(?:on|in\s*front\s*of|behind|inside|outside)\s*(?:the\s*)?)?(?:(?:front|back|home|visitors?|near|far|[fb])\s*)?(?:hash|side\s*-?line|hsh|[fbhv]h|[fb]sl?)(?:\s*\(?(?:hs|ncaa|nfl|ch|cfl|college)\)?)?$/i
/** Nothing to add: the dot is on the line, or on the 50, where there is no side. */
const EMPTY_CELL = /^[-–—.]?$|^n\/?a$/i

type Look = 'side' | 'oneTwo' | 'line' | 'sideLine' | 'way' | 'front' | 'mark' | 'number' | 'other'

/** What most cells of a column look like. */
function lookOf(cells: string[]): Look {
  const filled = cells.filter((c) => !EMPTY_CELL.test(c)).slice(0, 400)
  if (!filled.length) return 'other'
  const all = (test: RegExp): boolean => filled.filter((c) => test.test(c)).length > filled.length * 0.9
  if (all(MARK_CELL) && filled.some((c) => /[a-z]{2}/i.test(c))) return 'mark'
  if (all(/^[12]$/)) return 'oneTwo'
  if (all(STEPS_CELL)) return all(LINE_CELL) && filled.some((c) => Number(c) >= 10) ? 'line' : 'number'
  if (all(SIDE_CELL)) return 'side'
  if (all(WAY_CELL) && !filled.every((c) => /^on$/i.test(c))) return 'way'
  if (all(FRONT_CELL)) return 'front'
  if (filled.filter((c) => LINE_CELL.test(c) || SIDE_LINE_CELL.test(c)).length > filled.length * 0.9) return filled.some((c) => SIDE_LINE_CELL.test(c)) ? 'sideLine' : 'line'
  // "2.5 outside 45", with the side in a column of its own.
  return filled.filter((c) => /[a-z]/i.test(c) && isSide(`Side 1: ${c}`)).length > filled.length * 0.9 ? 'sideLine' : 'other'
}
const holdsWays = (cells: string[]): boolean => cells.some((c) => /\b(in|out|inside|outside)\b/i.test(c))
const holdsNumbers = (cells: string[]): boolean => cells.some((c) => /\d|[¼½¾⅓⅔⅛⅜⅝⅞]/.test(c))

// ───────────────────────── What a heading says

/** Spreadsheet programs number a heading they have seen before: "Steps.1", "Steps 2". Wide tables put the set in front. */
const bare = (heading: string): string =>
  heading.replace(/[_:.]+/g, ' ').replace(/^(set|page|chart)\s*#?\s*\d+[a-z]?\s*-?\s*/i, '').replace(/(?<!side)\s+\(?\d\)?$/i, '').replace(/\s+/g, ' ').trim()

/** Generous, because a heading is only believed when the cells under it agree. */
function saysPart(heading: string): Part | 'steps' | 'way' | undefined {
  const h = bare(heading).toLowerCase()
  if (!h || /size/.test(h)) return undefined
  const depth = /hash|front|back|behind|depth|vert|side ?line|fsl|\bf ?\/ ?b\b|^y\b|\by$/.test(h)
  const across = /side(?! ?line)|yard|\byd|\byl|\blines?\b|lateral|horiz|\bl ?\/ ?r\b|left|right|in ?\/ ?out|inside|\bs ?\/ ?s\b|^x\b|\bx$/.test(h)
  if (/\b(steps?|stps?|offset|dist(ance)?)\b/.test(h)) return depth ? 'ySteps' : across ? 'xSteps' : 'steps'
  if (/\bin(side)? ?(\/|or|-) ?out|^i ?\/ ?o$/.test(h)) return 'xWay'
  if (/(front|ahead).*(\/|or|-) ?(behind|back|in back)|behind.*(\/|or) ?(in )?front|^f ?\/ ?b$/.test(h)) return 'yWay'
  if (/hash|ref|\bmark\b|landmark|side ?line/.test(h)) return 'mark'
  if (/yard|\byds?\b|^yl$/.test(h)) return 'yardLine'
  if (/^(side|sd|half|stage|side of .*|field side|side ?\(?[1a] ?(\/|or) ?[2b]\)?|s1 ?\/ ?s2|l ?\/ ?r|left ?\/ ?right)$/.test(h)) return 'sideOf'
  return /^(dir(ection)?|way|relation)$/.test(h) ? 'way' : undefined
}

// ───────────────────────── Which column is which

export interface PartColumn { index: number; heading: string; cells: string[] }

/**
 * Finds the parts among columns nobody has claimed yet. `whole` tells which half of the dot is already written out in
 * one column. Gives up on a half whose yard line or mark it cannot find: the person can still choose.
 */
export function findParts(columns: PartColumn[], whole: { side: boolean; depth: boolean }): Map<number, Part> {
  const out = new Map<number, Part>()
  const list = columns.map((c) => ({ ...c, look: lookOf(c.cells), says: saysPart(c.heading) }))
  type Item = (typeof list)[number]
  const free = (c: Item): boolean => !out.has(c.index)
  const give = (part: Part, c: Item | undefined): Item | undefined => {
    if (c) out.set(c.index, part)
    return c
  }
  const wordy = list.some((c) => c.look === 'way' || c.look === 'front' || c.look === 'mark' || c.look === 'sideLine')
  if (!wordy && !list.some((c) => c.says === 'yardLine' && c.look === 'line')) return out

  const first = (test: (c: Item) => boolean): Item | undefined => list.find((c) => free(c) && test(c))
  const near = (to: (Item | undefined)[], test: (c: Item) => boolean): Item | undefined => {
    const at = to.flatMap((t) => (t ? [t.index] : []))
    const far = (c: Item): number => Math.min(...at.map((i) => Math.abs(i - c.index)))
    return at.length ? list.filter((c) => free(c) && test(c)).sort((a, b) => far(a) - far(b))[0] : undefined
  }

  const mark = whole.depth ? undefined : give('mark', first((c) => c.look === 'mark') ?? first((c) => c.says === 'mark' && c.look === 'front'))
  const front = whole.depth ? undefined : give('yWay', first((c) => c.look === 'front' && c.says !== 'mark'))
  let yard = whole.side ? undefined : give('yardLine', first((c) => c.look === 'sideLine') ?? first((c) => c.says === 'yardLine' && c.look !== 'other'))
  // Two columns with the same heading go to the two halves in the order the halves stand in.
  const xFirst = (yard?.index ?? -1) < (mark?.index ?? front?.index ?? Infinity)
  // "In" and "out" are said of hashes too.
  const ways = list.filter((c) => c.look === 'way')
  const forDepth = whole.depth || front ? undefined : (ways.find((c) => c.says === 'yWay') ?? (ways.length > 1 ? ways.at(xFirst ? -1 : 0) : whole.side ? ways[0] : undefined))
  const yWay = front ?? give('yWay', forDepth)
  const xWay = whole.side ? undefined : give('xWay', first((c) => c.look === 'way'))
  yard ??= whole.side ? undefined : give('yardLine', near([xWay], (c) => c.look === 'line' && !c.says))

  // A cell such as "2.5 in" already has its steps.
  const steps = (c: Item): boolean => free(c) && (c.look === 'number' || c.look === 'line' || c.look === 'oneTwo')
  const named = (part: Part): boolean => !!give(part, first((c) => c.says === part && steps(c)))
  const xNeeds = !whole.side && !(xWay && holdsNumbers(xWay.cells)) && !(yard && holdsWays(yard.cells)) && !named('xSteps')
  const yNeeds = !whole.depth && !(yWay && holdsNumbers(yWay.cells)) && !named('ySteps')
  const [xAround, yAround] = [[xWay, yard], [yWay, mark]].map((half) => half.flatMap((c) => (c ? [c.index] : [])))
  const around = [...xAround!, ...yAround!]
  const close = (c: Item): boolean => !c.heading && c.look !== 'oneTwo' && c.index >= Math.min(...around) - 1 && c.index <= Math.max(...around) + 1
  const plain = list.filter((c) => steps(c) && (c.says === 'steps' || close(c)))
  const gap = (half: number[], c: Item): number => Math.min(...half.map((i) => Math.abs(i - c.index)))
  if (xNeeds && yNeeds && plain.length === 2) {
    give(xFirst ? 'xSteps' : 'ySteps', plain[0])
    give(xFirst ? 'ySteps' : 'xSteps', plain[1])
  } else if (plain.length === 1 && (xNeeds || yNeeds)) give(xNeeds && (!yNeeds || gap(xAround!, plain[0]!) <= gap(yAround!, plain[0]!)) ? 'xSteps' : 'ySteps', plain[0])
  // "45" next to a column of sides, or "2.5 outside 45". Only "S1 45" needs no other column for its side.
  if (!whole.side && !yard?.cells.some((c) => SIDE_LINE_CELL.test(c)))
    give('sideOf', first((c) => (c.look === 'side' || c.look === 'oneTwo') && (c.says === 'sideOf' || c.says === 'way')) ?? near([yard, xWay], (c) => c.look === 'side' || (c.look === 'oneTwo' && !c.heading)))
  return out
}

/** Whether a column that nobody uses looks like it belongs to a dot. */
export const looksLikePart = ({ heading, cells }: PartColumn): boolean =>
  !/fac(e|ing)|note|size|instrument|section/i.test(heading) && (['way', 'front', 'mark', 'sideLine'].includes(lookOf(cells)) || (['yardLine', 'xWay', 'yWay', 'mark', 'xSteps', 'ySteps'] as (string | undefined)[]).includes(saysPart(heading)))

/** A column with only marks or only yard lines in it is half a dot when other columns hold the steps. */
export const isBare = (cells: string[]): boolean => {
  const look = lookOf(cells)
  return look === 'mark' || look === 'sideLine' || (look === 'line' && !cells.some(isDepth))
}

// ───────────────────────── Back into words

/** A minus sign means something only its owner knows, so it is spelled out and refused by the reader. */
const stepsOf = (text: string): string => (/^[-−]\s*[\d.]*[1-9]/.test(text) ? `minus ${text.slice(1)} steps` : /\d$|[¼½¾⅓⅔⅛⅜⅝⅞]$/.test(text) ? `${text} steps` : text)
const LETTERS: Record<string, string> = { i: 'inside', o: 'outside', f: 'in front of', front: 'in front of', fo: 'in front of', b: 'behind', back: 'behind' }
const wayOf = (text: string): string => text.replace(/(?:\bin\s*-?\s*)?[a-z]+$/i, (w) => LETTERS[w.toLowerCase().replace(/^in\W*(?=front)/, '')] ?? w)

export function joinSide(get: (part: Part) => string): string {
  const side = get('sideOf')
  const line = get('yardLine')
  return [
    EMPTY_CELL.test(side) || /^(0|50)$/.test(side) ? '' : /^[12ab]$/i.test(side) ? `Side ${side}:` : `${side}:`,
    stepsOf(get('xSteps')),
    EMPTY_CELL.test(get('xWay')) ? '' : wayOf(get('xWay')),
    /^\d{1,2}$/.test(line) && Number(line) % 5 === 0 ? `${line} yd ln` : /^g$/i.test(line) ? 'goal line' : line,
  ].filter((s) => s).join(' ')
}

/** `heading` is the heading of the mark column: under "Hash", a cell that only says "front" means the front hash. */
export function joinDepth(get: (part: Part) => string, heading: string): string {
  const mark = get('mark').replace(/^hh$/i, 'front hash').replace(/^vh$/i, 'back hash')
  return [
    stepsOf(get('ySteps')),
    EMPTY_CELL.test(get('yWay')) ? '' : wayOf(get('yWay')),
    /^(front|back|home|visitors?|f|b)$/i.test(mark) && /^hash/i.test(bare(heading)) && !/side/i.test(heading) ? `${mark} hash` : mark,
  ].filter((s) => s).join(' ')
}
