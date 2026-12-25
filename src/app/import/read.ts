/** From a chosen file or pasted text to something the import window can show. */
import { decodeText, kindOfFile, type Advice } from '@core/import/kinds'
import { readOpenMarch } from '@core/import/om'
import { ImportError, type ParsedShow } from '@core/import/parsed'
import { readSheets, type SheetReading } from '@core/import/sheets'
import { planTable, splitTable, textAsSheet, whyUnplaced, type TablePlan } from '@core/import/table'
import type { Show } from '@core/types'

export type Source =
  | { kind: 'dots'; name: string; parsed: ParsedShow }
  | { kind: 'table'; name: string; plan: TablePlan }
  | { kind: 'show'; name: string; show: Show; left: string[] }

class NotReadable extends Error {
  constructor(readonly advice: Advice) {
    super(advice.title)
  }
}

export interface Reading { progress: (done: number, pages: number) => void; signal: AbortSignal }

export async function readFile(name: string, data: Uint8Array, { progress, signal }: Reading): Promise<Source> {
  const kind = kindOfFile(name, data)
  if (kind.read === null) throw new NotReadable(kind.advice)
  if (kind.read === 'openmarch') return { kind: 'show', name, ...readOpenMarch(data) }
  if (kind.read === 'text') return readText(name, decodeText(data))
  const { readPdf } = await import('./pdf')
  const parsed = readSheets(await readPdf(data, progress, signal))
  const plan = asTable(parsed)
  if (plan) return { kind: 'table', name, plan }
  if (!parsed.people.length) {
    throw new NotReadable({
      title: 'No coordinate sheets were found in this PDF',
      text: 'It has text, but no table of sets with a side-to-side and a front-to-back dot for each performer. Drill charts and pictures cannot be read. Make sure you printed the performers’ coordinate sheets.',
    })
  }
  return { kind: 'dots', name, parsed }
}

/** A sheet whose dots are cut into columns goes through the same step as a spreadsheet. */
function asTable({ grid, unread, remarks }: SheetReading): TablePlan | null {
  const plan = grid ? planTable(grid) : null
  return plan && { ...plan, missed: unread, remarks }
}

export function readText(name: string, text: string): Source {
  const plan = planTable(splitTable(text))
  if (plan && !whyUnplaced(plan)) return { kind: 'table', name, plan }
  // Cards pasted from a page can have commas and tabs in them and still be no table.
  const parsed = textAsSheet(text)
  if (parsed.people.length) return { kind: 'dots', name, parsed }
  const table = plan ?? asTable(parsed)
  if (table) return { kind: 'table', name, plan: table }
  throw new NotReadable({
    title: 'No dots were found in this text',
    text: 'There should be a row for each performer, with columns for the set, the side-to-side dot and the front-to-back dot. Dots can be written out or given as numbers.',
  })
}

export const messageOf = (e: unknown): Advice =>
  e instanceof NotReadable ? e.advice : { title: 'This file could not be read', text: e instanceof ImportError ? e.message : 'Something in it was not as expected. Export or print it again, or try another kind of file.' }
