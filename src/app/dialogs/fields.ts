import { FIELD_PRESETS } from '@core/field'
import type { FieldPresetId } from '@core/types'

export type PresetId = Exclude<FieldPresetId, 'custom'>

/** What to know before choosing a field, in one line each. */
export const FIELD_HINTS: Record<PresetId, string> = {
  highSchool: 'Hashes on the 28th step, the way bands count them. Right for nearly everyone.',
  highSchoolExact: 'Hashes at 28.44 steps, true to the tape measure. Only for crews who paint dots from inches.',
  college: 'Hashes on the 32nd step, 60 feet in.',
  nfl: 'Hashes at 37.7 steps, close together in the middle.',
  canadian: '110 yards long and 65 wide, with the 55 in the middle and deep end zones.',
  floor: 'A tarp with no hashes. Coordinates count from the center line and the front edge.',
}

export const FIELD_OPTIONS = (Object.keys(FIELD_PRESETS) as PresetId[]).map((id) => ({ value: id, label: FIELD_PRESETS[id].name }))
