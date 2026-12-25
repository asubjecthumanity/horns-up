/** The count sheet: the whole show as a table, the way it is usually kept in a spreadsheet. */
import type { Show } from '@core/types'
import { CAP, fitText, INK, measure, PAPER, Pen, RULE, SHADE, SOFT, wrap, type Face, type Page, type Paper, type Sheets } from './page'
import { audienceName, clock, type Sheet } from './words'

export interface CountSheetOptions {
  paper: Paper
  sets: number[]
  times: boolean
  moves: boolean
  /** Taller lines to write on. */
  roomy: boolean
  stamp: string
}

const MARGIN = 36
const SIZE = 9.5

const people = (n: number): string => (n === 1 ? '1 person' : `${n} people`)

/** Moves that are not a straight walk, in words. */
export function moveWords(show: Show, index: number): string[] {
  const set = show.sets[index]!
  const total = new Map<string, number>()
  for (const m of set.moves) {
    const how = m.kind === 'follow' ? 'follow the leader' : m.kind === 'gate' ? 'swing a gate' : m.kind === 'curve' ? 'walk a curve' : m.kind === 'waypoints' ? 'hit a spot on the way' : m.delay || m.ripple ? 'leave late' : m.early ? 'arrive early' : ''
    if (how) total.set(how, (total.get(how) ?? 0) + m.performerIds.length)
  }
  return [...total].map(([how, n]) => `${people(n)} ${n === 1 ? how.replace(/^\w+/, (v) => `${v}s`) : how}`)
}

export function makeCountSheet(sheet: Sheet, opts: CountSheetOptions): Sheets {
  const { show } = sheet
  const paper = PAPER[opts.paper]
  const width = paper.width - MARGIN * 2
  const sets = opts.sets.map((i) => sheet.sets[i]!)
  const anyMark = sets.some((s) => s.marks.length)

  interface Column { head: string; face: Face; align: 'left' | 'right'; value: (i: number) => string; x: number; width: number }
  const column = (head: string, value: (i: number) => string, face: Face = 'text', align: 'left' | 'right' = 'left'): Column => ({ head, value, face, align, x: 0, width: 0 })
  const columns = [
    column('Set', (i) => sheet.sets[i]!.name, 'heavy'),
    column('Counts', (i) => (i ? String(sheet.sets[i]!.counts) : ''), 'bold', 'right'),
    ...(sets.some((s) => s.hold) ? [column('Hold', (i) => (sheet.sets[i]!.hold ? String(sheet.sets[i]!.hold) : ''), 'bold', 'right')] : []),
    column('From the top', (i) => (sheet.sets[i]!.end > sheet.sets[i]!.start ? `${sheet.sets[i]!.start + 1}–${sheet.sets[i]!.end}` : '')),
    ...(anyMark ? [column('Letter', (i) => sheet.sets[i]!.marks.join(', '), 'heavy')] : []),
    column('Bars', (i) => sheet.sets[i]!.bars),
    ...(opts.times ? [column('Time', (i) => clock(sheet.sets[i]!.time - sheet.sets[0]!.time)), column('Tempo', (i) => String(Math.round(sheet.sets[i]!.bpm)))] : []),
  ]
  let x = 0
  for (const c of columns) {
    c.x = x
    // A long rehearsal mark must not push the notes off the page.
    c.width = Math.min(90, Math.max(measure(c.head, SIZE * 0.82, 'bold'), ...opts.sets.map((i) => measure(c.value(i), SIZE, c.face))) + 1)
    x += c.width + 11
  }
  const textX = x
  const textW = width - x

  interface Row { set: number; lines: { lead: string; text: string }[]; height: number; shaded: boolean }
  const least = SIZE * (opts.roomy ? 3.4 : 1.9)
  const rows = opts.sets.map((i, n): Row => {
    const lines: { lead: string; text: string }[] = []
    for (const note of show.sets[i]!.notes) {
      if (!note.text.trim()) continue
      const lead = `${audienceName(note.audience, show)}: `
      const words = note.text.trim().split(/\s+/).join(' ')
      const first = wrap(words, textW - measure(lead, SIZE, 'bold'), SIZE)[0]!
      lines.push({ lead, text: first })
      for (const text of wrap(words.slice(first.length), textW, SIZE)) lines.push({ lead: '', text })
    }
    if (opts.moves) for (const words of moveWords(show, i)) wrap(words, textW, SIZE).forEach((text) => lines.push({ lead: '', text }))
    return { set: i, lines, height: Math.max(least, SIZE * 0.6 + lines.length * SIZE * 1.3), shaded: n % 2 === 1 }
  })

  const headH = 62
  const pages: Row[][] = [[]]
  let left = paper.height - MARGIN * 2 - headH - 14
  for (const row of rows) {
    if (row.height > left && pages.at(-1)!.length) {
      pages.push([])
      left = paper.height - MARGIN * 2 - headH - 14
    }
    pages.at(-1)!.push(row)
    left -= row.height
  }
  const page = (index: number): Page => {
    const pen = new Pen()
    const edge = MARGIN + width
    pen.text(fitText(show.title, width * 0.62, 19, 'heavy'), MARGIN, MARGIN + 15, 19, { face: 'heavy' })
    pen.text(`${show.sets.length} sets, ${sheet.compiled.total} counts, ${clock(sheet.seconds)}`, MARGIN, MARGIN + 29, 9.5, { color: SOFT })
    pen.text(fitText(opts.stamp, width * 0.34, 9.5, 'text'), edge, MARGIN + 15, 9.5, { color: SOFT, align: 'right' })
    if (pages.length > 1) pen.text(`Page ${index + 1} of ${pages.length}`, edge, MARGIN + 29, 9.5, { color: SOFT, align: 'right' })
    let y = MARGIN + headH
    for (const c of columns) pen.text(c.head, MARGIN + (c.align === 'right' ? c.x + c.width : c.x), y - 5, SIZE * 0.82, { face: 'bold', color: SOFT, align: c.align })
    pen.text('What happens', MARGIN + textX, y - 5, SIZE * 0.82, { face: 'bold', color: SOFT })
    pen.line(MARGIN, y, edge, y, 1.1, INK)
    for (const row of pages[index]!) {
      if (row.shaded) pen.rect(MARGIN, y, width, row.height, { fill: SHADE })
      const line = y + SIZE * 0.95 + (SIZE * CAP) / 2
      for (const c of columns) pen.text(fitText(c.value(row.set), c.width, SIZE, c.face), MARGIN + (c.align === 'right' ? c.x + c.width : c.x + (c.head === 'Set' ? 2 : 0)), line, SIZE, { face: c.face, align: c.align })
      row.lines.forEach((l, n) => {
        const at = line + n * SIZE * 1.3
        const w = l.lead ? pen.text(l.lead, MARGIN + textX, at, SIZE, { face: 'bold' }) : 0
        pen.text(l.text, MARGIN + textX + w, at, SIZE)
      })
      y += row.height
      if (opts.roomy) pen.line(MARGIN, y, edge, y, 0.4, RULE)
    }
    if (!opts.roomy) pen.line(MARGIN, y, edge, y, 0.6, RULE)
    return { width: paper.width, height: paper.height, ops: pen.ops }
  }
  return { title: `${show.title}: count sheet`, count: pages.length, page }
}
