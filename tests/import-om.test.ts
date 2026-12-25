import { gzipSync, strToU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
import { emptySet, newShow, SECTION_LIBRARY } from '@core/create'
import { FIELD_PRESETS } from '@core/field'
import { dist } from '@core/geometry'
import { readOpenMarch } from '@core/import/om'
import { compileShow } from '@core/motion'
import * as ops from '@core/ops'
import type { FieldSpec, Pt, Show } from '@core/types'
import { makeOpenMarch } from '@share/openmarch'
import { makeSheet } from '@share/words'

type Json = Record<string, any>
const T = 480

function area(field: FieldSpec, center = false): Json {
  const from = center ? field.depth / 2 : 0
  const y = (name: string, at: number): Json => ({ name, terseName: name, useAsReference: true, visible: true, stepsFromYOrigin: at - from })
  return {
    yOrigin: center ? 'center' : 'front', inchesPerStep: 22.5, widthFeet: 300, heightFeet: 160, useHashes: true,
    xCheckpoints: [-1, 0, 1].map((k) => ({ name: `${50 - Math.abs(k) * 50} yard line`, terseName: '', useAsReference: true, visible: true, stepsFromCenter: (k * field.width) / 2 })),
    yCheckpoints: [y('front sideline', 0), ...field.hashes.map((h) => y(h.name, h.y)), y('back sideline', field.depth)],
  }
}

/** Two people, three sets of 8 counts. */
const file = (over: Json = {}): Json => ({
  omSchemaVersion: '0.4.0',
  metadata: { createdAtUtc: '2026-01-01T00:00:00Z', info: { title: 'Tide', school: 'North High', author: 'R. Vega', year: '2026' }, performanceArea: area(FIELD_PRESETS.college) },
  performers: [{ id: 1, label: 'T1', section: 'Trumpet', name: 'Ana' }, { id: '2', label: 'B1', section: 'Baritone' }],
  pages: [{ id: 0, name: '1', duration: 0, startBeatIndex: 0 }, { id: 1, name: '2', duration: 4, startBeatIndex: 1 }, { id: 2, name: '2A', duration: 10 / 3, startBeatIndex: 9, isSubset: true }],
  tempoSections: [{ tempo: 120, numberOfBeats: 8 }, { tempo: 144, numberOfBeats: 8 }],
  measures: [{ startBeatIndex: 1, name: 'Measure 5' }, { startBeatIndex: 5, name: 'Measure 6', rehearsalMark: 'B' }, { startBeatIndex: 9, name: 'Measure 7' }],
  coordinates: [
    [1, 0, -8, 20], [1, 1, 0, 20], [1, 2, 0, 28],
    ['2', '0', 8, 40], ['2', '1', 16, 40], ['2', '2', 16, 32],
  ].map(([marcherId, pageId, xSteps, ySteps]) => ({ marcherId, pageId, xSteps, ySteps })),
  ...over,
})
const read = (f: Json): ReturnType<typeof readOpenMarch> => readOpenMarch(strToU8(JSON.stringify(f)))
const where = (show: Show, person: number, count: number): Pt => compileShow(show).at(show.performers[person]!.id, count)
const path = (marcherId: string, startTick: number, from: number[], shapes: Json[], keys: [number, number][]): Json => ({
  marcherId, startTick, endTick: startTick + keys.at(-1)![0], path: { v: 1, from, shapes, keys: keys.map(([tick, u]) => ({ tick, u })) },
})

describe('opening an OpenMarch file', () => {
  it('reads people, sets, tempo, measures and the field', () => {
    const { show, left } = read(file())
    expect(left).toEqual([])
    expect(show).toMatchObject({ title: 'Tide', ensemble: 'North High', designer: 'R. Vega', season: '2026' })
    expect(show.field.preset).toBe('college')
    expect(show.sections.map((s) => [s.name, s.code])).toEqual([['Trumpet', 'T'], ['Baritone', 'B']])
    expect(show.performers.map((p) => [p.number, p.name])).toEqual([[1, 'Ana'], [1, undefined]])
    expect(show.sets.map((s) => [s.name, s.counts, s.subset])).toEqual([['1', 0, false], ['2', 8, false], ['2A', 8, true]])
    expect(show.sets.map((s) => s.positions[show.performers[0]!.id])).toEqual([{ x: -8, y: 20 }, { x: 0, y: 20 }, { x: 0, y: 28 }])
    expect(show.music.tempo).toEqual([{ count: 0, bpm: 120 }, { count: 8, bpm: 144 }])
    expect(show.music.meters).toEqual([{ count: 0, beats: 4, unit: 4, measure: 5 }])
    expect(show.music.marks).toEqual([{ count: 4, label: 'B' }])
  })

  it('reads the compressed form, and an origin in the middle of the field', () => {
    const f = file()
    f.metadata.performanceArea = area(FIELD_PRESETS.highSchool, true)
    const { show } = readOpenMarch(gzipSync(strToU8(JSON.stringify(f))))
    expect(show.field.preset).toBe('highSchool')
    expect(where(show, 0, 0)).toEqual({ x: -8, y: 62 })
  })

  it('takes counts before the first move as a hold, and an old tempo-0 first beat as nothing', () => {
    const f = file({ tempoSections: [{ tempo: 0, numberOfBeats: 1 }, { tempo: 120, numberOfBeats: 20 }] })
    f.pages[1].startBeatIndex = 5
    f.pages[2].startBeatIndex = 13
    f.pages[2].duration = 4
    const { show } = read(f)
    expect(show.sets.map((s) => [s.counts, s.hold])).toEqual([[0, 4], [8, 0], [8, 0]])
    expect(show.music.tempo).toEqual([{ count: 0, bpm: 120 }])
  })

  it('keeps people where they were when a position is missing', () => {
    const f = file()
    f.coordinates = f.coordinates.filter((c: Json) => !(c.marcherId === 1 && c.pageId === 1) && !(c.marcherId === '2' && c.pageId === '0'))
    const { show } = read(f)
    expect(where(show, 0, 8)).toEqual({ x: -8, y: 20 })
    expect(where(show, 1, 0)).toEqual({ x: 16, y: 40 })
  })
})

describe('walking paths', () => {
  const kinds = (show: Show): string[] => show.sets[1]!.moves.map((m) => m.kind)

  it('turns a gentle arc into a curve that bows the same way', () => {
    const { show } = read(file({ exactPaths: [path('1', T, [-8, 20], [{ kind: 'arc', to: [0, 20], bend: 0.125 }], [[0, 0], [8 * T, 1]])] }))
    expect(kinds(show)).toEqual(['curve'])
    expect(where(show, 0, 4).x).toBeCloseTo(-4)
    expect(where(show, 0, 4).y).toBeCloseTo(21, 2)
  })

  it('turns arcs about one point into one gate', () => {
    const half = (id: string, x: number): Json => path(id, T, [x, 20], [{ kind: 'arc', to: [-x, 20], bend: 0.5 }], [[0, 0], [8 * T, 1]])
    const f = file({ exactPaths: [half('1', -8), half('2', -4)] })
    f.coordinates.forEach((c: Json) => {
      const x = String(c.marcherId) === '1' ? 8 : 4
      c.xSteps = String(c.pageId) === '0' ? -x : x
      c.ySteps = 20
    })
    const { show } = read(f)
    expect(show.sets[1]!.moves).toMatchObject([{ kind: 'gate', pivot: { x: 0, y: 20 }, degrees: 180 }])
    expect(show.sets[1]!.moves[0]!.performerIds).toHaveLength(2)
    expect(where(show, 0, 4).y).toBeCloseTo(28)
  })

  it('turns a straight walk that starts late into a delay', () => {
    const { show } = read(file({ exactPaths: [path('1', 3 * T, [-8, 20], [{ kind: 'points', points: [[0, 20]] }], [[0, 0], [4 * T, 1]])] }))
    expect(show.sets[1]!.moves).toMatchObject([{ kind: 'straight', delay: 2, early: 2 }])
  })

  it('turns corners, waits and free curves into stops on the counts', () => {
    const { show } = read(file({ exactPaths: [
      path('1', T, [-8, 20], [{ kind: 'points', points: [[-8, 24], [0, 24], [0, 20]] }], [[0, 0], [2 * T, 1], [4 * T, 1], [6 * T, 2], [8 * T, 3]]),
      path('2', T, [8, 40], [{ kind: 'cubic', c1: [8, 48], c2: [16, 32], to: [16, 40] }], [[0, 0], [8 * T, 1]]),
    ] }))
    expect(kinds(show)).toEqual(['waypoints'])
    expect(where(show, 0, 3)).toEqual({ x: -8, y: 24 })
    expect(where(show, 0, 5)).toEqual({ x: -4, y: 24 })
    expect(where(show, 1, 4).x).toBeCloseTo(12, 1)
    expect(where(show, 1, 4).y).toBeCloseTo(40, 1)
  })

  it('walks straight when a path is damaged, and says so', () => {
    const { show, left } = read(file({ exactPaths: [path('1', T, [-8, 20], [{ kind: 'arc', to: [0, 20], bend: 7 }], [[0, 0], [8 * T, 1]])] }))
    expect(kinds(show)).toEqual([])
    expect(left.join()).toMatch(/1 walking path was damaged/)
  })
})

describe('facing and props', () => {
  it('reads turns, prop places, sizes and hiding', () => {
    const ring = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]
    const { show, left } = read(file({
      facing: [{ marcherId: '1', keys: [{ tick: 9 * T, easeTicks: T, degrees: 450 }] }],
      props: {
        items: [{ id: 'a', label: 'Tarp', fillRgba: 'rgba(40, 90, 160, 0.6)', rings: [{ points: ring }], size: [{ tick: 0, widthSteps: 16, depthSteps: 8 }], facing: [{ tick: 9 * T, easeTicks: 4 * T, degrees: 30 }], visible: [{ tick: 9 * T, visible: false }] }],
        coordinates: ['0', '1', '2'].map((pageId, i) => ({ propId: 'a', pageId, xSteps: i * 4, ySteps: 30 })),
      },
    }))
    const id = show.performers[0]!.id
    expect(show.sets.map((s) => s.facings[id] ?? 0)).toEqual([0, 90, 90])
    expect(show.props).toMatchObject([{ name: 'Tarp', shape: 'rect', width: 16, depth: 8, color: '#285aa0' }])
    expect(show.sets.map((s) => s.props[show.props[0]!.id])).toEqual([{ x: 0, y: 30, rotation: 0 }, { x: 4, y: 30, rotation: -30 }, { x: 8, y: 30, rotation: -30, hidden: true }])
    expect(left).toHaveLength(1)
  })
})

describe('our own export', () => {
  it('comes back as the same show, holds, curves and turns included', () => {
    let show = ops.addSection(newShow({ title: 'Round trip', field: FIELD_PRESETS.highSchool, sections: [] }), { ...SECTION_LIBRARY[6]!, id: 'tpt' })
    const made = ops.addPerformers(show, 'tpt', 6, { x: 0, y: 20 })
    show = { ...made.show, sets: [{ ...made.show.sets[0]!, hold: 4 }] }
    const add = (name: string, move: (p: Pt) => Pt, hold = 0): void => {
      const last = show.sets.at(-1)!
      show = { ...show, sets: [...show.sets, { ...emptySet(name, 8), hold, positions: Object.fromEntries(made.ids.map((id) => [id, move(last.positions[id]!)])) }] }
    }
    add('2', (p) => ({ x: p.x - 8, y: p.y + 6 }), 8)
    add('3', (p) => ({ x: p.x, y: p.y + 10 }))
    add('4', (p) => ({ x: p.x + 4, y: p.y }))
    show = ops.putMove(show, 2, { id: 'c', kind: 'curve', performerIds: made.ids, bend: 2 })
    show = ops.putMove(show, 3, { id: 'g', kind: 'gate', performerIds: made.ids, pivot: { x: -8, y: 30 }, degrees: 90 })
    show.sets[2]!.facings[made.ids[0]!] = 270
    const { show: back } = readOpenMarch(strToU8(makeOpenMarch(makeSheet(show, 0.25))))
    expect(back.title).toBe('Round trip')
    expect(back.field.preset).toBe('highSchool')
    expect(back.sets.map((s) => [s.name, s.counts, s.hold])).toEqual([['1', 0, 4], ['2', 8, 8], ['3', 8, 0], ['4', 8, 0]])
    expect(back.sections).toMatchObject([{ name: show.sections[0]!.name, code: show.sections[0]!.code, color: show.sections[0]!.color }])
    const [a, b] = [compileShow(show), compileShow(back)]
    let worst = 0
    for (let count = 0; count <= a.total; count++) made.ids.forEach((id, i) => (worst = Math.max(worst, dist(a.at(id, count), b.at(back.performers[i]!.id, count)))))
    expect(worst).toBeLessThan(0.05)
    expect(back.sets[2]!.facings[back.performers[0]!.id]).toBe(270)
  })
})

describe('files that are not what they seem', () => {
  const fails = (bytes: Uint8Array): string => {
    try {
      readOpenMarch(bytes)
      return 'opened'
    } catch (e) {
      return (e as Error).message
    }
  }
  it('explains each kind of file it cannot use', () => {
    expect(fails(strToU8('SQLite format 3\0 and more'))).toMatch(/\.dots.*export the show as an \.om/s)
    expect(fails(strToU8('{"ompbVersion":1}'))).toMatch(/playback copy/)
    expect(fails(strToU8('not json'))).toMatch(/damaged/)
    expect(fails(strToU8('[1,2]'))).toMatch(/not an OpenMarch show/)
    expect(fails(strToU8('null'))).toMatch(/not an OpenMarch show/)
    expect(fails(strToU8(JSON.stringify(file({ performers: [], coordinates: [] }))))).toMatch(/no performers/)
    expect(fails(Uint8Array.from([0x1f, 0x8b, 8, 0, 1, 2, 3]))).toMatch(/damaged/)
    expect(fails(strToU8(JSON.stringify(file({ performers: Array.from({ length: 1001 }, (_, id) => ({ id, label: `T${id}`, section: 'x' })) }))))).toMatch(/1001 performers/)
  })

  it('stops unpacking a small file that swells to gigabytes', () => {
    expect(fails(gzipSync(new Uint8Array(105_000_000), { level: 1 }))).toMatch(/too large/)
  }, 60000)

  it('shrugs off nonsense numbers, wrong types and hostile names', () => {
    const raw = JSON.stringify(file({
      performers: [{ id: '__proto__', label: 'T1', section: 'constructor' }, { id: 'toString', label: { a: 1 }, section: null, name: 'A\u202Eb\u0000c' }, 7, null],
      tempoSections: [{ tempo: 'fast', numberOfBeats: 4 }, { tempo: 1e999, numberOfBeats: 4 }, { tempo: 120, numberOfBeats: -4 }, null],
      measures: 'none',
      coordinates: [
        { marcherId: '__proto__', pageId: '0', xSteps: 1, ySteps: 2 }, { marcherId: '__proto__', pageId: '1', xSteps: '9', ySteps: 2 },
        { marcherId: '__proto__', pageId: '2', xSteps: 1e300, ySteps: 2 }, { marcherId: 'nobody', pageId: '0', xSteps: 1, ySteps: 2 }, 3,
      ],
      exactPaths: { length: 5 }, facing: [{ marcherId: '__proto__', keys: [{ tick: 'x', degrees: 3 }] }], props: [], visible: 4,
    })).replace('"Tide"', '"T\\u0000ide", "__proto__": { "polluted": true }')
    const { show, left } = readOpenMarch(strToU8(raw))
    expect(({} as Json).polluted).toBeUndefined()
    expect(show.performers).toHaveLength(2)
    expect(show.performers.map((p) => p.name)).toContain('A b c')
    for (const set of show.sets) for (const p of show.performers) expect(Object.values(set.positions[p.id]!).every(Number.isFinite)).toBe(true)
    expect(left.join()).toMatch(/2 positions were damaged/)
    expect(show.music.tempo).toEqual([{ count: 0, bpm: 120 }])
  })
})
