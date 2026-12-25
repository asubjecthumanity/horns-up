/**
 * The show document. Everything the app edits, saves, prints and plays is derived from this.
 *
 * Units: every distance is in 8-to-5 steps (22.5 inches). x = 0 on the 50 yard line, positive
 * toward side 2 (the right-hand side as seen from the press box). y = 0 on the front sideline,
 * positive away from the audience. Angles are degrees; facing 0 = toward the press box,
 * 90 = toward side 2, 180 = backfield, 270 = toward side 1.
 *
 * Time is counted in "counts" from the start of the show. Seconds only exist through the music map.
 *
 * Documents are immutable. Edits go through the pure functions in ops.ts and return a new Show that
 * shares every untouched part with the old one.
 */
export interface Pt {
  x: number
  y: number
}

export type Id = string
export type PerformerId = Id
export type SetId = Id

// ───────────────────────── Field

export type FieldPresetId = 'highSchool' | 'highSchoolExact' | 'college' | 'nfl' | 'canadian' | 'floor' | 'custom'

export interface FieldSpec {
  preset: FieldPresetId
  name: string
  kind: 'football' | 'floor'
  /** Goal line to goal line (football) or full width (floor), in steps. */
  width: number
  /** Front to back sideline, in steps. */
  depth: number
  /** Depth of each end zone in steps; 0 for floors. */
  endZone: number
  /** Distance of each hash from the front sideline. Empty for floors. */
  hashes: { name: string; short: string; y: number }[]
  /** Small grid spacing in steps. */
  grid: number
  /** Yards between printed yard numbers is always 10; hide numbers on floors. */
  numbers: boolean
}

// ───────────────────────── People

export type DotSymbol =
  | 'circle' | 'ring' | 'square' | 'diamond' | 'triangle' | 'triangleDown'
  | 'cross' | 'plus' | 'star' | 'hex' | 'pentagon' | 'flag'

/** What the 3D figure carries. */
export type Equipment =
  | 'flute' | 'clarinet' | 'sax' | 'trumpet' | 'mellophone' | 'trombone' | 'baritone' | 'sousaphone' | 'tuba'
  | 'snare' | 'tenors' | 'bass' | 'cymbals' | 'flag' | 'rifle' | 'sabre' | 'mace' | 'none'

export interface Section {
  id: Id
  name: string
  /** Letters used in labels, e.g. "T" for T1, T2. */
  code: string
  family: 'woodwind' | 'brass' | 'percussion' | 'guard' | 'lead' | 'other'
  color: string
  symbol: DotSymbol
  equipment: Equipment
}

export interface Performer {
  id: PerformerId
  sectionId: Id
  /** Number within the section; label = section code + number. */
  number: number
  /** The student's name. Optional. Drill is written before the roster is known. */
  name?: string
  /** Overrides code + number. */
  label?: string
  /** An unfilled spot stays in the drill but shows as a hole. */
  vacant?: boolean
  /** Longest comfortable step for this performer, in steps-to-5 (e.g. 6). Overrides the show limit. */
  minStepsToFive?: number
  notes?: string
}

export interface PropDef {
  id: Id
  name: string
  shape: 'rect' | 'ellipse'
  /** Steps. */
  width: number
  depth: number
  /** Height in steps; used in 3D and for sight-line checks. */
  height: number
  color: string
  /** Image in the package's media folder, drawn on the front face in 3D and on top in 2D. */
  imageId?: Id
  /** Performers may be on or inside it, so skip collision checks. */
  walkable: boolean
}

// ───────────────────────── Forms

export type FormKind =
  | 'line' | 'arc' | 'curve' | 'circle' | 'ellipse' | 'block' | 'polygon' | 'star' | 'spiral' | 'freehand'

/**
 * A living form: geometry plus the performers riding on it. Moving a handle re-spaces everyone.
 * `points` are the draggable handles; their meaning depends on kind (see forms.ts).
 * `slots[i]` stands at the i-th position along the form; null leaves a gap.
 */
export interface Form {
  id: Id
  kind: FormKind
  points: Pt[]
  slots: (PerformerId | null)[]
  /** 'fit' spreads slots end to end. 'interval' uses a fixed spacing centred on the form. */
  spacing: 'fit' | 'interval'
  /** Steps between neighbours when spacing = 'interval'. */
  interval: number
  closed?: boolean
  /** block: files across (rows come from the slot count). polygon/star: sides. spiral: turns. */
  files?: number
  sides?: number
  turns?: number
  /** block: distance between rows and files in steps. */
  rowGap?: number
  fileGap?: number
  /** block: offset every other row by half a file. */
  staggered?: boolean
}

// ───────────────────────── Moves

/** How a group of performers gets INTO a set. Anyone not named in a move goes straight ("float"). */
export type Move =
  | CurveMove
  | FollowMove
  | GateMove
  | WaypointMove
  | StraightMove

export type MoveKind = Move['kind']

interface MoveBase {
  id: Id
  performerIds: PerformerId[]
  /** Counts at the start of the set to stand still before going. */
  delay?: number
  /** Counts to arrive early by. */
  early?: number
  /** Extra delay per performer, in counts, in performerIds order: a ripple. */
  ripple?: number
}
export interface StraightMove extends MoveBase { kind: 'straight' }
/** Everyone bows the same way: `bend` is the sideways offset at the midpoint, in steps. */
export interface CurveMove extends MoveBase { kind: 'curve'; bend: number }
/**
 * performerIds[0] leads along `path`; everyone else walks the same ground behind them. path[0] is where the leader
 * stood when the path was drawn: the walk always begins from wherever they stand now.
 * `trail` is the ground the group already stands on, tail first, when it is more than person to person: after a
 * split part way round a corner, or once someone in the line has left.
 */
export interface FollowMove extends MoveBase { kind: 'follow'; path: Pt[]; smooth: boolean; trail?: Pt[] }
/** Rotation about a pivot. Positive degrees turn clockwise as seen from above with the audience at the bottom. */
export interface GateMove extends MoveBase { kind: 'gate'; pivot: Pt; degrees: number }
/** Hits exact spots on exact counts (counted from the start of the set). One list per performer. */
export interface WaypointMove extends MoveBase { kind: 'waypoints'; stops: Record<PerformerId, { count: number; at: Pt }[]> }

// ───────────────────────── Sets

export interface PropPlacement { x: number; y: number; rotation: number; hidden?: boolean }

export interface TextNote { id: Id; audience: string; text: string }

export interface DrillSet {
  id: SetId
  /** Printed name: "1", "2", "2A"… */
  name: string
  /** Counts spent moving into this set. 0 only for the opening set. */
  counts: number
  /** Counts everyone stands still after arriving. */
  hold: number
  /** Where every performer ends up. Always complete: one entry per performer. */
  positions: Record<PerformerId, Pt>
  /** Facing on arrival, only when it differs from 0 (front). */
  facings: Record<PerformerId, number>
  forms: Form[]
  moves: Move[]
  props: Record<Id, PropPlacement>
  notes: TextNote[]
  /** A subset sits between two numbered sets and prints smaller. */
  subset?: boolean
  /** Free pencil marks over the field: storyboard ideas and reminders. */
  ink?: InkStroke[]
}

export interface InkStroke { color: string; width: number; points: Pt[] }

// ───────────────────────── Music

export interface Music {
  title: string
  composer: string
  /** File in the package's media folder. */
  audioId?: Id
  audioName?: string
  /**
   * Known (count, second) pairs, sorted. Between anchors time runs evenly and `tempo` is not used. A single anchor
   * slides the tempo list along the recording; with none, count 0 is second 0.
   */
  anchors: { count: number; time: number }[]
  /** Tempo changes, sorted by count; the first is at count 0. `ramp` slides to the next event. */
  tempo: { count: number; bpm: number; ramp?: boolean }[]
  /** Metre changes, sorted by count; the first is at count 0. */
  meters: { count: number; beats: number; unit: number; measure: number }[]
  marks: { count: number; label: string }[]
}

// ───────────────────────── Show

export interface Limits {
  /** Biggest comfortable step forwards, as steps-to-5 (6 = six steps per five yards). */
  minStepsToFive: number
  /** Same, moving backwards or sideways to the facing. */
  minStepsToFiveBack: number
  /** Closest two people may pass, in steps. */
  clearance: number
  /** Checks the writer has answered "I meant this" to: a problem's key, a note's key, or a whole kind of note. */
  quiet?: string[]
}

/** A printed or sent version, kept so later edits can be compared with what students already hold. */
export interface Revision {
  id: Id
  name: string
  date: string
  /** The field its dots were described on: the same spot reads differently on another one. */
  field: FieldSpec
  sets: DrillSet[]
  performers: Performer[]
}

export interface Uniform {
  jacket: string
  trousers: string
  accent: string
  hat: string
  plume: string
  /** Guard uniform and silk colours. */
  guard: string
  silk: string
  hatStyle: 'shako' | 'aussie' | 'cap' | 'none'
}

export interface Show {
  format: 'drill-show'
  version: number
  id: Id
  title: string
  ensemble: string
  season: string
  designer: string
  field: FieldSpec
  sections: Section[]
  performers: Performer[]
  props: PropDef[]
  sets: DrillSet[]
  music: Music
  uniform: Uniform
  limits: Limits
  revisions: Revision[]
  notes: string
}

/** Binary attachments kept beside show.json in the package: audio, prop images. */
export type Media = Record<Id, { name: string; type: string; data: Uint8Array }>
