/**
 * Development only: opens the stands view on a made-up show so it can be looked at and timed without the app.
 * Options go in the address: ?people=300&camera=box&mood=night&count=20&field=highSchool&hat=shako&play=1
 */
import { SECTION_LIBRARY, newShow } from '@core/create'
import { FIELD_PRESETS } from '@core/field'
import { newId } from '@core/ids'
import { compileShow } from '@core/motion'
import * as ops from '@core/ops'
import type { Equipment, Form, FormKind, Media, PerformerId, Pt, Show, Uniform } from '@core/types'
import { StandsEngine, type CameraPreset, type Mood } from './StandsEngine'

const query = new URLSearchParams(location.search)
const people = Number(query.get('people') ?? 120)
const fieldId = (query.get('field') ?? 'highSchool') as keyof typeof FIELD_PRESETS

/** A believable band: how many of each out of every hundred. */
const MIX: [string, number][] = [
  ['Flute', 10], ['Clarinet', 11], ['Alto sax', 8], ['Trumpet', 14], ['Mellophone', 7], ['Trombone', 9], ['Baritone', 8], ['Sousaphone', 6],
  ['Snare', 5], ['Tenors', 2], ['Bass drum', 4], ['Cymbals', 3], ['Color guard', 12], ['Drum major', 1],
]

/** One of everything, side by side. */
function lineup(): Show {
  let show = newShow({ title: 'Lineup', ensemble: 'Lakeview' })
  show = { ...show, uniform: { ...show.uniform, hatStyle: (query.get('hat') ?? 'shako') as Uniform['hatStyle'] } }
  const kinds: Equipment[] = ['flute', 'clarinet', 'sax', 'trumpet', 'mellophone', 'trombone', 'baritone', 'tuba', 'sousaphone', 'snare', 'tenors', 'bass', 'cymbals', 'flag', 'rifle', 'sabre', 'mace', 'none']
  kinds.forEach((equipment, i) => {
    const family = i > 12 && i < 16 ? 'guard' : i === 16 ? 'lead' : 'other'
    show = ops.addSection(show, { name: equipment, code: 'X', family, color: '#c8362b', symbol: 'circle', equipment })
    show = ops.addPerformers(show, show.sections.at(-1)!.id, 1, { x: (i % 9) * 3 - 12, y: 30 + Math.floor(i / 9) * 8 }).show
  })
  show = ops.addSet(show, 0, 16)
  const all = show.performers.map((p) => p.id)
  show = ops.transformSelection(show, 1, all, (p) => ({ x: p.x, y: p.y - 14 }))
  if (query.get('back')) show = ops.setFacing(show, 0, all, 180, true)
  if (query.get('slide')) show = ops.setFacing(show, 0, all, 90, true)
  return show
}

function build(): Show {
  if (query.get('lineup')) return lineup()
  const field = FIELD_PRESETS[fieldId]
  let show = newShow({ title: 'Harness', ensemble: 'Lakeview', field })
  show = { ...show, uniform: { ...show.uniform, hatStyle: (query.get('hat') ?? 'shako') as Uniform['hatStyle'], ...(query.get('jacket') ? { jacket: `#${query.get('jacket')}` } : {}) } }
  const groups = new Map<string, PerformerId[]>()
  const total = MIX.reduce((n, [, k]) => n + k, 0)
  const add = (name: string, n: number, over: { equipment?: Equipment; name?: string } = {}): void => {
    const section = { ...SECTION_LIBRARY.find((s) => s.name === name)!, ...over }
    show = ops.addSection(show, section)
    const made = ops.addPerformers(show, show.sections.at(-1)!.id, n)
    show = made.show
    groups.set(over.name ?? name, made.ids)
  }
  for (const [name, share] of MIX) add(name, Math.max(1, Math.round((share / total) * people)))
  const extra = Math.max(1, Math.round(people * 0.02))
  add('Color guard', extra, { equipment: 'rifle', name: 'Rifles' })
  add('Color guard', extra, { equipment: 'sabre', name: 'Sabres' })

  const indoors = field.kind === 'floor'
  const mid = field.depth / 2
  const form = (index: number, kind: FormKind, points: Pt[], ids: PerformerId[], more: Partial<Form> = {}): void => {
    show = ops.addForm(show, index, { id: newId('form'), kind, points, slots: ids, spacing: 'fit', interval: 2, ...more })
  }
  const of = (...names: string[]): PerformerId[] => names.flatMap((n) => groups.get(n) ?? [])
  const winds = of('Trumpet', 'Mellophone', 'Trombone', 'Baritone')
  const reeds = of('Flute', 'Clarinet', 'Alto sax')
  const drums = of('Snare', 'Tenors', 'Bass drum', 'Cymbals')
  const guard = of('Color guard', 'Rifles', 'Sabres')
  const tubas = of('Sousaphone')
  const [w, k] = indoors ? [20, 0.55] : [34 + people * 0.09, 1]
  const shapes = (i: number, flip: 1 | -1, lift: number): void => {
    form(i, 'arc', [{ x: -w * flip, y: mid + 14 * k }, { x: 0, y: mid - (10 + lift) * k }, { x: w * flip, y: mid + 14 * k }], winds)
    form(i, 'arc', [{ x: -w * 0.86 * flip, y: mid + 19 * k }, { x: 0, y: mid - (4 + lift) * k }, { x: w * 0.86 * flip, y: mid + 19 * k }], reeds)
    form(i, 'line', [{ x: -w * 0.4, y: mid + 13 * k }, { x: w * 0.4, y: mid + 13 * k }], tubas)
    form(i, 'line', [{ x: -w * 0.68, y: mid + 23 * k }, { x: w * 0.68, y: mid + 23 * k }], drums)
    form(i, 'curve', [{ x: -w * 1.15 * flip, y: mid - 8 * k }, { x: -w * 0.4 * flip, y: mid - 18 * k }, { x: w * 0.4 * flip, y: mid - 14 * k }, { x: w * 1.15 * flip, y: mid - 20 * k }], guard)
  }
  shapes(0, 1, 0)
  show = ops.setPositions(show, 0, Object.fromEntries(of('Drum major').map((id, i) => [id, { x: i * 6, y: indoors ? 1 : -2.9 / 0.5715 }])))

  show = ops.setFacing(show, 0, of('Drum major'), 180)
  show = ops.addSet(show, 0, 16)
  shapes(1, 1, -7)
  show = ops.addSet(show, 1, 16)
  const files = Math.round(Math.sqrt(winds.length + reeds.length) * 1.7)
  const gap = 2.6 * k + 0.4
  form(2, 'block', [{ x: (-(files - 1) * gap) / 2, y: mid - 14 * k }, { x: ((files - 1) * gap) / 2, y: mid - 14 * k }], [...winds, ...reeds], { files, rowGap: gap, fileGap: gap, staggered: true })
  form(2, 'circle', [{ x: 0, y: mid + 2 }, { x: Math.min(w * 1.1, mid - 7), y: mid + 2 }], guard)
  show = ops.addSet(show, 2, 16)
  show = ops.putMove(show, 3, { id: newId('move'), kind: 'gate', performerIds: [...winds, ...reeds], pivot: { x: 0, y: mid }, degrees: 40 })
  show = ops.addSet(show, 3, 16)
  shapes(4, -1, 5)
  show = ops.addProp(show, { name: 'Arch panel', shape: 'rect', width: 14 * k, depth: 1.5, height: 6, color: '#e7e2d6', imageId: 'art', walkable: false }, { x: -w * 0.9, y: mid + 26 * k, rotation: 12 }).show
  show = ops.addProp(show, { name: 'Stage', shape: 'ellipse', width: 14 * k, depth: 9 * k, height: 2, color: '#5a1f6e', walkable: true }, { x: w * 0.75, y: mid + 25 * k, rotation: 0 }).show
  return show
}

async function art(): Promise<Media> {
  const c = new OffscreenCanvas(700, 300)
  const g = c.getContext('2d')!
  const sky = g.createLinearGradient(0, 0, 0, 300)
  sky.addColorStop(0, '#20386f')
  sky.addColorStop(1, '#f2c230')
  g.fillStyle = sky
  g.fillRect(0, 0, 700, 300)
  g.fillStyle = '#fff8e0'
  g.beginPath()
  g.arc(350, 200, 70, 0, 7)
  g.fill()
  const data = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer())
  return { art: { name: 'art.png', type: 'image/png', data } }
}

const canvas = document.querySelector('canvas')!
const engine = new StandsEngine(canvas, { preserveDrawingBuffer: query.get('play') !== '1' })
const show = build()
const compiled = compileShow(show)
const buffer = new Float64Array(show.performers.length * 3)
const go = (count: number): void => engine.setFrame(compiled.frame(count, buffer), count)

engine.resize()
engine.setMood((query.get('mood') ?? 'night') as Mood)
engine.setShow(show, await art())
await engine.ready()
go(Number(query.get('count') ?? 20))
const who = query.get('who')
const section = who ? show.sections.find((s) => s.equipment === who || s.name === who)?.id : undefined
const person = show.performers.find((p) => p.sectionId === section)?.id
engine.setCamera((query.get('camera') ?? 'box') as CameraPreset, person)
if (query.get('dots')) engine.setShowDots(true)
if (query.get('select')) engine.setSelection(show.performers.filter((p) => p.sectionId === section).map((p) => p.id))
engine.render()

/** Whole-frame cost with the graphics card made to finish before the clock stops. */
function time(frames: number): { cpu: number; total: number; worst: number } {
  const gl = canvas.getContext('webgl2')!
  const pixel = new Uint8Array(4)
  let [cpu, total, worst] = [0, 0, 0]
  for (let i = 0; i < frames; i++) {
    const t0 = performance.now()
    go(((i * 0.04) % (compiled.total - 1)) + 0.5)
    engine.render()
    const t1 = performance.now()
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
    const t2 = performance.now()
    cpu += t1 - t0
    total += t2 - t0
    worst = Math.max(worst, t2 - t0)
  }
  return { cpu: cpu / frames, total: total / frames, worst }
}

Object.assign(window, { engine, show, compiled, go, time, lookFrom: (x: number, y: number, z: number, tx: number, ty: number, tz: number, fov: number) => {
  const pose = engine.getCamera()
  pose.target.set(tx, ty, tz)
  const [dx, dy, dz] = [x - tx, y - ty, z - tz]
  const distance = Math.hypot(dx, dy, dz)
  engine.setCamera({ target: pose.target, distance, around: Math.atan2(dx, dz), above: Math.asin(dy / distance), fov })
  engine.render()
} })
document.body.dataset.ready = 'yes'

if (query.get('play') === '1') {
  const from = performance.now()
  const beat = (): void => {
    go((((performance.now() - from) / 60000) * 144) % compiled.total)
    requestAnimationFrame(beat)
  }
  beat()
}
