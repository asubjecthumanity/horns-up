/** What typing into the count sheet does to the show. Pure, so a pasted column behaves like typing it cell by cell. */
import { resizeSet, setHold, type MusicSlide } from '@core/counts'
import { newId } from '@core/ids'
import { compileShow } from '@core/motion'
import { addMark, removeMark } from '@core/music'
import { addSet, mapSet } from '@core/ops'
import type { Music, Show } from '@core/types'

/** The columns that can be typed in, left to right. */
export const COLUMNS = ['name', 'counts', 'hold', 'letter', 'note'] as const
export type Column = (typeof COLUMNS)[number]

const USUAL = 16
const MOST = 512

/** Letters that fall while this set is marched or held, as on the printed count sheet. */
export function marksIn(show: Show, row: number): Music['marks'] {
  const span = compileShow(show).spans[row]
  if (!span) return []
  // The opening picture takes no counts: a letter on the first count belongs to the first move, if there is one.
  if (span.end === span.start) return row === show.sets.length - 1 ? show.music.marks.filter((m) => m.count === span.start) : []
  return show.music.marks.filter((m) => m.count >= span.start && m.count < span.end)
}

export function cellText(show: Show, row: number, column: Column): string {
  const set = show.sets[row]
  if (!set) return ''
  switch (column) {
    case 'name': return set.name
    case 'counts': return row === 0 ? '' : String(set.counts)
    case 'hold': return set.hold ? String(set.hold) : ''
    case 'letter': return marksIn(show, row).map((m) => m.label).join(', ')
    case 'note': return set.notes[0]?.text ?? ''
  }
}

/** Whole numbers, with "8+8" and "4*8" allowed, because that is how phrases are written down. */
export function readCounts(text: string): number | null {
  const clean = text.replace(/\s+/g, '').replace(/[x×]/gi, '*')
  if (!/^\d+([+*]\d+)*$/.test(clean)) return null
  return clean.split('+').reduce((sum, term) => sum + term.split('*').reduce((product, n) => product * Number(n), 1), 0)
}

/**
 * What is allowed, when this text cannot go in this column. Nothing is rounded to fit: 1000 is more likely a slip for
 * 100 than a wish for 512, and every letter and tempo after the set would move with it.
 */
export function refusal(column: Column, text: string): string | null {
  if (column !== 'counts' && column !== 'hold') return null
  const least = column === 'counts' ? 1 : 0
  const n = column === 'hold' && !text.trim() ? 0 : readCounts(text)
  if (n !== null && n >= least && n <= MOST) return null
  return `${column === 'counts' ? 'Counts' : 'A hold'} can be a whole number from ${least} to ${MOST}, or a sum like 8+8.`
}

/** Typing in the row after the last set adds one. A number that is refused changes nothing. */
export function typeCell(show: Show, row: number, column: Column, text: string, slide: MusicSlide): Show {
  const value = text.trim()
  if (refusal(column, value)) return show
  if (row >= show.sets.length) {
    if (!value) return show
    const last = show.sets.length - 1
    const added = addSet(show, last, show.sets[last]!.counts || USUAL)
    return typeCell(added, last + 1, column, text, slide)
  }
  switch (column) {
    case 'name':
      return value && value !== show.sets[row]!.name ? mapSet(show, row, (set) => ({ ...set, name: value.slice(0, 8) })) : show
    case 'counts':
      return resizeSet(show, row, readCounts(value)!, slide)
    case 'hold':
      return setHold(show, row, readCounts(value || '0')!, slide)
    case 'letter':
      return typeLetters(show, row, value)
    case 'note':
      return mapSet(show, row, (set) => {
        const [first, ...rest] = set.notes
        if ((first?.text ?? '') === value) return set
        if (!value) return { ...set, notes: rest }
        return { ...set, notes: [first ? { ...first, text: value } : { id: newId('note'), audience: 'all', text: value }, ...rest] }
      })
  }
}

/** Renames letters where they are. A first letter goes on the first count of the set. */
function typeLetters(show: Show, row: number, value: string): Show {
  const labels = value.split(',').map((l) => l.trim()).filter(Boolean)
  const old = marksIn(show, row)
  if (labels.join() === old.map((m) => m.label).join()) return show
  let music = show.music
  old.forEach((mark, i) => (music = labels[i] ? addMark(music, mark.count, labels[i]) : removeMark(music, mark.count)))
  if (!old.length && labels[0]) music = addMark(music, compileShow(show).spans[row]!.start, labels[0])
  return { ...show, music }
}

/** A block copied from a spreadsheet, as the cells it lands in. */
const blockOf = (column: Column, text: string): { column: Column; text: string }[][] =>
  text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n').map((line) =>
    line.split('\t').flatMap((cell, c) => {
      const to = COLUMNS[COLUMNS.indexOf(column) + c]
      return to ? [{ column: to, text: cell }] : []
    }))

/** Fills a block copied from a spreadsheet, starting at one cell. */
export const pasteCells = (show: Show, row: number, column: Column, text: string, slide: MusicSlide): Show =>
  blockOf(column, text).reduce((next, cells, r) => {
    // Blank lines in the copied block must not shift the rows under them.
    const target = Math.min(row + r, next.sets.length)
    return cells.reduce((sh, cell) => typeCell(sh, target, cell.column, cell.text, slide), next)
  }, show)

/** What a pasted block says that no cell can take, in words. An empty cell is not worth a word. */
export function pasteRefusal(column: Column, text: string): string | null {
  const refused = blockOf(column, text).flat().filter((cell) => cell.text.trim() && refusal(cell.column, cell.text))
  if (!refused.length) return null
  const said = [...new Set(refused.map((cell) => `“${cell.text.trim().slice(0, 20)}”`))]
  return `${said.slice(0, 3).join(', ')}${said.length > 3 ? ` and ${said.length - 3} more` : ''} changed nothing. ${refusal(refused[0]!.column, refused[0]!.text)}`
}
