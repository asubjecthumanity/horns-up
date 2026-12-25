/** What the sheet and table readers hand to build.ts: people and their dots as written, before a field is chosen. */
import type { Pt } from '../types'
import type { FieldSpec } from '../types'
import { FIELD_PRESETS } from '../field'
import { readFrontToBack, readSideToSide } from './coordinates'

export interface ParsedDot {
  set: string
  /** As printed; what it counts from is worked out later. */
  counts: number | null
  /** Counts of standing still after arriving, when the source has them. */
  hold?: number
  measure: string
  /** The two halves of the written dot. Empty when `at` is given. */
  side: string
  depth: string
  /** Already in steps, from a table of numbers. */
  at?: Pt
  /** "page 3", "row 12" */
  where: string
}

export interface ParsedPerson {
  /** Letters and number together: "T12". Empty when the source has none. */
  label: string
  name: string
  id: string
  /** The section's name when the source spells it out. */
  section: string
  dots: ParsedDot[]
  where: string
  /** Printed as an open spot, with nobody in it yet. */
  vacant?: boolean
}

export interface UnreadRow { where: string; text: string; why: string }

export interface ParsedShow {
  title: string
  people: ParsedPerson[]
  unread: UnreadRow[]
  /** What the reader took for granted, in whole sentences. A 'check' may mean something is wrong. */
  remarks: { level: 'check' | 'note'; text: string }[]
}

/** The message is shown as it is. */
export class ImportError extends Error {}

/** A page of a sheet does not say which field it is for, so a cell counts as a dot if any field could have it. */
const ANY_FIELD: FieldSpec[] = [FIELD_PRESETS.highSchool, FIELD_PRESETS.canadian, FIELD_PRESETS.floor]

const remember = (test: (text: string) => boolean): ((text: string) => boolean) => {
  const seen = new Map<string, boolean>()
  return (text) => {
    let hit = seen.get(text)
    if (hit === undefined) {
      // The same few hundred phrases repeat for the whole band; the cap only matters for hostile files.
      if (seen.size > 20000) seen.clear()
      seen.set(text, (hit = text.length < 120 && test(text)))
    }
    return hit
  }
}
/** A bare number is a set, a count or a measure long before it is a yard line. */
export const isSide = remember((text) => /\d|goal|cent|mid/i.test(text) && !/^[-+\d.,\s]*$/.test(text) && ANY_FIELD.some((f) => readSideToSide(text, f).ok))
export const isDepth = remember((text) => /[a-z]/i.test(text) && ANY_FIELD.some((f) => readFrontToBack(text, f).ok))

/** "#10A", "Set 10a", "10 A" → "10A" */
export const tidySet = (text: string): string => {
  const s = text.replace(/^\s*(?:set|page|tab|chart|dot)?\s*[#:]?\s*/i, '').replace(/\s+/g, ' ').trim()
  return /^\d+\s?[a-z]{1,2}$/i.test(s) ? s.replace(' ', '').toUpperCase() : s.slice(0, 24)
}
export const isSetName = (text: string): boolean => /^#?\s*(?:set\s*)?\d{1,3}(?:\s?[a-z]{1,2}|[.\-]\d{1,2})?$/i.test(text.trim())

export const isLabel = (text: string): boolean => /^[a-z]{0,5}[\s-]?\d{1,3}[a-z]?$/i.test(text.trim())

/** Labels arrive as "T 12", "T-12", "t12". */
export const tidyLabel = (text: string): string => {
  const s = text.replace(/\s+/g, ' ').trim()
  const m = s.match(/^([a-z]{1,5})[\s-]?(\d{1,3}[a-z]?)$/i)
  return m ? m[1]! + m[2]! : s.slice(0, 16)
}

/** Printed names come with stand-ins for "nobody yet". */
export const tidyName = (text: string): string => {
  const s = text.replace(/\s+/g, ' ').trim().slice(0, 80)
  return /^\W*(unnamed|none|no name|n\/?a|unassigned|vacant)?\W*$/i.test(s) ? '' : s
}
