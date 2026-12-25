/** Opening sets for a new show: a band already standing somewhere sensible, on forms that can be pulled around. */
import { newShow, SECTION_LIBRARY } from './create'
import { formSpots } from './forms'
import { dist } from './geometry'
import { addForm, addPerformers, addSection, addSet, setPositions } from './ops'
import type { FieldPresetId, FieldSpec, Form, Id, PerformerId, Pt, Section, Show } from './types'

export type Picture = 'block' | 'front' | 'arcs' | 'staged'

export const PICTURES: { id: Picture; name: string; hint: string }[] = [
  { id: 'block', name: 'Block', hint: 'Everyone in ranks and files around the 50' },
  { id: 'front', name: 'Company front', hint: 'Long lines across the field' },
  { id: 'arcs', name: 'Arcs', hint: 'Curves around the 50, facing the drum major' },
  { id: 'staged', name: 'Staged', hint: 'Small groups spread out behind the front sideline' },
]

/** People per section, by the codes in SECTION_LIBRARY. */
export type Instrumentation = Record<string, number>

export interface BandPreset { id: string; name: string; counts: Instrumentation; field?: Exclude<FieldPresetId, 'custom'>; picture?: Picture }

export const BANDS: BandPreset[] = [
  { id: 'small', name: 'Small band', counts: { F: 3, C: 3, A: 3, T: 4, M: 1, B: 3, E: 1, U: 1, S: 2, Q: 1, D: 1, G: 4, DM: 1 } },
  { id: 'medium', name: 'Medium band', counts: { F: 8, C: 9, A: 6, X: 3, T: 9, M: 5, B: 6, E: 4, U: 4, S: 3, Q: 1, D: 4, G: 9, DM: 1 } },
  { id: 'large', name: 'Large band', counts: { P: 2, F: 14, C: 18, A: 10, X: 6, R: 2, T: 20, M: 10, B: 12, E: 8, U: 8, S: 8, Q: 4, D: 5, G: 21, DM: 2 } },
  { id: 'indoor', name: 'Indoor drumline', counts: { S: 8, Q: 4, D: 5, Y: 6 }, field: 'floor', picture: 'front' },
  { id: 'guard', name: 'Winter guard', counts: { G: 18 }, field: 'floor', picture: 'staged' },
]

export const headcount = (counts: Instrumentation): number => Object.values(counts).reduce((n, c) => n + c, 0)

/** Low voices stand in the middle where they carry the sound; upper winds spread toward the ends. */
const VOICE = ['U', 'E', 'B', 'R', 'M', 'T', 'X', 'A', 'C', 'F', 'P']
const voiceOf = (s: Section): number => {
  const k = VOICE.indexOf(s.code)
  return k >= 0 ? k : s.family === 'brass' ? 4.5 : s.family === 'woodwind' ? 7.5 : 6.5
}

type Shape = Omit<Form, 'id' | 'slots'> & { slots: (true | null)[] }
interface Placed { shape: Shape; spots: Pt[] }

const shape = (kind: Form['kind'], points: Pt[], n: number, over: Partial<Shape> = {}): Placed => {
  const s: Shape = { kind, points, slots: new Array<true>(n).fill(true), spacing: 'fit', interval: 2, ...over }
  const spots = formSpots({ ...s, id: '', slots: s.slots.map((x) => (x ? 'x' : null)) }).filter((_, i) => s.slots[i])
  return { shape: s, spots }
}
const line = (cx: number, y: number, n: number, gap: number): Placed => {
  const half = ((n - 1) * gap) / 2
  // One person has no line to stand on, but a form needs a direction.
  return shape('line', [{ x: cx - Math.max(half, 1), y }, { x: cx + Math.max(half, 1), y }], n, { interval: gap })
}
/** Part of a circle about (0, cy), centred `turn` radians from straight upfield. */
const arc = (cy: number, radius: number, n: number, gap: number, turn = 0): Placed => {
  const a = Math.max(0.02, ((n - 1) * gap) / (2 * radius))
  const at = (t: number): Pt => ({ x: radius * Math.sin(turn + t), y: cy + radius * Math.cos(turn + t) })
  if (n < 3) return shape('line', [at(-a), at(a)], n, { interval: gap })
  return shape('arc', [at(-a), at(0), at(a)], n, { interval: gap })
}

/** Ranks and files, with the last rank centred when it is short. */
function block(n: number, gap: number, front: number, wide = 2.2): Placed {
  const files = Math.max(1, Math.min(n, Math.round(Math.sqrt(n * wide))))
  const rows = Math.ceil(n / files)
  const last = n - (rows - 1) * files
  const pad = Math.floor((files - last) / 2)
  const slots: (true | null)[] = [...new Array<true>(n - last).fill(true), ...new Array<null>(rows > 1 ? pad : 0).fill(null), ...new Array<true>(last).fill(true)]
  const half = ((files - 1) * gap) / 2
  return shape('block', [{ x: -Math.max(half, 0.5), y: front }, { x: Math.max(half, 0.5), y: front }], n, { files, fileGap: gap, rowGap: gap, slots })
}

interface Room { field: FieldSpec; /** 1 = normal spacing; smaller squeezes everyone together to fit. */ tight: number }

/** Rows of an amphitheatre: same angle for each, so every row is a little longer than the one in front. */
function arcPlan(n: number, base: number, room: Room): { cy: number; radii: number[]; outer: number } {
  const rows = Math.max(1, Math.min(6, Math.round(Math.sqrt(n / 11))))
  const spread = 1.9
  const step = Math.max(2.5, 4 * room.tight)
  const first = Math.max(6, (n * base * room.tight) / (rows * spread) - ((rows - 1) * step) / 2)
  const radii = Array.from({ length: rows }, (_, k) => first + k * step)
  return { cy: (room.field.kind === 'floor' ? 4 : 12) - first * Math.cos(spread / 2), radii, outer: radii.at(-1)! }
}

function mainShapes(picture: Picture, n: number, base: number, room: Room): Placed[] {
  const gap = base * room.tight
  const { field } = room
  const usable = field.width * (field.kind === 'floor' ? 0.8 : 0.62)
  const front = field.kind === 'floor' ? 7 * room.tight : 24
  if (!n) return []
  if (picture === 'block' || n < 3) return [block(n, gap, front)]
  if (picture === 'front') {
    const ranks = Math.max(1, Math.ceil(((n - 1) * gap) / usable))
    return Array.from({ length: ranks }, (_, k) => line(0, front + k * Math.max(2.5, 4 * room.tight), Math.floor((n + ranks - 1 - k) / ranks), gap))
  }
  const { cy, radii } = arcPlan(n, base, room)
  const total = radii.reduce((a, b) => a + b, 0)
  let left = n
  const counts = radii.map((r, k) => {
    const take = k === radii.length - 1 ? left : Math.min(left, Math.round((n * r) / total))
    left -= take
    return take
  })
  return radii.map((r, k) => arc(cy, r, counts[k]!, gap)).filter((p) => p.spots.length)
}

/** How badly a spot suits a low voice: far from the middle, or close to the front. */
const outward = (p: Pt, all: Pt[], picture: Picture): number => {
  const wide = Math.max(1, ...all.map((q) => Math.abs(q.x)))
  const [near, far] = [Math.min(...all.map((q) => q.y)), Math.max(...all.map((q) => q.y))]
  const depth = far > near ? (far - p.y) / (far - near) : 0
  return Math.abs(p.x) / wide + (picture === 'arcs' ? depth * 0.55 : depth * 0.001)
}

// ───────────────────────── Scattered groups

interface Pod { parts: { placed: Placed; section: Section }[]; radius: number; want: Pt; at: Pt }

/** Small wedges, arcs and diamonds, a few people each. */
function podShape(k: number, n: number, gap: number): Placed {
  if (n < 3) return line(0, 0, n, gap)
  if (k % 3 === 1) return arc(-gap * n * 0.5, gap * n * 0.5, n, gap)
  return block(n, gap, 0, n > 5 ? 1.7 : 1.2)
}

const shifted = (p: Placed, dx: number, dy: number): Placed => {
  const move = (q: Pt): Pt => ({ x: q.x + dx, y: q.y + dy })
  return { shape: { ...p.shape, points: p.shape.points.map(move) }, spots: p.spots.map(move) }
}

function podsFor(groups: { section: Section; count: number }[], together: boolean, room: Room): { placed: Placed; section: Section }[] {
  const { field, tight } = room
  const floor = field.kind === 'floor'
  const width = field.width / 2 - (floor ? 3 : 16)
  const [front, back] = floor ? [4, field.depth - 3] : [6, field.depth * 0.56]
  const list: Pod[] = []
  let k = 0
  const gap = 2.5 * tight
  const add = (parts: Pod['parts'], want: Pt): void => {
    const all = parts.flatMap((p) => p.placed.spots)
    const cx = all.reduce((n, p) => n + p.x, 0) / all.length
    const cy = all.reduce((n, p) => n + p.y, 0) / all.length
    const centred = parts.map((p) => ({ ...p, placed: shifted(p.placed, -cx, -cy) }))
    const radius = Math.max(1, ...all.map((p) => Math.hypot(p.x - cx, p.y - cy))) + 1.6 * tight
    list.push({ parts: centred, radius, want, at: { ...want } })
  }
  const drums = groups.filter((g) => g.section.family === 'percussion').sort((a, b) => rankOf(a.section) - rankOf(b.section))
  const rest = groups.filter((g) => g.section.family !== 'percussion').sort((a, b) => voiceOf(a.section) - voiceOf(b.section))
  // With a band around it the battery stays in one piece, so it can listen to itself.
  if (together && drums.length) add(drums.map((g, i) => ({ section: g.section, placed: line(0, i * 3 * tight, g.count, gap) })), { x: 0, y: back - 4 })
  else drums.forEach((g, i) => add([{ section: g.section, placed: line(0, 0, g.count, gap) }], { x: (i % 2 ? 1 : -1) * width * 0.4, y: front + ((back - front) * (i + 0.5)) / drums.length }))
  const total = rest.reduce((n, g) => n + g.count, 0)
  let before = 0
  for (const g of rest) {
    const pieces = Math.max(1, Math.round(g.count / 6))
    for (let i = 0; i < pieces; i++) {
      const n = Math.floor((g.count + pieces - 1 - i) / pieces)
      // Out from the middle as the voices rise, one side then the other, at three depths.
      const out = (before + (i * g.count) / pieces) / Math.max(1, total)
      add([{ section: g.section, placed: podShape(k, n, gap) }], { x: (k % 2 ? 1 : -1) * width * (0.12 + 0.8 * out), y: front + (back - front) * [0.35, 0.72, 0.12][Math.floor(k / 2) % 3]! })
      k++
    }
    before += g.count
  }
  // Groups push each other apart until everyone has room, then settle on whole steps.
  for (let round = 0; round < 260; round++) {
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i]!
        const b = list[j]!
        const dx = b.at.x - a.at.x || 0.01 * (j - i)
        const dy = b.at.y - a.at.y || 0.01
        const d = Math.hypot(dx, dy)
        const need = a.radius + b.radius
        if (d >= need) continue
        const push = (need - d) / 2 / d
        a.at = { x: a.at.x - dx * push, y: a.at.y - dy * push }
        b.at = { x: b.at.x + dx * push, y: b.at.y + dy * push }
      }
    for (const p of list) {
      const pull = round < 200 ? 0.02 : 0
      const x = p.at.x + (p.want.x - p.at.x) * pull
      const y = p.at.y + (p.want.y - p.at.y) * pull
      const spots = p.parts.flatMap((q) => q.placed.spots)
      const xs = spots.map((s) => Math.abs(s.x))
      const ys = spots.map((s) => s.y)
      p.at = { x: Math.max(-width + Math.max(...xs), Math.min(width - Math.max(...xs), x)), y: Math.max(front - Math.min(...ys), Math.min(back - Math.max(...ys), y)) }
    }
  }
  return list.flatMap((p) => p.parts.map((q) => ({ section: q.section, placed: shifted(q.placed, Math.round(p.at.x), Math.round(p.at.y)) })))
}

/** Singles in the biggest open spaces: how a guard frames everyone else. */
function scatter(n: number, taken: Pt[], room: Room): Pt[] {
  const { field } = room
  const floor = field.kind === 'floor'
  const width = field.width / 2 - (floor ? 3 : 14)
  const [front, back] = floor ? [3, field.depth - 3] : [4, field.depth * 0.6]
  const grid: Pt[] = []
  for (let x = -Math.floor(width / 2) * 2; x <= width; x += 2) for (let y = front; y <= back; y += 2) grid.push({ x, y })
  // The edge pushes back too. Otherwise the farthest open spots are always along the sidelines, in a row.
  const free = grid.map((g) => Math.min(2 + 1.7 * Math.min(width - Math.abs(g.x), g.y - front, back - g.y), ...taken.map((t) => dist(t, g))))
  const out: Pt[] = []
  for (let i = 0; i < n; i++) {
    const p = grid[free.indexOf(Math.max(...free))]!
    out.push(p)
    grid.forEach((g, k) => (free[k] = Math.min(free[k]!, dist(g, p))))
  }
  return out
}

// ───────────────────────── Putting it together

export interface StartOptions {
  title: string
  ensemble: string
  field: FieldSpec
  bpm: number
  /** Sections in roster order with how many people each, and their names when known. */
  sections: { section: Omit<Section, 'id'>; count: number; names?: string[] }[]
  picture: Picture
  /** Including the opening set. */
  sets: number
  countsPerSet: number
}

/** Sections for a set of counts, in score order. */
export const sectionsFrom = (counts: Instrumentation): StartOptions['sections'] =>
  SECTION_LIBRARY.filter((s) => (counts[s.code] ?? 0) > 0).map((section) => ({ section, count: counts[section.code]! }))

export function startShow(opts: StartOptions): Show {
  let show = newShow({ title: opts.title.trim() || 'Untitled show', ensemble: opts.ensemble.trim(), field: opts.field })
  show = { ...show, music: { ...show.music, tempo: [{ count: 0, bpm: opts.bpm }] } }
  const members = new Map<Id, PerformerId[]>()
  for (const { section, count, names } of opts.sections) {
    if (!count) continue
    show = addSection(show, section)
    const id = show.sections.at(-1)!.id
    const r = addPerformers(show, id, count, { x: 0, y: 0 }, names)
    show = r.show
    members.set(id, r.ids)
  }
  // Wide open first, then closer and closer until everyone fits.
  for (const tight of [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.42]) {
    const next = arrange(show, members, opts.picture, { field: opts.field, tight })
    if (fits(next) || tight === 0.42) {
      show = next
      break
    }
  }
  for (let i = 1; i < opts.sets; i++) show = addSet(show, i - 1, opts.countsPerSet)
  return show
}

function fits(show: Show): boolean {
  const { field } = show
  const pts = Object.values(show.sets[0]!.positions)
  const edge = field.width / 2 - (field.kind === 'floor' ? 1 : 2)
  if (pts.some((p) => Math.abs(p.x) > edge || p.y < 0 || p.y > field.depth - 1)) return false
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) if (Math.abs(pts[i]!.x - pts[j]!.x) < 1 && dist(pts[i]!, pts[j]!) < 0.99) return false
  return true
}

function arrange(base: Show, members: Map<Id, PerformerId[]>, picture: Picture, room: Room): Show {
  let show = base
  const groups = base.sections.map((section) => ({ section, ids: members.get(section.id) ?? [], count: members.get(section.id)?.length ?? 0 }))
  const of = (test: (s: Section) => boolean): typeof groups => groups.filter((g) => test(g.section) && g.count)
  const winds = of((s) => s.family === 'brass' || s.family === 'woodwind' || s.family === 'other')
  const drums = of((s) => s.family === 'percussion')
  const guard = of((s) => s.family === 'guard')
  const leads = of((s) => s.family === 'lead')
  const { field, tight } = room
  const floor = field.kind === 'floor'
  let forms = 0
  const stand = (p: Placed, ids: PerformerId[]): void => {
    let i = 0
    const slots = p.shape.slots.map((s) => (s ? ids[i++]! : null))
    show = addForm(show, 0, { ...p.shape, slots, id: `start_${forms++}` })
  }
  const taken: Pt[] = []
  const claim = (list: Placed[]): void => list.forEach((p) => taken.push(...p.spots))

  // The biggest family present carries the picture: winds, or the battery, or a guard on its own.
  const main = winds.length ? winds : drums.length ? drums : guard
  const size = main.reduce((n, g) => n + g.count, 0)

  if (picture === 'staged' && main !== guard) {
    const pods = podsFor(winds.length ? [...winds, ...drums] : drums, winds.length > 0, room)
    const queue = new Map(groups.map((g) => [g.section.id, g.ids.slice()]))
    for (const pod of pods.sort((a, b) => a.placed.spots[0]!.x - b.placed.spots[0]!.x)) stand(pod.placed, queue.get(pod.section.id)!.splice(0, pod.placed.spots.length))
    claim(pods.map((p) => p.placed))
  } else if (picture === 'staged') {
    // A guard on its own scatters across the whole floor.
    const spots = scatter(size, [], room).sort((a, b) => a.x - b.x || a.y - b.y)
    show = setPositions(show, 0, Object.fromEntries(main.flatMap((g) => g.ids).map((id, i) => [id, spots[i]!])))
    taken.push(...spots)
  } else {
    const placed = mainShapes(picture, size, main === winds ? 2 : main === drums ? 3 : 5, room)
    const spots = placed.flatMap((p, f) => p.spots.map((at, i) => ({ at, f, i })))
    const all = spots.map((s) => s.at)
    const seats = [...spots].sort((a, b) => outward(a.at, all, picture) - outward(b.at, all, picture) || a.at.x - b.at.x || a.at.y - b.at.y)
    const who = new Map<string, PerformerId>()
    let at = 0
    for (const g of [...main].sort((a, b) => voiceOf(a.section) - voiceOf(b.section))) {
      // Numbers run from side 1 to side 2, so T1 is easy to find.
      const mine = seats.slice(at, at + g.count).sort((a, b) => a.at.x - b.at.x || a.at.y - b.at.y)
      mine.forEach((s, i) => who.set(`${s.f}:${s.i}`, g.ids[i]!))
      at += g.count
    }
    placed.forEach((p, f) => stand(p, p.spots.map((_, i) => who.get(`${f}:${i}`)!)))
    claim(placed)
  }

  const step = Math.max(2.5, 5 * tight)
  // In arcs, the battery and guard curve around the same centre as everyone else.
  const curve = picture === 'arcs' && size > 2 ? arcPlan(size, main === winds ? 2 : main === drums ? 3 : 5, room) : null
  const reachX = (): number => Math.max(0, ...taken.map((p) => Math.abs(p.x)))
  if (main !== drums && drums.length && picture !== 'staged') {
    // The battery centres behind the winds, one line per drum, snares in the middle.
    const order = [...drums].sort((a, b) => rankOf(a.section) - rankOf(b.section))
    const lines: { g: (typeof drums)[number]; width: number; gap: number }[] = order.map((g) => {
      const gap = (['snare', 'cymbals'].includes(g.section.equipment) ? 2 : 3) * tight
      return { g, gap, width: (g.count - 1) * gap }
    })
    const between = 4 * tight
    const total = lines.reduce((w, l) => w + l.width, 0) + between * (lines.length - 1)
    const y = Math.max(...taken.map((p) => p.y)) + step
    let x = -total / 2
    const made = lines.map((l) => {
      const middle = x + l.width / 2
      const p = curve ? arc(curve.cy, curve.outer + step, l.g.count, l.gap, middle / (curve.outer + step)) : line(middle, y, l.g.count, l.gap)
      x += l.width + between
      return { p, ids: l.g.ids }
    })
    made.forEach(({ p, ids }) => stand(p, ids))
    claim(made.map((m) => m.p))
  }

  if (main !== guard && guard.length) {
    const ids = guard.flatMap((g) => g.ids)
    if (picture === 'staged') {
      const spots = scatter(ids.length, taken, room).sort((a, b) => a.x - b.x || a.y - b.y)
      show = setPositions(show, 0, Object.fromEntries(ids.map((id, i) => [id, spots[i]!])))
      taken.push(...spots)
    } else if (picture === 'arcs' && ids.length > 2) {
      const radius = curve!.outer + step * (drums.length ? 2.2 : 1.4)
      const p = arc(curve!.cy, radius, ids.length, Math.min(8, (radius * 2) / (ids.length - 1)))
      stand(p, ids)
      claim([p])
    } else {
      // Half on each side, in files that frame the picture.
      const half = Math.ceil(ids.length / 2)
      const ys = taken.map((p) => p.y)
      const [near, far] = [Math.min(...ys), Math.max(...ys)]
      const gap = Math.max(3 * tight, Math.min(6, (far - near + 8) / Math.max(1, half - 1)))
      const x = reachX() + (floor ? 4 : 7) * tight
      ;[ids.slice(0, half), ids.slice(half)].forEach((side, k) => {
        if (!side.length) return
        const s = k ? 1 : -1
        const start = Math.max(3, (near + far) / 2 - ((side.length - 1) * gap) / 2)
        const p = shape('line', [{ x: s * x, y: start }, { x: s * (x + (side.length - 1) * gap * 0.35), y: start + Math.max(1, (side.length - 1) * gap * 0.94) }], side.length, { interval: gap })
        stand(p, side)
        claim([p])
      })
    }
  }

  // Drum majors stand at the front sideline: the middle first, then out toward each side.
  const heads = leads.flatMap((g) => g.ids)
  if (heads.length) {
    const out = field.width * 0.2
    const spots = heads.map((_, i): Pt => ({ x: heads.length % 2 && !i ? 0 : (i % 2 === (heads.length % 2) ? -1 : 1) * out * Math.ceil((i + (heads.length % 2 ? 0 : 1)) / 2), y: 1 }))
    const free = spots.map((s) => {
      let p = s
      while (taken.some((t) => dist(t, p) < 2) && Math.abs(p.x) < field.width / 2 - 2) p = { x: p.x + 2, y: p.y }
      taken.push(p)
      return p
    })
    show = setPositions(show, 0, Object.fromEntries(heads.map((id, i) => [id, free[i]!])))
  }
  return show
}

const rankOf = (s: Section): number => ({ tenors: 0, snare: 1, bass: 2, cymbals: 3 })[s.equipment as 'snare'] ?? 4
