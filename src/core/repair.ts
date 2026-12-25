/**
 * Makes any saved show safe to open: one from an older version, one edited by hand, one another program wrote. What is
 * missing gets the value a new show would have, and what cannot be drawn is left out, so nothing later has to ask.
 */
import { emptySet, newShow } from './create'
import { FORM_LABELS } from './forms'
import type { DrillSet, Form, FormKind, Move, Performer, PerformerId, PropDef, PropPlacement, Pt, Revision, Section, Show } from './types'

type Loose = Record<string, unknown>
const obj = (v: unknown): Loose => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Loose) : {})
const list = (v: unknown): Loose[] => (Array.isArray(v) ? v.filter((x): x is Loose => !!x && typeof x === 'object') : [])
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const num = (v: unknown, or: number): number => (isNum(v) ? v : or)
const text = (v: unknown, or = ''): string => (typeof v === 'string' ? v : or)
const isPt = (v: unknown): v is Pt => isNum(obj(v).x) && isNum(obj(v).y)
const pts = (v: unknown): Pt[] => (Array.isArray(v) ? v : []).filter(isPt)

/** Keeps what `like` knows how to use: a value of another type is as good as missing. */
function filled<T extends object>(v: unknown, like: T): T {
  const from = obj(v)
  const out: Loose = { ...from }
  for (const [key, usual] of Object.entries(like)) {
    const have = from[key]
    const fits = Array.isArray(usual) ? Array.isArray(have) : typeof usual === 'number' ? isNum(have) : typeof have === typeof usual && have !== null
    if (!fits) out[key] = usual
  }
  return out as T
}

/** How many handles each shape needs before it can be drawn. */
const HANDLES: Partial<Record<FormKind, number>> = { arc: 3, ellipse: 3 }

function repairForm(raw: Loose, known: ReadonlySet<PerformerId>): Form[] {
  const kind = raw.kind as FormKind
  const points = pts(raw.points)
  const slots = (Array.isArray(raw.slots) ? raw.slots : []).flatMap((s): (PerformerId | null)[] => (s === null ? [null] : typeof s === 'string' && known.has(s) ? [s] : []))
  if (!(kind in FORM_LABELS) || points.length < (HANDLES[kind] ?? 2) || !slots.some(Boolean)) return []
  return [{ ...(raw as unknown as Form), id: text(raw.id, 'form'), points, slots, spacing: raw.spacing === 'interval' ? 'interval' : 'fit', interval: num(raw.interval, 2) }]
}

function repairMove(raw: Loose, known: ReadonlySet<PerformerId>): Move[] {
  const performerIds = (Array.isArray(raw.performerIds) ? raw.performerIds : []).filter((id): id is PerformerId => typeof id === 'string' && known.has(id))
  if (!performerIds.length) return []
  const move = { ...raw, id: text(raw.id, 'move'), performerIds } as unknown as Move
  switch (move.kind) {
    case 'straight':
      return [move]
    case 'curve':
      return isNum(raw.bend) ? [move] : []
    case 'gate':
      return isPt(raw.pivot) && isNum(raw.degrees) ? [move] : []
    case 'follow': {
      const path = pts(raw.path)
      const trail = pts(raw.trail)
      return path.length ? [{ ...move, path, smooth: !!raw.smooth, ...(raw.trail === undefined ? {} : { trail: trail.length > 1 ? trail : undefined }) }] : []
    }
    case 'waypoints': {
      const given = obj(raw.stops)
      return [{ ...move, stops: Object.fromEntries(performerIds.map((id) => [id, list(given[id]).filter((s) => isNum(s.count) && isPt(s.at)) as unknown as { count: number; at: Pt }[]])) }]
    }
    default:
      return []
  }
}

function repairSets(raw: unknown, performers: readonly Performer[], propIds: ReadonlySet<string>): DrillSet[] {
  const known = new Set(performers.map((p) => p.id))
  let prev: DrillSet | undefined
  return list(raw).map((set, i) => {
    const spots = obj(set.positions)
    const positions: DrillSet['positions'] = {}
    for (const p of performers) {
      const here = spots[p.id]
      positions[p.id] = isPt(here) ? { x: here.x, y: here.y } : (prev?.positions[p.id] ?? { x: 0, y: 0 })
    }
    const next: DrillSet = {
      ...(set as unknown as DrillSet),
      id: text(set.id, `set_${i}`),
      name: String(set.name ?? i + 1),
      counts: i === 0 ? 0 : Math.max(1, Math.round(num(set.counts, 8))),
      hold: Math.max(0, Math.round(num(set.hold, 0))),
      positions,
      facings: Object.fromEntries(Object.entries(obj(set.facings)).filter((e): e is [string, number] => known.has(e[0]) && isNum(e[1]))),
      forms: list(set.forms).flatMap((f) => repairForm(f, known)),
      moves: i === 0 ? [] : list(set.moves).flatMap((m) => repairMove(m, known)),
      props: Object.fromEntries(Object.entries(obj(set.props)).filter((e): e is [string, PropPlacement] => propIds.has(e[0]) && isPt(e[1])).map(([id, at]) => [id, { ...at, rotation: num(at.rotation, 0) }])),
      notes: list(set.notes).map((n, k) => ({ ...n, id: text(n.id, `note_${k}`), audience: text(n.audience, 'all'), text: text(n.text) })),
      ink: list(set.ink).map((s) => ({ color: text(s.color, '#000000'), width: num(s.width, 2), points: pts(s.points) })),
    }
    prev = next
    return next
  })
}

/** The show in this file with everything it needs, or null when it holds no show at all. */
export function repairShow(raw: unknown): Show | null {
  const s = obj(raw)
  if (s.format !== 'drill-show' || !Array.isArray(s.sets) || !Array.isArray(s.performers)) return null
  const blank = newShow()
  const field = filled(s.field, blank.field)
  field.hashes = list(field.hashes).filter((h) => isNum(h.y)).map((h) => ({ name: text(h.name, 'hash'), short: text(h.short, 'H'), y: h.y as number }))

  const sections = list(s.sections).map((x, i): Section =>
    ({ ...filled(x, { name: 'Section', code: 'X', family: 'other', color: '#5f6d65', symbol: 'circle', equipment: 'none' }), id: text(x.id, `sec_${i}`) }) as Section)
  const sectionIds = new Set(sections.map((x) => x.id))
  const performers = list(s.performers)
    .filter((p) => typeof p.id === 'string')
    .map((p, i): Performer => ({ ...(p as unknown as Performer), number: num(p.number, i + 1), sectionId: text(p.sectionId) }))
  if (performers.some((p) => !sectionIds.has(p.sectionId))) {
    sections.push({ id: 'sec_lost', name: 'No section', code: 'N', family: 'other', color: '#5f6d65', symbol: 'circle', equipment: 'none' })
    for (const p of performers) if (!sectionIds.has(p.sectionId)) p.sectionId = 'sec_lost'
  }

  const props = list(s.props)
    .filter((p) => typeof p.id === 'string')
    .map((p) => filled(p, { name: 'Prop', shape: 'rect', width: 4, depth: 4, height: 4, color: '#8a8f98', walkable: false }) as unknown as PropDef)
  const propIds = new Set(props.map((p) => p.id))
  const sets = repairSets(s.sets, performers, propIds)

  const music = filled(s.music, blank.music)
  const events = <T extends { count: number }>(v: T[], ok: (e: T) => boolean, first: T[]): T[] => {
    const kept = (list(v) as unknown as T[]).filter((e) => isNum(e.count) && ok(e))
    return kept.length ? kept : first
  }
  return {
    ...(s as unknown as Show),
    ...filled(s, { id: blank.id, title: blank.title, ensemble: '', season: '', designer: '', notes: '' }),
    field, sections, performers, props,
    sets: sets.length ? sets : [{ ...emptySet('1', 0), positions: Object.fromEntries(performers.map((p, i) => [p.id, { x: (i % 20) * 2 - 19, y: 20 + 2 * Math.floor(i / 20) }])) }],
    music: {
      ...music,
      anchors: events(music.anchors, (a) => isNum(a.time), []),
      tempo: events(music.tempo, (t) => isNum(t.bpm) && t.bpm > 0, blank.music.tempo),
      meters: events(music.meters, (m) => isNum(m.beats) && m.beats > 0 && isNum(m.unit) && isNum(m.measure), blank.music.meters),
      marks: events(music.marks, (m) => typeof m.label === 'string', []),
    },
    uniform: filled(s.uniform, blank.uniform),
    limits: filled(s.limits, blank.limits),
    revisions: list(s.revisions).map((r, i): Revision => {
      const people = list(r.performers).filter((p) => typeof p.id === 'string') as unknown as Performer[]
      return { ...(r as unknown as Revision), id: text(r.id, `rev_${i}`), name: text(r.name, 'Version'), date: text(r.date, new Date(0).toISOString()), field: r.field ? filled(r.field, blank.field) : field, performers: people, sets: repairSets(r.sets, people, propIds) }
    }),
  }
}
