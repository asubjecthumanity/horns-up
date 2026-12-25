/** Every dot as a spreadsheet: one line per performer per set. */
import type { PerformerId } from '@core/types'
import { depthWords, faceWords, sideWords, strideLabel, type Sheet } from './words'

export interface TableOptions { people: PerformerId[]; sets: number[] }

type Cell = string | number | null

/**
 * Names can hold anything, and spreadsheets run any cell that starts like a formula. A leading apostrophe turns
 * those back into plain text. Numbers are ours, so they stay numbers.
 */
function csvCell(v: Cell): string {
  if (v === null) return ''
  if (typeof v === 'number') return String(v)
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

const COLUMNS = [
  'Set', 'Label', 'Name', 'Section', 'Counts', 'Hold', 'First count', 'Last count', 'First bar', 'Last bar',
  'Side to side', 'Front to back', 'Steps from the 50', 'Steps from the front', 'Facing', 'Degrees from front', 'Step size to get here', 'Note',
]

const round = (v: number): number => Math.round(v * 1000) / 1000

export function makeCsv(sheet: Sheet, opts: TableOptions): string {
  const { show } = sheet
  const people = new Map(sheet.people.map((p) => [p.id, p]))
  const columns = show.field.kind === 'floor' ? COLUMNS.map((c) => (c === 'Steps from the 50' ? 'Steps from the center' : c)) : COLUMNS
  const lines = [columns.map(csvCell).join(',')]
  for (const id of opts.people) {
    const p = people.get(id)
    if (!p) continue
    const dots = sheet.dots(id)
    for (const i of opts.sets) {
      const d = dots[i]!
      const at = show.sets[i]!.positions[id]!
      const moves = d.set.end > d.set.start
      // Bars go in as two plain numbers: spreadsheets read "3-6" as a date.
      const row: Cell[] = [
        d.set.name, p.label, p.name, p.sectionName, d.set.counts, d.set.hold, moves ? d.set.start + 1 : null, moves ? d.set.end : null, d.set.firstBar, d.set.lastBar,
        sideWords(d.spot, show.field, 'full'), depthWords(d.spot, 'full'), round(at.x), round(at.y),
        faceWords(show.sets[i]!.facings[id] ?? 0).replace(/^Face (the )?/, ''), round(show.sets[i]!.facings[id] ?? 0), i ? strideLabel(d.step) : null, [...d.how, ...d.notes].join('. ') || null,
      ]
      lines.push(row.map(csvCell).join(','))
    }
  }
  return `${lines.join('\r\n')}\r\n`
}

/** Excel only recognises UTF-8 when the file says so in its first three bytes. */
export const csvBytes = (csv: string): Uint8Array => new TextEncoder().encode(`\uFEFF${csv}`)
