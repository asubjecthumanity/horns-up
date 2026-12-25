import { beforeEach, describe, expect, it } from 'vitest'
import * as ops from '@core/ops'
import { useStore } from '@app/state/store'
import { showWith } from './helpers'

const get = useStore.getState
let ids: string[] = []

/** Four people, an opening set and three sets nobody has written yet. */
beforeEach(() => {
  const made = showWith(4)
  ids = made.ids
  get().load({ show: [0, 1, 2].reduce((s, i) => ops.addSet(s, i, 8), made.show) })
})
const xs = (set: number): number[] => ids.map((id) => get().show.sets[set]!.positions[id]!.x)

describe('sets nobody has written yet', () => {
  it('go along when the set before them changes', () => {
    get().goToSet(1)
    get().apply('Move', (s) => ops.nudge(s, 1, ids, 10, 0))
    expect(xs(0)).toEqual([0, 2, 4, 6])
    expect(xs(1)).toEqual([10, 12, 14, 16])
    expect([xs(2), xs(3)]).toEqual([xs(1), xs(1)])
  })
  it('stop going along once they are written', () => {
    get().apply('Move', (s) => ops.nudge(s, 2, ids, 0, 8))
    const third = get().show.sets[2]!.positions
    get().apply('Move', (s) => ops.nudge(s, 1, ids, 10, 0))
    expect(get().show.sets[2]!.positions).toBe(third)
    expect(xs(3)).toEqual([0, 2, 4, 6])
  })
  it('take the shape too, as their own copy', () => {
    get().apply('Draw line', (s) => ops.addForm(s, 1, { id: 'f', kind: 'line', slots: ids, spacing: 'fit', interval: 2, points: [{ x: 0, y: 40 }, { x: 12, y: 40 }] }))
    const [a, b] = [get().show.sets[1]!.forms[0]!, get().show.sets[2]!.forms[0]!]
    expect(b.points).toEqual(a.points)
    expect(b.id).not.toBe(a.id)
    get().undo()
    expect(get().show.sets[2]!.forms).toEqual([])
  })
  it('stay out of edits that already say what every set looks like', () => {
    get().apply('Go back', (s) => ops.nudge(s, 1, ids, 10, 0), { exact: true })
    expect(xs(2)).toEqual([0, 2, 4, 6])
    expect(get().past.at(-1)!.label).toBe('Go back')
  })
  it('follow a drag while it happens and as one step to undo', () => {
    get().beginGesture('Move')
    for (const dx of [1, 5, 3]) get().previewGesture((s) => ops.nudge(s, 1, ids, dx, 0))
    expect(xs(3)).toEqual([3, 5, 7, 9])
    get().endGesture()
    expect(get().past.map((p) => p.label)).toEqual(['Move in set 2'])
    get().undo()
    expect(xs(3)).toEqual([0, 2, 4, 6])
  })
})

describe('a drag that something else interrupts', () => {
  it('is kept as its own step, and the edit comes after it', () => {
    get().beginGesture('Move')
    get().previewGesture((s) => ops.nudge(s, 0, ids, 5, 0))
    get().apply('Move', (s) => ops.nudge(s, 0, ids, 0, 1))
    expect(get().gesture).toBeNull()
    expect(get().past).toHaveLength(2)
    expect(get().show.sets[0]!.positions[ids[0]!]).toMatchObject({ x: 5, y: 21 })
    get().undo()
    expect(get().show.sets[0]!.positions[ids[0]!]).toMatchObject({ x: 5, y: 20 })
  })
  it('ends when the playhead goes to another set', () => {
    get().beginGesture('Move')
    get().previewGesture((s) => ops.nudge(s, 0, ids, 5, 0))
    get().goToSet(2)
    expect(get().gesture).toBeNull()
    expect(get().past).toHaveLength(1)
  })
})
