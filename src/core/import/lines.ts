/** From the loose text of a page to lines of words that know where they stand. */

/** One piece of text. x to the right and y down, in points, from the top left of the page as people read it. */
export interface TextItem { str: string; x: number; y: number; width: number; page: number; size?: number }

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

/** `gap` marks a word that starts a new column. */
export interface Word { text: string; x: number; end: number; gap: boolean; size: number }
export interface Line { y: number; size: number; words: Word[]; page: number }

export function toLines(items: TextItem[]): Line[] {
  const sorted = items.filter((i) => i.str.trim() && Number.isFinite(i.x) && Number.isFinite(i.y)).sort((a, b) => a.y - b.y || a.x - b.x)
  // What shares a baseline stays together. Two cards side by side can be half a row out of step, and going word by word
  // would give part of one card's row to the row above it.
  const level: { y: number; size: number; items: TextItem[] }[] = []
  for (const item of sorted) {
    const size = item.size ?? 9
    const last = level.at(-1)
    if (last && item.y - last.y < 0.6) {
      last.items.push(item)
      last.size = Math.min(last.size, size)
    } else level.push({ y: item.y, size, items: [item] })
  }
  const rows: typeof level = []
  for (const next of level) {
    const row = rows.at(-1)
    if (row && next.y - row.y < Math.max(1.5, Math.min(next.size, row.size) * 0.45)) row.items.push(...next.items)
    else rows.push(next)
  }
  return rows.map(({ y, size, items: list }) => {
    const words: Word[] = []
    let end = -Infinity
    for (const item of list.sort((a, b) => a.x - b.x)) {
      const per = item.width / item.str.length
      const own = item.size ?? size
      for (const m of item.str.matchAll(/\S+/g)) {
        const x = item.x + m.index * per
        const right = x + m[0].length * per
        const last = words.at(-1)
        // Beside small text a space that is narrow for a big title is a wide one.
        const here = Math.min(own, last?.size ?? own)
        // Some programs place every letter, or every few, on its own. A piece that starts well before the last one ended
        // is a long name printed over the next heading, not more of the same word.
        const over = m.index === 0 && x - end < here * -0.3
        if (last && m.index === 0 && !over && x - end < here * 0.12) {
          last.text += m[0]
          last.end = right
        } else {
          // Runs of three or more spaces stand for a column break inside one piece of text.
          const spaces = m.index > 0 ? item.str.slice(0, m.index).match(/\s*$/)![0].length : 0
          words.push({ text: m[0], x, end: right, size: own, gap: !last || over || spaces >= 3 || (m.index === 0 && x - end > here * 0.75) })
        }
        end = right
      }
    }
    return { y, size, words, page: list[0]!.page }
  })
}

export const say = (words: Word[]): string => words.map((w) => w.text).join(' ')

/** The words of a line in groups with clear space between them. */
export function cellsOf(words: Word[]): Word[][] {
  const out: Word[][] = []
  for (const w of words) {
    if (w.gap || !out.length) out.push([w])
    else out.at(-1)!.push(w)
  }
  return out
}

const cut = (words: Word[], where: (text: string, next: string) => string): Word[] =>
  words.flatMap((w, k) => {
    const parts = where(w.text, say(words.slice(k + 1, k + 4))).split(' ')
    if (parts.length === 1) return [w]
    const per = (w.end - w.x) / w.text.length
    let at = w.x
    return parts.map((text, i) => {
      const word = { text, x: at, end: at + text.length * per, size: w.size, gap: i === 0 && w.gap }
      at = word.end
      return word
    })
  })

/** Puts back spaces lost where columns ran together: "16Side 1", "16S1", "yd lnOn Front Hash". */
export const unglue = (words: Word[]): Word[] =>
  cut(words, (text) => text.replace(/(\d)(?=[A-Z][a-z]|S[12]\b|side|left|right|stage|split)/g, '$1 ').replace(/([a-z)])(?=[A-Z\d])/g, '$1 '))

/** "162.75 Inside 40" is 16 counts and 2.75 steps: nobody is ten steps from the nearest yard line, though from a hash they can be. */
export const unstick = (words: Word[]): Word[] =>
  cut(words, (text, next) => (/^(steps? )?(inside|outside|in|out) \d/i.test(next) ? text.replace(/^(\d{1,3})(\d(?:\.\d+)?)$/, '$1 $2') : text))
