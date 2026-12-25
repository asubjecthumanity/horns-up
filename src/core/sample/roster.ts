/** The sample band: 56 winds, 11 drummers, 8 guard and a drum major. Every section is even, so it can split down the 50. */
import { SECTION_LIBRARY } from '../create'
import * as ops from '../ops'
import type { Section, Show } from '../types'

const SIZES: [code: string, people: number][] = [
  ['F', 8], ['C', 8], ['A', 6], ['X', 3], ['R', 1],
  ['T', 12], ['M', 4], ['B', 6], ['E', 4], ['U', 4],
  ['S', 4], ['Q', 1], ['D', 4], ['Y', 2],
  ['G', 8], ['DM', 1],
]

export function hireBand(show: Show): Show {
  for (const [code, size] of SIZES) {
    const section: Section = { ...SECTION_LIBRARY.find((s) => s.code === code)!, id: `sec_${code}` }
    show = ops.addPerformers(ops.addSection(show, section), section.id, size).show
  }
  return show
}
