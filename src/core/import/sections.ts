/** Works out which section a label like "TB4" or a heading like "Tenor Sax" belongs to. Always offered as a guess. */
import { SECTION_LIBRARY } from '../create'
import type { Section } from '../types'
import type { ParsedPerson } from './parsed'

export interface SectionGroup {
  /** What people were grouped by: the letters of their label, or the section name in the file. */
  key: string
  /** Letters for the labels. */
  code: string
  name: string
  people: number
  /** Index into SECTION_LIBRARY, or -1 for a plain section. */
  kind: number
}

const kindOf = (name: string): number => SECTION_LIBRARY.findIndex((s) => s.name === name)

/** The letters bands commonly use. Rows are tried in order, so the first match wins. */
const CODES: [string, string, string?][] = [
  ['Piccolo', 'P PC PIC PICC'],
  ['Flute', 'F FL FLT FLU'],
  ['Clarinet', 'BC BCL', 'Bass clarinet'],
  ['Clarinet', 'C CL CLA CLR'],
  ['Tenor sax', 'X TX TS TSX'],
  ['Bari sax', 'BX BS BSX BSAX'],
  ['Alto sax', 'A AS AX ASX SA SX SAX'],
  ['Trombone', 'TB TBN TRB TBO BN'],
  ['Trumpet', 'T TP TPT TR TRP TRU TPR CT'],
  ['Mellophone', 'M ME MEL MLP MP H HN HR'],
  ['Baritone', 'E EU EUP EPH', 'Euphonium'],
  ['Baritone', 'B BA BAR BT BR'],
  ['Sousaphone', 'U TU TUB SOU SU SP SZ K CB'],
  ['Snare', 'S SN SD SNR'],
  ['Tenors', 'Q TN TEN TD QD QU TT'],
  ['Bass drum', 'D BD BSD'],
  ['Cymbals', 'Y CY CYM CM Z'],
  ['Color guard', 'G CG GD GU FLG FG W WP RF R SB SAB'],
  ['Drum major', 'DM'],
]

/** Names as people spell them. More exact names come first. */
const NAMES: [string, RegExp][] = [
  ['Drum major', /drum\s*major|conductor/i],
  ['Bari sax', /bari\w*\s*sax/i],
  ['Tenor sax', /tenor\s*sax/i],
  ['Alto sax', /\bsax/i],
  ['Piccolo', /picc/i],
  ['Flute', /flute/i],
  ['Clarinet', /clar/i],
  ['Mellophone', /mello|horn/i],
  ['Trumpet', /trumpet|cornet/i],
  ['Trombone', /trombone|\bbones?\b/i],
  ['Baritone', /bari|euph/i],
  ['Sousaphone', /sousa|tuba|contra/i],
  ['Snare', /snare/i],
  ['Tenors', /tenor|quad|quint/i],
  ['Bass drum', /bass/i],
  ['Cymbals', /cymb/i],
  ['Color guard', /guard|flag|rifle|sab(re|er)|weapon|silk/i],
]

/** "T12" → T and 12. Labels of any other shape have no number and are kept whole. */
export function splitLabel(label: string): { code: string; number: number | null } {
  const m = label.match(/^([a-z]{0,5})[\s-]?0*(\d{1,3})$/i)
  return m ? { code: m[1]!.toUpperCase(), number: Number(m[2]) } : { code: label.match(/^[a-z]{1,5}(?=\W|\d|$)/i)?.[0].toUpperCase() ?? '', number: null }
}

export const groupKey = (p: ParsedPerson): string => p.section || splitLabel(p.label).code

export function groupSections(people: ParsedPerson[]): SectionGroup[] {
  const groups = new Map<string, SectionGroup>()
  for (const p of people) {
    const key = groupKey(p)
    const code = splitLabel(p.label).code
    const g = groups.get(key)
    if (g) {
      g.people++
      g.code ||= code
    } else groups.set(key, { key, code, name: '', people: 1, kind: -1 })
  }
  const used = new Set([...groups.values()].map((g) => g.code))
  const has = (...codes: string[]): boolean => codes.some((c) => used.has(c))
  for (const g of groups.values()) {
    const byName = NAMES.find(([, re]) => re.test(g.key))
    if (g.key !== g.code && byName) {
      g.kind = kindOf(byName[0])
      g.name = g.key
      g.code ||= SECTION_LIBRARY[g.kind]!.code
      continue
    }
    const hit = CODES.find(([, codes]) => codes.split(' ').includes(g.code))
    let name = hit?.[0]
    // Two letters mean different things in different bands; the others in use settle it.
    if (g.code === 'B' && has('E', 'EU', 'BA', 'BAR', 'BT') && !has('TB', 'TBN', 'TRB', 'BN')) name = 'Trombone'
    if (g.code === 'S' && has('SN', 'SD', 'SNR')) name = 'Alto sax'
    g.kind = name ? kindOf(name) : -1
    g.name = g.key !== g.code && g.key ? g.key : (name && name === hit?.[0] ? hit[2] : undefined) ?? name ?? (g.code ? `Section ${g.code}` : 'Performers')
  }
  return [...groups.values()].sort((a, b) => order(a) - order(b) || (a.code < b.code ? -1 : 1))
}
/** Score order, with the sections nobody recognised at the end. */
const order = (g: SectionGroup): number => (g.kind < 0 ? SECTION_LIBRARY.length : g.kind)

const PLAIN: Omit<Section, 'id' | 'name' | 'code'> = { family: 'other', color: '#5a6b62', symbol: 'circle', equipment: 'none' }

export function sectionFor(group: SectionGroup): Omit<Section, 'id'> {
  const base = SECTION_LIBRARY[group.kind]
  return { ...(base ?? PLAIN), name: group.name, code: group.code }
}
