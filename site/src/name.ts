import type { DotSymbol, Pt } from '@core/types'

/** How far up the field the name is written, in steps from the front sideline to the foot of the letters. */
export const NAME_LINE = 31

export interface Sets {
  /** Where along the pen stroke each person stands in the name. */
  stroke: number[]
  symbol: DotSymbol[]
  color: string[]
  /** One list of spots per picture, x and y in turn, in tenths of a step. */
  spots: number[][]
  /** Who goes, and in the last picture everyone else has closed up. */
  leaver: number
  /** The handles of the front arc, before and after it is pulled. */
  handles: [Pt[], Pt[]]
}
