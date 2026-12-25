/** Counts, holds and set names, in the many ways people write them. */

/** What a cell in a counts column says. */
export interface Counted {
  counts: number | null
  hold?: number
  /** Two numbers with nothing to say what the second one is: "16+8". */
  plus?: boolean
}

const NOTHING: Counted = { counts: null }
const whole = (n: string): number => Math.round(Number(n))

/** "16", "16 counts", "16+8", "16 (hold 8)", "M16 H8", "17-32". A bare "Hold 8" is eight counts of standing still. */
export function readCounts(text: string): Counted {
  const s = text
    .toLowerCase()
    .replace(/[–—−]/g, '-')
    .replace(/(\d),(\d+)\b/g, '$1.$2')
    .replace(/\b(counts?|cts?|cnts?)\b\.?|[()[\]*:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  let m = s.match(/^(?:\+|(?:move|march|m) ?)?(\d{1,5}(?:\.\d+)?)$/)
  if (m) return { counts: whole(m[1]!) }
  if ((m = s.match(/^(?:hold|halt|h)(?: for)? ?(\d{1,3})$|^(\d{1,3}) ?(?:hold|halt|h)$/))) return { counts: whole(m[1] ?? m[2]!) }
  if ((m = s.match(/^(?:move|march|m)? ?(\d{1,3}) ?(?:[+&,;/]|and|then)? ?(?:(?:hold|halt|h)(?: for)? ?(\d{1,3})|(\d{1,3}) ?(?:hold|halt|h))$/))) return { counts: whole(m[1]!), hold: whole(m[2] ?? m[3]!) }
  if ((m = s.match(/^(\d{1,3}) ?\+ ?(\d{1,3})$/))) return { counts: whole(m[1]!), hold: whole(m[2]!), plus: true }
  // The first and last count of the move, counted from the top of the show or the phrase.
  if ((m = s.match(/^(\d{1,5}) ?(?:-|to) ?(\d{1,5})$/))) {
    const [a, b] = [Number(m[1]), Number(m[2])]
    if (b > a) return { counts: a ? b - a + 1 : b }
  }
  return NOTHING
}

/** A hold written into a note or a column of its own: "Hold 8", "hold for 16 counts", "8 count hold", "H8". */
export function holdIn(text: string): number | null {
  const m = text.match(/\bhold\s*(?:for|of|:|=)?\s*(\d{1,3})\b(?!\s*[:.]\d)|\b(\d{1,3})[\s-]*(?:counts?|cts?)?[\s-]*hold\b|(?:^|[\s,;(+/])h\s?(\d{1,3})\s*\)?\s*$/i)
  return m ? Number(m[1] ?? m[2] ?? m[3]) : null
}

export interface SetFacts { set: string; counts: number | null; hold?: number; measure: string; plus?: boolean }

const SET = /\bset\s*(?:#|no\.?|number|name)?\s*[:#]?\s*((?:[a-z](?=\d))?\d{1,3}(?:[a-z]{1,2}(?![a-z])|[.]\d{1,2}|\s[A-Z](?=\s*(?:$|[,;:(|]|counts?\b|cts?\b)))?)(?![\d.])/i

/** A set with a word for a name needs a colon in front of it. */
const NAMED = /\bset\s*:\s*([a-z][\w'.-]*(?: [\w'.-]+){0,2}?)(?=\s{2,}|\s*$|\s*[,;|(]|\s+(?:counts?|cts?|hold|measures?|bars?)\b)/i

/**
 * What a line about a set says: "Set 2A Counts: 8", "Set #3 - 16 counts, hold 8 - m. 9-12". Null when it names no set or
 * has more to it than that, such as a dot.
 */
export function readSetLine(text: string): SetFacts | null {
  const set = text.match(SET) ?? text.match(NAMED)
  if (!set) return null
  const out: SetFacts = { set: set[1]!, counts: null, measure: '' }
  let rest = text.replace(set[0], ' ')
  const take = (re: RegExp): RegExpMatchArray | null => {
    const m = rest.match(re)
    if (m) rest = rest.replace(m[0], ' ')
    return m
  }
  const measure = take(/\b(?:measures?|meas|mm?|bars?)\b\.?\s*[:=]?\s*(\d{1,4}(?:\s*[-–]\s*\d{1,4})?)/i)
  if (measure) out.measure = measure[1]!.replace(/\s/g, '')
  const hold = take(/\bhold\s*(?:counts?|cts?)?\s*(?:for|:|=)?\s*(\d{1,3})\b(?:\s*(?:counts?|cts?)\b)?/i)
  if (hold) out.hold = Number(hold[1])
  // "Counts: 8" before "8 counts", or the number of the set would be taken for its counts.
  const counts = take(/\b(?:counts?|cts?|cnts?)\b\.?\s*[:=#]?\s*(\d{1,3}(?:\s*\+\s*\d{1,3}|\s*\(?\s*h(?:old)?\s*\d{1,3}\)?)?)(?![\d.])/i) ?? take(/\b(\d{1,3}(?:\s*\+\s*\d{1,3})?)\s*(?:counts?|cts?|cnts?)\b/i)
  if (counts) {
    const c = readCounts(counts[1]!)
    out.counts = c.counts
    if (c.hold !== undefined) out.hold = c.hold
    if (c.plus) out.plus = true
  }
  return out
}
