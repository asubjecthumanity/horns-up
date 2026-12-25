import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { compileShow } from '@core/motion'
import * as ops from '@core/ops'
import type { Show } from '@core/types'
import { makeRunner, type Plan, type Progress, type Runner } from '@app/dialogs/rehearsalRun'
import { useStore } from '@app/state/store'
import { showWith } from './helpers'

/** Set 1, then 8 counts into set 2, 8 counts and 4 held in set 3, 8 counts into set 4. */
const show = ((): Show => {
  let s = showWith(4).show
  for (const i of [0, 1, 2]) s = ops.addSet(s, i, 8)
  return ops.updateSet(s, 2, { hold: 4 })
})()
const { spans } = compileShow(show)

let runner: Runner
let progress: Progress
let starts: number
let letGo: () => void
const plan: Plan = { index: 1, repeats: 3, countOff: 8, reset: 10 }
const now = (): ReturnType<typeof useStore.getState> => useStore.getState()
/** What the player does to the store while it runs, up to the end of the set being marched. */
const march = (to = spans[plan.index]!.end): void => {
  for (let count = Math.floor(now().count) + 0.5; count < to + 0.5 && now().playing; count += 0.5) useStore.setState({ count: Math.min(count, compileShow(show).total) })
}
const quiet = (): void => {
  const { count, setIndex } = now()
  vi.advanceTimersByTime(120_000)
  expect(vi.getTimerCount()).toBe(0)
  expect([now().playing, now().count, now().setIndex]).toEqual([false, count, setIndex])
}

beforeEach(() => {
  vi.useFakeTimers()
  Object.assign(plan, { index: 1, repeats: 3, countOff: 8, reset: 10 })
  now().load({ show, recoveryId: 'test' })
  now().goToSet(1)
  starts = 0
  letGo = useStore.subscribe((s, before) => void (s.playing && !before.playing && starts++))
  runner = makeRunner(() => plan, (p) => (progress = p))
})
afterEach(() => {
  runner.leave()
  letGo()
  vi.useRealTimers()
})

describe('running a move in rehearsal', () => {
  it.each([[1, 'a set with no hold'], [2, 'a set with a hold'], [3, 'the last set']])('repeats set %i, %s, with time to walk back, and then stops', (index) => {
    plan.index = index
    runner.run()
    for (let pass = 1; pass <= 3; pass++) {
      expect([progress.pass, now().playing, now().count]).toEqual([pass, true, spans[index]!.start])
      march()
      expect(now().playing).toBe(false)
      if (pass === 3) break
      expect(progress).toMatchObject({ pass, wait: 10 })
      expect(vi.getTimerCount()).toBe(1)
      vi.advanceTimersByTime(9000)
      expect(progress.wait).toBe(1)
      expect(now().playing).toBe(false)
      vi.advanceTimersByTime(1000)
    }
    expect(starts).toBe(3)
    expect(progress.pass).toBe(0)
    expect(now().setIndex).toBe(index)
    quiet()
  })

  it('goes straight into the next one when nobody needs to walk back', () => {
    plan.reset = 0
    runner.run()
    march()
    expect([progress.pass, now().playing, now().count]).toEqual([2, true, spans[1]!.start])
    march()
    march()
    expect(starts).toBe(3)
    quiet()
  })

  it.each([1, 2])('stops for good during the walk back from set %i', (index) => {
    plan.index = index
    runner.run()
    march()
    vi.advanceTimersByTime(3000)
    runner.stop()
    expect(progress).toEqual({ pass: 0, wait: 0, clicks: 0 })
    quiet()
    expect(starts).toBe(1)
  })

  it('stops part way through a move, by its own button or by the desk', () => {
    runner.run()
    march(3)
    runner.stop()
    expect(now().count).toBe(spans[1]!.arrive)
    quiet()
    runner.run()
    march(3)
    now().setUi({ playing: false })
    expect(progress.pass).toBe(0)
    quiet()
  })

  it.each([1, 2])('leaves nothing behind when the window closes during the walk back from set %i', (index) => {
    plan.index = index
    runner.run()
    march()
    runner.leave()
    now().goToSet(0)
    quiet()
    // Playing the show afterwards belongs to the desk again.
    now().setUi({ playing: true })
    march(spans[3]!.end)
    expect(now().count).toBeGreaterThan(spans[index]!.end)
    now().setUi({ playing: false })
    quiet()
  })

  it('starts over cleanly when told to run twice', () => {
    runner.run()
    march()
    runner.run()
    expect(vi.getTimerCount()).toBe(0)
    expect(progress.pass).toBe(1)
  })
})
