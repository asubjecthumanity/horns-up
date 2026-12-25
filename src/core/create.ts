import type { DrillSet, FieldSpec, Section, Show } from './types'
import { FIELD_PRESETS } from './field'
import { newId } from './ids'

export const emptySet = (name: string, counts: number): DrillSet => ({
  id: newId('set'), name, counts, hold: 0, positions: {}, facings: {}, forms: [], moves: [], props: {}, notes: [], ink: [],
})

/** Colours that are saved in the show but belong to nobody: people with no section, the pencil, and a new prop. */
export const LOOSE = { person: '#555555', pencil: '#e2520f', prop: '#6b7a72' } as const

/** Section colours were picked to stay apart for the common forms of colour blindness; symbols differ too. */
export const SECTION_LIBRARY: Omit<Section, 'id'>[] = [
  { name: 'Piccolo', code: 'P', family: 'woodwind', color: '#7a4fd0', symbol: 'diamond', equipment: 'flute' },
  { name: 'Flute', code: 'F', family: 'woodwind', color: '#7a4fd0', symbol: 'triangleDown', equipment: 'flute' },
  { name: 'Clarinet', code: 'C', family: 'woodwind', color: '#2b6fd6', symbol: 'circle', equipment: 'clarinet' },
  { name: 'Alto sax', code: 'A', family: 'woodwind', color: '#0f8f9c', symbol: 'square', equipment: 'sax' },
  { name: 'Tenor sax', code: 'X', family: 'woodwind', color: '#0f8f9c', symbol: 'diamond', equipment: 'sax' },
  { name: 'Bari sax', code: 'R', family: 'woodwind', color: '#0f8f9c', symbol: 'hex', equipment: 'sax' },
  { name: 'Trumpet', code: 'T', family: 'brass', color: '#c8362b', symbol: 'triangle', equipment: 'trumpet' },
  { name: 'Mellophone', code: 'M', family: 'brass', color: '#d9730d', symbol: 'diamond', equipment: 'mellophone' },
  { name: 'Trombone', code: 'B', family: 'brass', color: '#8a5a12', symbol: 'square', equipment: 'trombone' },
  { name: 'Baritone', code: 'E', family: 'brass', color: '#8a5a12', symbol: 'hex', equipment: 'baritone' },
  { name: 'Sousaphone', code: 'U', family: 'brass', color: '#3d3d46', symbol: 'pentagon', equipment: 'sousaphone' },
  { name: 'Snare', code: 'S', family: 'percussion', color: '#1c1c22', symbol: 'plus', equipment: 'snare' },
  { name: 'Tenors', code: 'Q', family: 'percussion', color: '#1c1c22', symbol: 'triangleDown', equipment: 'tenors' },
  { name: 'Bass drum', code: 'D', family: 'percussion', color: '#1c1c22', symbol: 'cross', equipment: 'bass' },
  { name: 'Cymbals', code: 'Y', family: 'percussion', color: '#1c1c22', symbol: 'ring', equipment: 'cymbals' },
  { name: 'Color guard', code: 'G', family: 'guard', color: '#c02a7a', symbol: 'flag', equipment: 'flag' },
  { name: 'Drum major', code: 'DM', family: 'lead', color: '#1c1c22', symbol: 'star', equipment: 'mace' },
]

export function newShow(opts: { title?: string; ensemble?: string; field?: FieldSpec; sections?: Section[] } = {}): Show {
  return {
    format: 'drill-show',
    version: 1,
    id: newId('show'),
    title: opts.title ?? 'Untitled show',
    ensemble: opts.ensemble ?? '',
    season: String(new Date().getFullYear()),
    designer: '',
    field: opts.field ?? FIELD_PRESETS.highSchool,
    sections: opts.sections ?? [],
    performers: [],
    props: [],
    sets: [emptySet('1', 0)],
    music: {
      title: '', composer: '', anchors: [],
      tempo: [{ count: 0, bpm: 144 }],
      meters: [{ count: 0, beats: 4, unit: 4, measure: 1 }],
      marks: [],
    },
    uniform: { jacket: '#1d3a8a', trousers: '#15171c', accent: '#f2c230', hat: '#15171c', plume: '#f7f7f5', guard: '#5a1f6e', silk: '#f2c230', hatStyle: 'shako' },
    limits: { minStepsToFive: 6, minStepsToFiveBack: 8, clearance: 1 },
    revisions: [],
    notes: '',
  }
}
