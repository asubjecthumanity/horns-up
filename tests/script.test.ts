import { expect, test } from 'vitest'
import { script, SCRIPT_HEIGHT, SCRIPT_TAIL, SCRIPT_WIDTH } from '../src/app/screens/script'

test('the name is written by a band that fits on the field and does not bump into itself', () => {
  const word = script()!
  const spots = word.people.map((p) => word.at(p.s))
  expect(spots.length).toBeGreaterThan(150)
  for (const p of spots) {
    expect(p.x).toBeGreaterThanOrEqual(-1)
    expect(p.x).toBeLessThanOrEqual(SCRIPT_WIDTH)
    expect(p.y).toBeGreaterThanOrEqual(-SCRIPT_HEIGHT)
    expect(p.y).toBeLessThanOrEqual(SCRIPT_TAIL)
  }
  const nearest = spots.map((p, i) => Math.min(...spots.filter((_, j) => j !== i).map((q) => Math.hypot(p.x - q.x, p.y - q.y))))
  expect(Math.min(...nearest)).toBeGreaterThan(1.2)
})

test('the file walks the stroke at an even pace, from the first letter to the last', () => {
  const word = script()!
  expect(word.at(0)).toEqual({ x: 0, y: -17 })
  expect(word.at(word.length).x).toBeCloseTo(138.5, 0)
  for (let s = 1; s < word.length; s++) {
    const [a, b] = [word.at(s - 1), word.at(s)]
    // A corner is shorter across than along it; nothing is ever longer.
    expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeLessThan(1.001)
  }
})
